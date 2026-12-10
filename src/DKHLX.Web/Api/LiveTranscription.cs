using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Api;

internal static class LiveTranscription
{
    internal static void MapLiveTranscription(this WebApplication app)
    {
        if (!app.Configuration.GetValue<bool>("TRANSCRIPTION_ENABLED")) return;

        var group = app.MapGroup("/api/live/sessions/{sessionId:int}/transcription")
            .RequireAuthorization(policy => policy.RequireRole(Roles.Admin));

        group.MapGet("", async (int sessionId, AppDb db, TranscriptionAvailability availability, CancellationToken ct) =>
        {
            if (!await TranscriptionWorker.SchemaAvailable(db, ct)) return Results.StatusCode(503);
            var jobs = await db.Database.SqlQuery<TranscriptionStatus>($"""
                SELECT j.ReplayId, j.Status, j.NextOffsetMs, j.Attempts, j.ModelVersion, j.ErrorCode
                FROM LeadTranscriptionJobV1 j JOIN LeadIntelligenceReplayV1 r ON r.Id=j.ReplayId
                WHERE r.SessionId={sessionId} ORDER BY r.OffsetMs, r.Id
                """).ToListAsync(ct);
            var status = availability.Status;
            return Results.Ok(new { configured = status is "READY" or "PAUSED_FOR_MEMORY", workerStatus = status, jobs });
        });

        group.MapPost("/{replayId:long}", async (int sessionId, long replayId, AppDb db, IConfiguration cfg,
            IHostEnvironment env, TranscriptionAvailability availability, CancellationToken ct) =>
        {
            if (!await TranscriptionWorker.SchemaAvailable(db, ct)) return Results.StatusCode(503);
            var provider = WhisperTranscriber.Configuration(cfg, env);
            if (provider is null || availability.Status is not ("READY" or "PAUSED_FOR_MEMORY"))
                return Results.StatusCode(503);
            var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            var added = await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO LeadTranscriptionJobV1(ReplayId, Status, ReadyAt, ModelVersion)
                SELECT r.Id, 'QUEUED', {now}, {provider.Version}
                FROM LeadIntelligenceReplayV1 r JOIN LiveSessions s ON s.Id=r.SessionId
                WHERE r.Id={replayId} AND s.Id={sessionId} AND s.EndedAt IS NOT NULL
                ON CONFLICT(ReplayId) DO NOTHING
                """, ct);
            var version = await db.Database.SqlQuery<string>($"""
                SELECT j.ModelVersion AS Value FROM LeadTranscriptionJobV1 j
                JOIN LeadIntelligenceReplayV1 r ON r.Id=j.ReplayId
                WHERE r.Id={replayId} AND r.SessionId={sessionId}
                """).SingleOrDefaultAsync(ct);
            if (version is null) return Results.NotFound();
            if (version != provider.Version) return Results.Conflict(new { error = "Bản ghi đã gắn với phiên bản mô hình khác." });
            return Results.Ok(new { duplicate = added == 0 });
        });

        group.MapPost("/{replayId:long}/cancel", async (int sessionId, long replayId, AppDb db, CancellationToken ct) =>
        {
            if (!await TranscriptionWorker.SchemaAvailable(db, ct)) return Results.StatusCode(503);
            var updated = await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE LeadTranscriptionJobV1 SET Status='CANCELLED', LeaseToken=NULL, LeaseUntil=NULL
                WHERE ReplayId={replayId} AND Status IN ('QUEUED','RUNNING')
                  AND EXISTS (SELECT 1 FROM LeadIntelligenceReplayV1 WHERE Id={replayId} AND SessionId={sessionId})
                """, ct);
            return updated == 0 ? Results.NotFound() : Results.Ok();
        });

        group.MapPost("/{replayId:long}/resume", async (int sessionId, long replayId, AppDb db, CancellationToken ct) =>
        {
            if (!await TranscriptionWorker.SchemaAvailable(db, ct)) return Results.StatusCode(503);
            var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            var updated = await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE LeadTranscriptionJobV1 SET Status='QUEUED', Attempts=0, ReadyAt={now}, ErrorCode=NULL
                WHERE ReplayId={replayId} AND Status IN ('CANCELLED','DEAD_LETTER')
                  AND EXISTS (SELECT 1 FROM LeadIntelligenceReplayV1 WHERE Id={replayId} AND SessionId={sessionId})
                """, ct);
            return updated == 0 ? Results.NotFound() : Results.Ok();
        });

        group.MapGet("/{replayId:long}/segments", async (int sessionId, long replayId, long? after, AppDb db,
            CancellationToken ct) =>
        {
            if (!await TranscriptionWorker.SchemaAvailable(db, ct)) return Results.StatusCode(503);
            var cursor = Math.Max(0, after ?? 0);
            var rows = await db.Database.SqlQuery<TranscriptRow>($"""
                SELECT t.Id, r.OffsetMs+t.StartMs AS StartMs, r.OffsetMs+t.EndMs AS EndMs, t.Text
                FROM LeadTranscriptV1 t JOIN LeadIntelligenceReplayV1 r ON r.Id=t.ReplayId
                WHERE r.Id={replayId} AND r.SessionId={sessionId} AND t.Id>{cursor}
                ORDER BY t.Id LIMIT 100
                """).ToListAsync(ct);
            return Results.Ok(rows);
        });
    }

    internal sealed record TranscriptionStatus(long ReplayId, string Status, long NextOffsetMs, int Attempts,
        string ModelVersion, string? ErrorCode);
    internal sealed record TranscriptRow(long Id, long StartMs, long EndMs, string Text);
}
