using System.Buffers.Binary;
using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Api;

internal sealed record LiveReplayRow(long Id, long OffsetMs, long DurationMs, long SizeBytes);

internal static class LiveReplay
{
    private const int MaxBytes = 128 * 1024 * 1024;
    private static readonly SemaphoreSlim Upload = new(1, 1);

    internal static void Migrate(string[] args, string dbPath)
    {
        if (args.Length != 3 || args[2] != "--confirm-offline")
            throw new ArgumentException("migrate-live-replay <new-backup-file> --confirm-offline");
        if (BackupTool.ReadSchemaVersion(dbPath) < SchemaInfo.LegacyVersion)
            throw new InvalidOperationException("Upgrade the base DKHLX database before installing Lead Intelligence.");
        BackupTool.Run(["backup", args[1]], dbPath);
        using var db = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = dbPath, Mode = SqliteOpenMode.ReadWrite, ForeignKeys = true, Pooling = false
        }.ToString());
        db.Open();
        using var tx = db.BeginTransaction();
        using var command = db.CreateCommand();
        command.Transaction = tx;
        command.CommandText = """
            CREATE TABLE IF NOT EXISTS LeadIntelligenceReplayV1(
                Id INTEGER PRIMARY KEY,
                SessionId INTEGER NOT NULL REFERENCES LiveSessions(Id),
                OffsetMs INTEGER NOT NULL CHECK(OffsetMs >= 0),
                DurationMs INTEGER NOT NULL CHECK(DurationMs > 0),
                SizeBytes INTEGER NOT NULL CHECK(SizeBytes > 44),
                Hash TEXT NOT NULL CHECK(length(Hash) = 64),
                CreatedAtUtc TEXT NOT NULL,
                UNIQUE(SessionId, OffsetMs, Hash)
            );
            CREATE TABLE IF NOT EXISTS LeadTranscriptionJobV1(
                ReplayId INTEGER PRIMARY KEY REFERENCES LeadIntelligenceReplayV1(Id),
                Status TEXT NOT NULL CHECK(Status IN ('QUEUED','RUNNING','COMPLETED','DEAD_LETTER','CANCELLED')),
                NextOffsetMs INTEGER NOT NULL DEFAULT 0 CHECK(NextOffsetMs >= 0),
                Attempts INTEGER NOT NULL DEFAULT 0 CHECK(Attempts >= 0),
                ReadyAt INTEGER NOT NULL,
                LeaseUntil INTEGER,
                LeaseToken TEXT,
                ModelVersion TEXT NOT NULL,
                ErrorCode TEXT
            );
            CREATE INDEX IF NOT EXISTS IX_LeadTranscriptionJobV1_Ready
                ON LeadTranscriptionJobV1(Status, ReadyAt, LeaseUntil);
            CREATE TABLE IF NOT EXISTS LeadTranscriptV1(
                Id INTEGER PRIMARY KEY,
                ReplayId INTEGER NOT NULL REFERENCES LeadTranscriptionJobV1(ReplayId),
                StartMs INTEGER NOT NULL CHECK(StartMs >= 0),
                EndMs INTEGER NOT NULL CHECK(EndMs > StartMs),
                Text TEXT NOT NULL,
                UNIQUE(ReplayId, StartMs, EndMs, Text)
            );
            CREATE TABLE IF NOT EXISTS LeadConversationLinkV1(
                TranscriptId INTEGER NOT NULL REFERENCES LeadTranscriptV1(Id),
                CommentId INTEGER NOT NULL REFERENCES LiveInteractions(Id),
                Status TEXT NOT NULL CHECK(Status IN ('CONFIRMED','REJECTED')),
                Revision TEXT NOT NULL,
                Reason TEXT NOT NULL,
                PRIMARY KEY(TranscriptId, CommentId)
            );
            CREATE TABLE IF NOT EXISTS LeadMuseBatchV1(
                Id TEXT PRIMARY KEY,
                SessionId INTEGER NOT NULL REFERENCES LiveSessions(Id),
                Manifest TEXT NOT NULL,
                CreatedAtUtc TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS LeadMuseResultV1(
                BatchId TEXT NOT NULL REFERENCES LeadMuseBatchV1(Id),
                LeadId INTEGER NOT NULL REFERENCES Leads(Id),
                Payload TEXT NOT NULL,
                Status TEXT NOT NULL CHECK(Status IN ('PENDING','APPROVED','REJECTED')),
                PRIMARY KEY(BatchId, LeadId)
            );
            CREATE TABLE IF NOT EXISTS PostLiveAILeaseV1(
                SessionId INTEGER NOT NULL,LeadId INTEGER NOT NULL,Token TEXT NOT NULL,UntilUnix INTEGER NOT NULL,
                PRIMARY KEY(SessionId,LeadId)
            );
            CREATE TABLE IF NOT EXISTS PostLiveAIBudgetV1(DayUtc TEXT PRIMARY KEY, Calls INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS PostLiveAssessmentV1(
                SessionId INTEGER NOT NULL REFERENCES LiveSessions(Id), LeadId INTEGER NOT NULL REFERENCES Leads(Id),
                Fingerprint TEXT NOT NULL, Status TEXT NOT NULL, Reason TEXT NOT NULL, ResultJson TEXT NOT NULL,
                ScoreJson TEXT NOT NULL, UpdatedAtUtc TEXT NOT NULL, Attempts INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY(SessionId, LeadId)
            );
            CREATE TABLE IF NOT EXISTS LeadScoreConfigurationV1(
                Id INTEGER PRIMARY KEY,
                Version TEXT NOT NULL UNIQUE,
                Payload TEXT NOT NULL,
                CreatedAtUtc TEXT NOT NULL,
                ActorId TEXT NOT NULL,
                Reason TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS LeadIntelligenceScoreV1(
                Id INTEGER PRIMARY KEY,
                LeadId INTEGER NOT NULL REFERENCES Leads(Id),
                EvidenceId INTEGER NOT NULL REFERENCES LiveInteractions(Id),
                Payload TEXT NOT NULL,
                Total INTEGER NOT NULL CHECK(Total BETWEEN 0 AND 100),
                CreatedAtUtc TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS IX_LeadIntelligenceScoreV1_Lead
                ON LeadIntelligenceScoreV1(LeadId, Id DESC);
            """;
        command.ExecuteNonQuery();
        command.CommandText = "PRAGMA foreign_key_check";
        using (var reader = command.ExecuteReader())
            if (reader.Read()) throw new InvalidOperationException("SQLite foreign key check failed.");
        command.CommandText = "PRAGMA integrity_check";
        if (!Equals(command.ExecuteScalar(), "ok")) throw new InvalidOperationException("SQLite integrity check failed.");
        tx.Commit();
    }

    internal static void MapLiveReplay(this WebApplication app, string dataDir)
    {
        if (!app.Configuration.GetValue<bool>("LIVE_REPLAY_IMPORT_ENABLED")) return;
        var root = Path.Combine(dataDir, "live-replay");
        var group = app.MapGroup("/api/live/sessions/{sessionId:int}/replays")
            .RequireAuthorization(p => p.RequireRole(Roles.Admin));

        app.MapPost("/api/live/sessions/{sessionId:int}/confirm-end", async (int sessionId, ConfirmEnd input,
            AppDb db, DirectLiveService direct, ClaimsPrincipal actor, CancellationToken ct) =>
        {
            var reason = Rules.Required(input.Evidence,500);
            var room = Rules.Required(input.RoomId,160);
            var end = LiveIntake.EventTime(input.EndedAt);
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var session = await db.LiveSessions.SingleOrDefaultAsync(x=>x.Id==sessionId,ct);
            if (session == null) return Results.NotFound();
            if (session.ExternalRoomId != room) return Results.Conflict(new {error="Room ID không khớp."});
            if (session.EndedAt != null)
                return session.EndedAt==end ? Results.Ok(new {duplicate=true}) : Results.Conflict();
            if (direct.IsCollecting(session.LiveChannelId,room))
                return Results.Conflict(new {error="Dừng collector trước khi xác nhận kết thúc."});
            Rules.Need(end>=session.StartedAt && end<=DateTime.UtcNow &&
                !await db.LiveInteractions.AnyAsync(i=>i.LiveSessionId==sessionId && i.OccurredAt>end,ct) &&
                !await db.LiveGaps.AnyAsync(g=>g.LiveSessionId==sessionId && (g.EndedAt>end || g.StartedAt>end),ct),
                "Mốc kết thúc không hợp lệ hoặc sớm hơn tương tác đã lưu.");
            session.EndedAt=end;
            db.AuditLogs.Add(new(){ActorId=Rules.UserId(actor),Action="ConfirmLiveEnd",Entity="LiveSession",
                RecordId=sessionId.ToString(),Detail=System.Text.Json.JsonSerializer.Serialize(new{room,end,reason})});
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return Results.Ok(new {duplicate=false});
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        group.MapGet("", async (int sessionId, AppDb db, CancellationToken ct) =>
        {
            if (!await Available(db, ct)) return Results.StatusCode(503);
            if (!await db.LiveSessions.AnyAsync(x => x.Id == sessionId, ct)) return Results.NotFound();
            var rows = await db.Database.SqlQuery<LiveReplayRow>($"""
                SELECT Id, OffsetMs, DurationMs, SizeBytes FROM LeadIntelligenceReplayV1
                WHERE SessionId={sessionId} ORDER BY OffsetMs, Id
                """).ToListAsync(ct);
            return Results.Ok(rows);
        });
        group.MapGet("/{id:long}", async (int sessionId, long id, AppDb db, CancellationToken ct) =>
        {
            if (!await Available(db, ct)) return Results.StatusCode(503);
            var hash = await db.Database.SqlQuery<string>($"""
                SELECT Hash AS Value FROM LeadIntelligenceReplayV1 WHERE SessionId={sessionId} AND Id={id}
                """).SingleOrDefaultAsync(ct);
            if (hash is null || hash.Length != 64 || !hash.All(Uri.IsHexDigit)) return Results.NotFound();
            var path = Path.Combine(root, hash + ".wav");
            return File.Exists(path) ? Results.File(path, "audio/wav", enableRangeProcessing: true) : Results.NotFound();
        });
        group.MapPost("", (int sessionId, long offsetMs, HttpContext ctx, AppDb db, CancellationToken ct) =>
            Import(sessionId, offsetMs, ctx, db, root, ct)).RequireRateLimiting("live-replay-upload");
    }

    internal sealed record ConfirmEnd(string? RoomId, DateTime EndedAt, string? Evidence);

    private static Task<bool> Available(AppDb db, CancellationToken ct) =>
        db.Database.SqlQuery<int>($"""
            SELECT 1 AS Value FROM sqlite_master WHERE type='table' AND name='LeadIntelligenceReplayV1'
            """).AnyAsync(ct);

    private static async Task<IResult> Import(
        int sessionId, long offsetMs, HttpContext ctx, AppDb db, string root, CancellationToken ct)
    {
        if (!await Available(db, ct)) return Results.StatusCode(503);
        var session = await db.LiveSessions.AsNoTracking().SingleOrDefaultAsync(x => x.Id == sessionId, ct);
        if (session is null) return Results.NotFound();
        if (session.EndedAt is not DateTime end) return Results.Conflict(new { error = "Phiên LIVE chưa ghi nhận kết thúc." });
        var sessionMs = (long)(end - session.StartedAt).TotalMilliseconds;
        if (offsetMs < 0 || offsetMs >= sessionMs) return Results.BadRequest(new { error = "Độ lệch nằm ngoài phiên LIVE." });
        // A raw body bypasses multipart buffering. The global CSRF middleware validates the header first.
        var contentType = ctx.Request.ContentType?.ToLowerInvariant();
        var mp4 = contentType is "video/mp4" or "audio/mp4" or "audio/x-m4a";
        if (contentType != "audio/wav" && !mp4) return Results.StatusCode(415);
        var config = ctx.RequestServices.GetRequiredService<IConfiguration>();
        var ffmpeg = config["Transcription:FfmpegPath"];
        var storageQuota = Math.Clamp(config.GetValue("LiveReplay:StorageMiB", 1024), 128, 32768) * 1024L * 1024;
        if (mp4 && (ffmpeg is null || !Path.IsPathFullyQualified(ffmpeg) || !File.Exists(ffmpeg)))
            return Results.BadRequest(new { error = "Máy chủ chưa cấu hình bộ nhập MP4/M4A." });
        if (ctx.Request.ContentLength is not long size || size <= 44 || size > MaxBytes)
            return Results.StatusCode(413);
        if (ctx.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } limit)
            limit.MaxRequestBodySize = MaxBytes;
        if (!await Upload.WaitAsync(0, ct)) return Results.StatusCode(429);

        var temp = Path.Combine(root, Guid.NewGuid().ToString("N") + ".partial");
        var converted = temp + ".audio.partial";
        try
        {
            if (OperatingSystem.IsWindows()) Directory.CreateDirectory(root);
            else Directory.CreateDirectory(root, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
            // A process restart can strand incomplete uploads. This feature uses the same single writer as SQLite.
            foreach (var partial in Directory.EnumerateFiles(root, "*.partial")) File.Delete(partial);
            var used = Directory.EnumerateFiles(root, "*.wav").Sum(path => new FileInfo(path).Length);
            // Temporary bytes on the same volume are bounded separately. Hash before charging retained WAVs.
            const long reserve = 16 * 1024 * 1024;
            var free = new DriveInfo(root).AvailableFreeSpace;
            var conversionLimit = Math.Min(MaxBytes, free - size - reserve);
            if (free < size + reserve || (mp4 && conversionLimit < 65536)) return Results.StatusCode(507);
            string hash;
            long duration;
            await using (var incoming = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None,
                64 * 1024, FileOptions.Asynchronous))
            {
                await ctx.Request.Body.CopyToAsync(incoming, ct);
                if (incoming.Length != size) return Results.BadRequest();
            }
            var audio = temp;
            if (mp4)
            {
                if (!await ConvertReplay(ffmpeg!, temp, converted, conversionLimit, ct))
                    return Results.BadRequest(new { error = "Không thể đọc audio MP4/M4A trong giới hạn xử lý." });
                audio = converted;
            }
            await using (var file = new FileStream(audio, FileMode.Open, FileAccess.ReadWrite, FileShare.None,
                64 * 1024, FileOptions.Asynchronous))
            {
                size = file.Length;
                if (size <= 44) return Results.BadRequest();
                var header = new byte[44];
                await file.ReadExactlyAsync(header, ct);
                duration = PcmDuration(header, size);
                if (duration <= 0) return Results.BadRequest(new { error = "Tệp phải là WAV PCM 16-bit chuẩn." });
                if (duration > sessionMs - offsetMs)
                    return Results.BadRequest(new { error = "Âm thanh vượt quá thời điểm kết thúc LIVE." });
                file.Position = 0;
                hash = Convert.ToHexString(await SHA256.HashDataAsync(file, ct));
                file.Flush(flushToDisk: true);
            }

            var path = Path.Combine(root, hash + ".wav");
            if (!File.Exists(path)) {
                if (used + size > storageQuota) return Results.StatusCode(507);
                File.Move(audio, path);
            }
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var now = DateTime.UtcNow.ToString("O");
            var added = await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO LeadIntelligenceReplayV1(SessionId, OffsetMs, DurationMs, SizeBytes, Hash, CreatedAtUtc)
                VALUES ({sessionId}, {offsetMs}, {duration}, {size}, {hash}, {now})
                ON CONFLICT(SessionId, OffsetMs, Hash) DO NOTHING
                """, ct);
            var id = await db.Database.SqlQuery<long>($"""
                SELECT Id AS Value FROM LeadIntelligenceReplayV1
                WHERE SessionId={sessionId} AND OffsetMs={offsetMs} AND Hash={hash}
                """).SingleAsync(ct);
            if (added > 0)
            {
                Rules.Audit(db, ctx.User.FindFirstValue(ClaimTypes.NameIdentifier)!, "ImportReplay", "LiveReplay", id);
                await db.SaveChangesAsync(ct);
            }
            await tx.CommitAsync(ct);
            return Results.Ok(new { id, duplicate = added == 0, offsetMs, durationMs = duration });
        }
        finally
        {
            try { File.Delete(temp); File.Delete(converted); }
            finally { Upload.Release(); }
        }
    }

    private static async Task<bool> ConvertReplay(string ffmpeg, string input, string output, long limit, CancellationToken ct)
    {
        using (var source = File.OpenRead(input))
        {
            var signature = new byte[12];
            await source.ReadExactlyAsync(signature, ct);
            if (!signature.AsSpan(4, 4).SequenceEqual("ftyp"u8)) return false;
        }
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromMinutes(2));
        try
        {
            await WhisperTranscriber.Run(ffmpeg, ["-nostdin", "-hide_banner", "-loglevel", "error",
                "-protocol_whitelist", "file", "-f", "mov", "-enable_drefs", "0", "-use_absolute_path", "0",
                "-threads", "1", "-i", input, "-map", "0:a:0", "-vn", "-sn", "-dn", "-map_metadata", "-1",
                "-fflags", "+bitexact", "-flags:a", "+bitexact", "-threads", "1", "-ac", "1", "-ar", "16000",
                "-c:a", "pcm_s16le", "-fs", limit.ToString(CultureInfo.InvariantCulture), "-f", "wav", output],
                timeout.Token);
            return new FileInfo(output).Length < limit;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return false; }
        catch (InvalidDataException) { return false; }
    }

    private static long PcmDuration(ReadOnlySpan<byte> h, long size)
    {
        if (!h[..4].SequenceEqual("RIFF"u8) || !h[8..16].SequenceEqual("WAVEfmt "u8) ||
            !h[36..40].SequenceEqual("data"u8)) return 0;
        var channels = BinaryPrimitives.ReadUInt16LittleEndian(h[22..]);
        var sampleRate = BinaryPrimitives.ReadUInt32LittleEndian(h[24..]);
        var bytesPerFrame = channels * 2;
        var bytesPerSecond = sampleRate * bytesPerFrame;
        var dataBytes = size - 44;
        if (channels is not (1 or 2) || sampleRate is < 8000 or > 48000 ||
            BinaryPrimitives.ReadUInt32LittleEndian(h[4..]) != size - 8 ||
            BinaryPrimitives.ReadUInt32LittleEndian(h[16..]) != 16 ||
            BinaryPrimitives.ReadUInt16LittleEndian(h[20..]) != 1 ||
            BinaryPrimitives.ReadUInt32LittleEndian(h[28..]) != bytesPerSecond ||
            BinaryPrimitives.ReadUInt16LittleEndian(h[32..]) != bytesPerFrame ||
            BinaryPrimitives.ReadUInt16LittleEndian(h[34..]) != 16 ||
            BinaryPrimitives.ReadUInt32LittleEndian(h[40..]) != dataBytes ||
            dataBytes % bytesPerFrame != 0) return 0;
        return (dataBytes * 1000 + bytesPerSecond - 1) / bytesPerSecond;
    }
}
