using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Api;

internal static class LiveIntelligenceReport
{
    internal static void MapLiveIntelligenceReport(this WebApplication app)
    {
        if (!app.Configuration.GetValue<bool>("LIVE_REPLAY_IMPORT_ENABLED")) return;
        app.MapGet("/api/live/sessions/{sessionId:int}/intelligence-report", async
            (int sessionId, AppDb db, CancellationToken ct) =>
        {
            if (!await IntelligenceSchema.Has(db, "LeadIntelligenceScoreV1", ct)) return Results.StatusCode(503);
            var session = await db.LiveSessions.AsNoTracking().SingleOrDefaultAsync(x => x.Id == sessionId, ct);
            if (session is null) return Results.NotFound();
            var data = await db.Database.SqlQuery<ReplayCoverage>($"""
                SELECT r.OffsetMs, r.DurationMs, COALESCE(j.NextOffsetMs,0) AS NextOffsetMs, j.Status
                FROM LeadIntelligenceReplayV1 r LEFT JOIN LeadTranscriptionJobV1 j ON r.Id=j.ReplayId
                WHERE r.SessionId={sessionId} ORDER BY r.OffsetMs,r.Id
                """).ToListAsync(ct);
            var comments = db.LiveInteractions.Where(x => x.LiveSessionId == sessionId && x.Kind == "Comment");
            var coverage = await db.Database.SqlQuery<ReviewCoverage>($"""
                SELECT
                  (SELECT COUNT(DISTINCT l.CommentId) FROM LeadConversationLinkV1 l
                   JOIN LiveInteractions i ON i.Id=l.CommentId WHERE i.LiveSessionId={sessionId} AND l.Status='CONFIRMED')
                     AS ConfirmedCommentCount,
                  (SELECT COUNT(DISTINCT m.LeadId) FROM LeadMuseResultV1 m
                   JOIN LeadMuseBatchV1 b ON b.Id=m.BatchId WHERE b.SessionId={sessionId}) AS AnalyzedLeadCount,
                  (SELECT COUNT(DISTINCT m.LeadId) FROM LeadMuseResultV1 m
                   JOIN LeadMuseBatchV1 b ON b.Id=m.BatchId WHERE b.SessionId={sessionId} AND m.Status='PENDING')
                     AS PendingReviewLeadCount
                """).SingleAsync(ct);
            var duration = session.EndedAt is DateTime end ? (long?)(end - session.StartedAt).TotalMilliseconds : null;
            var attributed = db.Leads.Where(l => db.LiveComments.Where(x => x.LeadId == l.Id)
                .OrderBy(x => x.OccurredAt).ThenBy(x => x.Id).Select(x => (int?)x.LiveSessionId).FirstOrDefault() == sessionId);
            var attributedLeads = await attributed.CountAsync(ct);
            var enrolledLeads = await attributed.CountAsync(l => db.Enrollments.Any(e =>
                e.LeadId == l.Id && e.Status != "Cancelled" && e.CreatedAt >=
                db.LiveComments.Where(x => x.LeadId==l.Id && x.LiveSessionId==sessionId).Min(x => x.OccurredAt)), ct);
            return Results.Ok(new
            {
                sessionDurationMs = duration,
                audioCoveredMs = Covered(data.Select(x => (x.OffsetMs, x.DurationMs))),
                processedAudioMs = Covered(data.Select(x => (x.OffsetMs, x.NextOffsetMs))),
                comments = await comments.CountAsync(ct),
                uniqueCustomers = await comments.Where(x => x.ExternalUserId != "").Select(x => x.ExternalUserId).Distinct().CountAsync(ct),
                uniqueLeads = await comments.Where(x => x.LeadId != null).Select(x => x.LeadId).Distinct().CountAsync(ct),
                attributedLeads,
                enrolledLeads,
                conversionRate = attributedLeads == 0 ? (decimal?)null : (decimal)enrolledLeads / attributedLeads,
                jobStatuses = data.Where(x => x.Status is not null).GroupBy(x => x.Status).Select(g => new { status = g.Key, count = g.Count() }),
                review = coverage
            });
        }).RequireAuthorization(policy => policy.RequireRole(Roles.Admin));
    }

    private static long Covered(IEnumerable<(long Offset, long Length)> ranges)
    {
        long total = 0, end = 0;
        foreach (var (offset, length) in ranges)
        {
            var nextEnd = offset + length;
            total += Math.Max(0, nextEnd - Math.Max(offset, end));
            end = Math.Max(end, nextEnd);
        }
        return total;
    }

    internal sealed record ReplayCoverage(long OffsetMs, long DurationMs, long NextOffsetMs, string? Status);
    internal sealed record ReviewCoverage(int ConfirmedCommentCount, int AnalyzedLeadCount, int PendingReviewLeadCount);
}
