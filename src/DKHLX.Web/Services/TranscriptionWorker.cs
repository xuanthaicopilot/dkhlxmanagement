using DKHLX.Web.Data;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Services;

internal sealed class TranscriptionWorker(IServiceScopeFactory scopes, IConfiguration cfg, IHostEnvironment env,
    ILogger<TranscriptionWorker> logger, TranscriptionAvailability availability, string dataDir) : BackgroundService
{
    private const int ChunkMs = 90_000;
    private const int OverlapMs = 2_000;
    private const int MaxAttempts = 4;
    private const int LeaseSeconds = 660;

    internal static Task<bool> SchemaAvailable(AppDb db, CancellationToken ct) =>
        db.Database.SqlQuery<int>($"""
            SELECT 1 AS Value FROM sqlite_master WHERE type='table' AND name='LeadTranscriptionJobV1'
            """).AnyAsync(ct);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var provider = WhisperTranscriber.Configuration(cfg, env);
        if (provider is null)
        {
            availability.Status = "DEPENDENCIES_MISSING";
            return;
        }
        try
        {
            if (!await provider.ValidateModel(stoppingToken))
            {
                availability.Status = "MODEL_CHECKSUM_MISMATCH";
                logger.LogWarning("Transcription worker blocked: model checksum mismatch.");
                return;
            }
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            availability.Status = "MODEL_NOT_READABLE";
            logger.LogWarning("Transcription worker blocked: model file is not readable.");
            return;
        }
        availability.Status = "READY";
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var reserveMb = Math.Clamp(cfg.GetValue("Transcription:MemoryReserveMb", 256), 0, 4096);
                if (MemoryHeadroomTooLow(reserveMb))
                {
                    availability.Status = "PAUSED_FOR_MEMORY";
                    await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken);
                    continue;
                }
                availability.Status = "READY";
                await using var scope = scopes.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDb>();
                if (await SchemaAvailable(db, stoppingToken) &&
                    await ProcessChunk(db, provider, stoppingToken)) continue;
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception error)
            {
                logger.LogWarning("Transcription queue operation failed ({ErrorType}).", error.GetType().Name);
            }
            await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken);
        }
    }

    private static bool MemoryHeadroomTooLow(int reserveMb)
    {
        if (reserveMb == 0 || !OperatingSystem.IsLinux()) return false;
        const string cgroup = "/sys/fs/cgroup/";
        try
        {
            if (File.Exists(cgroup + "memory.max") && File.Exists(cgroup + "memory.current") &&
                long.TryParse(File.ReadAllText(cgroup + "memory.max"), out var limit) &&
                long.TryParse(File.ReadAllText(cgroup + "memory.current"), out var used))
                return limit - used < (long)reserveMb * 1024 * 1024;
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        return false;
    }

    private async Task<bool> ProcessChunk(AppDb db, WhisperTranscriber provider, CancellationToken ct)
    {
        var lease = Guid.NewGuid().ToString("N");
        var job = await Claim(db, provider.Version, lease, ct);
        if (job is null) return false;

        var from = Math.Max(0, job.NextOffsetMs - OverlapMs);
        var checkpoint = Math.Min(job.DurationMs, job.NextOffsetMs + ChunkMs);
        var to = Math.Min(job.DurationMs, checkpoint + OverlapMs);
        try
        {
            if (job.Hash.Length != 64 || !job.Hash.All(Uri.IsHexDigit)) throw new InvalidDataException();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromMinutes(10));
            var segments = await provider.Transcribe(Path.Combine(dataDir, "live-replay", job.Hash + ".wav"),
                from, to, timeout.Token);
            await Save(db, job, lease, checkpoint, segments, ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            await Retry(db, job, lease, "INTERRUPTED", CancellationToken.None);
            throw;
        }
        catch (Exception error)
        {
            var code = error switch
            {
                OperationCanceledException => "TIMEOUT",
                FileNotFoundException => "SOURCE_MISSING",
                _ => "PROCESSING_FAILED"
            };
            await Retry(db, job, lease, code, ct);
        }
        return true;
    }

    private static async Task<Work?> Claim(AppDb db, string version, string lease, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        if (!await db.Database.SqlQuery<int>($"""
            SELECT 1 AS Value FROM LeadTranscriptionJobV1
            WHERE (Status='QUEUED' AND ModelVersion={version} AND ReadyAt<={now} AND Attempts<{MaxAttempts})
                OR (Status='RUNNING' AND LeaseUntil<={now} AND (ModelVersion={version} OR Attempts>={MaxAttempts}))
            """).AnyAsync(ct)) return null;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE LeadTranscriptionJobV1 SET Status='DEAD_LETTER', LeaseUntil=NULL, LeaseToken=NULL,
                ErrorCode='LEASE_EXPIRED'
            WHERE Status='RUNNING' AND LeaseUntil<={now} AND Attempts>={MaxAttempts}
            """, ct);
        var job = await db.Database.SqlQuery<Work>($"""
            SELECT j.ReplayId, j.NextOffsetMs, j.Attempts+1 AS Attempts, r.DurationMs, r.Hash
            FROM LeadTranscriptionJobV1 j JOIN LeadIntelligenceReplayV1 r ON r.Id=j.ReplayId
            JOIN LiveSessions s ON s.Id=r.SessionId
            WHERE s.EndedAt IS NOT NULL AND j.ModelVersion={version} AND j.Attempts<{MaxAttempts}
              AND ((j.Status='QUEUED' AND j.ReadyAt<={now}) OR (j.Status='RUNNING' AND j.LeaseUntil<={now}))
            ORDER BY j.ReadyAt, j.ReplayId LIMIT 1
            """).SingleOrDefaultAsync(ct);
        if (job is not null)
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE LeadTranscriptionJobV1 SET Status='RUNNING', Attempts={job.Attempts},
                    LeaseToken={lease}, LeaseUntil={now + LeaseSeconds}
                WHERE ReplayId={job.ReplayId}
                """, ct);
        }
        await tx.CommitAsync(ct);
        return job;
    }

    private static async Task Save(AppDb db, Work job, string lease, long checkpoint,
        List<WhisperTranscriber.Segment> segments, CancellationToken ct)
    {
        var status = checkpoint >= job.DurationMs ? "COMPLETED" : "QUEUED";
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var updated = await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE LeadTranscriptionJobV1 SET Status={status}, NextOffsetMs={checkpoint}, Attempts=0,
                LeaseToken=NULL, LeaseUntil=NULL, ErrorCode=NULL, ReadyAt={now}
            WHERE ReplayId={job.ReplayId} AND LeaseToken={lease} AND LeaseUntil>{now}
            """, ct);
        if (updated == 0) return;
        foreach (var segment in segments)
        {
            var midpoint = segment.Start + (segment.End - segment.Start) / 2;
            if (midpoint < job.NextOffsetMs || midpoint >= checkpoint) continue;
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO LeadTranscriptV1(ReplayId, StartMs, EndMs, Text)
                VALUES ({job.ReplayId}, {segment.Start}, {segment.End}, {segment.Text})
                ON CONFLICT(ReplayId, StartMs, EndMs, Text) DO NOTHING
                """, ct);
        }
        await tx.CommitAsync(ct);
    }

    private static Task<int> Retry(AppDb db, Work job, string lease, string code, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var status = job.Attempts >= MaxAttempts ? "DEAD_LETTER" : "QUEUED";
        return db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE LeadTranscriptionJobV1 SET Status={status},
                ErrorCode={code}, LeaseToken=NULL, LeaseUntil=NULL,
                ReadyAt={now + (15 << (job.Attempts - 1))}
            WHERE ReplayId={job.ReplayId} AND LeaseToken={lease}
            """, ct);
    }

    internal sealed record Work(long ReplayId, long NextOffsetMs, int Attempts, long DurationMs, string Hash);
}

internal sealed class TranscriptionAvailability
{
    internal volatile string Status = "STARTING";
}
