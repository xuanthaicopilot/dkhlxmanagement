using System.Globalization;
using System.Security.Claims;
using System.Text;
using System.Text.RegularExpressions;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal static partial class LiveConversationMatching
{
    internal static void MapLiveConversationMatching(this WebApplication app)
    {
        if (!app.Configuration.GetValue<bool>("CONVERSATION_MATCHING_ENABLED")) return;
        var group = app.MapGroup("/api/live/sessions/{sessionId:int}/conversation")
            .RequireAuthorization(policy => policy.RequireRole(Roles.Admin));

        group.MapGet("/{transcriptId:long}", async (int sessionId, long transcriptId, AppDb db, CancellationToken ct) =>
        {
            if (!await Available(db, ct)) return Results.StatusCode(503);
            var segment = await Segment(db, sessionId, transcriptId, ct);
            if (segment is null) return Results.NotFound();
            var turn = segment.StartedAt.AddMilliseconds(segment.OffsetMs);
            var from = turn.AddMinutes(-5);
            var to = turn.AddSeconds(8);
            var candidates = await db.LiveInteractions.AsNoTracking()
                .Where(x => x.LiveSessionId == sessionId && x.Kind == "Comment" && x.OccurredAt >= from && x.OccurredAt <= to)
                .OrderByDescending(x => x.OccurredAt).ThenByDescending(x => x.Id)
                .Take(500).Select(x => new { x.Id, x.OccurredAt, x.Content, x.Username }).ToListAsync(ct);
            var links = await db.Database.SqlQuery<Link>($"""
                SELECT CommentId, Status, Revision, Reason FROM LeadConversationLinkV1 WHERE TranscriptId={transcriptId}
                """).ToListAsync(ct);
            var tokens = Tokens(segment.Text);
            var proposed = candidates.Select(x =>
                {
                    var overlap = Tokens(x.Content).Intersect(tokens).Count();
                    var username = Normalize(x.Username);
                    var mentions = username.Length >= 4 && tokens.Contains(username);
                    var score = Math.Min(overlap, 6) + (mentions ? 8 : 0);
                    return new { x.Id, x.Content, x.OccurredAt, score, mentions, overlap };
                })
                .Where(x => x.overlap >= 2 || x.mentions).OrderByDescending(x => x.score)
                .ThenBy(x => Math.Abs((turn - x.OccurredAt).TotalSeconds)).Take(12);
            return Results.Ok(new
            {
                segment.Id, segment.Text, segment.OffsetMs, segment.EndMs, turn,
                algorithm = "vi-lexical-v1", status = links.Any(x => x.Status == "CONFIRMED") ? "CONFIRMED" : "NEEDS_REVIEW",
                proposals = proposed, reviews = links, nearby = candidates.Take(25).Select(x => new { x.Id, x.Content, x.OccurredAt })
            });
        });

        group.MapPut("/{transcriptId:long}/{commentId:long}", async (int sessionId, long transcriptId, long commentId,
            Review input, ClaimsPrincipal user, AppDb db, CancellationToken ct) =>
        {
            if (!await Available(db, ct)) return Results.StatusCode(503);
            if (input.Status is not ("CONFIRMED" or "REJECTED")) return Results.BadRequest();
            var reason = Required(input.Reason, 500);
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            if (await Segment(db, sessionId, transcriptId, ct) is null ||
                !await db.LiveInteractions.AnyAsync(x => x.Id == commentId && x.LiveSessionId == sessionId && x.Kind == "Comment", ct))
                return Results.NotFound();

            var revision = Guid.NewGuid().ToString("N");
            var changed = input.Revision is null
                ? await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO LeadConversationLinkV1(TranscriptId,CommentId,Status,Revision,Reason)
                    VALUES ({transcriptId},{commentId},{input.Status},{revision},{reason})
                    ON CONFLICT(TranscriptId, CommentId) DO NOTHING
                    """, ct)
                : await db.Database.ExecuteSqlInterpolatedAsync($"""
                    UPDATE LeadConversationLinkV1 SET Status={input.Status}, Revision={revision}, Reason={reason}
                    WHERE TranscriptId={transcriptId} AND CommentId={commentId} AND Revision={input.Revision}
                    """, ct);
            if (changed == 0) return Results.Conflict();
            Audit(db, UserId(user), "ReviewLiveConversation", "LiveTranscript", transcriptId);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return Results.Ok(new { revision });
        });
    }

    internal static Task<bool> Available(AppDb db, CancellationToken ct) =>
        db.Database.SqlQuery<int>($"""
            SELECT 1 AS Value FROM sqlite_master WHERE type='table' AND name='LeadConversationLinkV1'
            """).AnyAsync(ct);

    private static Task<ConversationSegment?> Segment(AppDb db, int sessionId, long transcriptId, CancellationToken ct) =>
        db.Database.SqlQuery<ConversationSegment>($"""
            SELECT t.Id, t.Text, r.OffsetMs+t.StartMs AS OffsetMs, r.OffsetMs+t.EndMs AS EndMs, s.StartedAt
            FROM LeadTranscriptV1 t JOIN LeadIntelligenceReplayV1 r ON r.Id=t.ReplayId
            JOIN LeadTranscriptionJobV1 j ON j.ReplayId=r.Id JOIN LiveSessions s ON s.Id=r.SessionId
            WHERE s.Id={sessionId} AND t.Id={transcriptId} AND s.EndedAt IS NOT NULL AND j.Status='COMPLETED'
            """).SingleOrDefaultAsync(ct);

    internal static string Normalize(string text) =>
        string.Concat(text.ToLowerInvariant().Replace('đ', 'd').Normalize(NormalizationForm.FormD)
            .Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark));

    private static HashSet<string> Tokens(string text) =>
        Words().Matches(Normalize(text)).Select(m => m.Value).ToHashSet(StringComparer.Ordinal);

    [GeneratedRegex("[a-z0-9_]{2,}")]
    private static partial Regex Words();

    internal sealed record Review(string Status, string Reason, string? Revision);
    internal sealed record Link(long CommentId, string Status, string Revision, string Reason);
    internal sealed record ConversationSegment(long Id, string Text, long OffsetMs, long EndMs, DateTime StartedAt);
}
