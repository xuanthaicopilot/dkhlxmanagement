using System.Data.Common;
using System.Security.Claims;
using System.Text.RegularExpressions;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Api;

internal static partial class LiveSessionAnalysis
{
    private const int PageSize = 20;
    private const int CommentLimit = 200;

    internal static void MapLiveSessionAnalysis(this WebApplication app)
    {
        if (!app.Configuration.GetValue<bool>("LIVE_REPLAY_IMPORT_ENABLED") ||
            !app.Configuration.GetValue<bool>("LEAD_SCORING_ENABLED")) return;

        app.MapGet("/api/live/sessions/{sessionId:int}/analysis", async (int sessionId, long? snapshot, int? after, string? model,
            AppDb db, ClaimsPrincipal user, ILoggerFactory logs, CancellationToken ct) =>
        {
            if (snapshot is < 0 || after is < 0 || after.HasValue != snapshot.HasValue) return Results.BadRequest();
            if (!await IntelligenceSchema.Has(db, "LeadIntelligenceScoreV1", ct))
                return Results.Json(new { error = "SQLite chưa có bảng Lead Intelligence. Kiểm tra migration migrate-live-replay." }, statusCode: 503);
            var session = await db.LiveSessions.AsNoTracking().SingleOrDefaultAsync(s => s.Id == sessionId, ct);
            if (session is null) return Results.NotFound();
            if (session.EndedAt is null) return Results.Conflict(new { error = "Chỉ phân tích khi phiên LIVE đã kết thúc." });

            var comments = db.LiveInteractions.AsNoTracking().Where(i => i.LiveSessionId == sessionId && i.Kind == "Comment");
            var high = await comments.MaxAsync(i => (long?)i.Id, ct) ?? 0;
            var policy = await LeadScoreConfiguration.Resolve(db, app.Configuration, ct);
            if (model is not null && model != policy.Version)
                return Results.Conflict(new { error = "Cấu hình điểm đã đổi. Hãy về phiên LIVE và bắt đầu lại." });
            if (snapshot > high) return Results.Conflict(new { error = "Dữ liệu phiên đã đổi. Hãy phân tích lại." });
            var cut = snapshot ?? high;
            var frozen = comments.Where(i => i.Id <= cut);
            var linked = frozen.Where(i => i.LeadId != null);
            var ids = linked.Select(i => i.LeadId!.Value).Distinct();
            var leadIds = await ids.Where(id => id > (after ?? 0)).OrderBy(id => id).Take(PageSize + 1).ToListAsync(ct);
            var total = await ids.CountAsync(ct);
            var unlinked = await frozen.CountAsync(i => i.LeadId == null, ct);
            var page = leadIds.Take(PageSize).ToArray();
            var records = await db.Leads.AsNoTracking().Where(l => page.Contains(l.Id))
                .Select(l => new { l.Id, l.Service, l.Status }).ToDictionaryAsync(l => l.Id, ct);
            var rows = new List<Row>(page.Length);
            foreach (var id in page)
            {
                ct.ThrowIfCancellationRequested();
                try
                {
                    if (!records.TryGetValue(id, out var lead))
                    {
                        rows.Add(new(id, "REVIEW", "LEAD_UNAVAILABLE", [], null, null, null));
                        continue;
                    }
                    var evidence = await linked.Where(i => i.LeadId == id && i.State == "Processed" && i.OccurredAt <= session.EndedAt)
                        .OrderByDescending(i => i.OccurredAt).ThenByDescending(i => i.Id)
                        .Select(i => new Comment(i.Id, i.Content)).Take(CommentLimit + 1).ToListAsync(ct);
                    if (evidence.Count == 0)
                    {
                        rows.Add(new(id, "REVIEW", "NO_PROCESSED_COMMENT", [], null, null, null));
                        continue;
                    }
                    if (evidence.Count > CommentLimit)
                    {
                        rows.Add(new(id, "REVIEW", "TOO_MANY_COMMENTS", [], null, null, null));
                        continue;
                    }
                    var signals = evidence.Select(c => Detect(c.Id, c.Text)).Where(s => s.Tags.Length > 0).ToArray();
                    var tags = signals.SelectMany(s => s.Tags).Distinct().Order().ToArray();
                    var tagEvidence = signals.SelectMany(s => s.Tags.Select(t => (Tag: t, s.Id)))
                        .GroupBy(x => x.Tag).ToDictionary(g => g.Key, g => g.First().Id);
                    var stop = signals.FirstOrDefault(s => s.Tags.Contains("DO_NOT_CONTACT"));
                    var strongest = signals.OrderByDescending(s => s.Intent).FirstOrDefault();
                    if (stop is not null || lead.Status is "Lost" or "Converted" || tags.Length == 0)
                    {
                        var reason = stop is not null ? "CONTACT_REVIEW" : lead.Status is "Lost" or "Converted" ? "CLOSED_LEAD" : "NO_CLEAR_SIGNAL";
                        rows.Add(new(id, "REVIEW", reason, tags, stop?.Id ?? strongest?.Id, null, null, tagEvidence));
                        continue;
                    }
                    var service = LiveConversationMatching.Normalize(lead.Service);
                    if (signals.Any(s => s.Ambiguous) || (tags.Contains("LICENSE_LOSS") && service is not ("cap mat gplx" or "cap lai gplx")) ||
                        (tags.Contains("LICENSE_EXCHANGE") && service != "cap doi gplx"))
                    {
                        rows.Add(new(id, "REVIEW", "VERIFY_SERVICE", tags, strongest!.Id, null, null, tagEvidence));
                        continue;
                    }
                    var preview = await LeadIntelligenceScores.Calculate(id, true,
                        new(strongest!.Id, strongest.Intent, 0, null, null, false, false), user, db, app.Configuration, ct, policy);
                    if (preview is not IValueHttpResult { Value: LeadIntelligenceScores.Score score })
                    {
                        rows.Add(new(id, "REVIEW", "EVIDENCE_CHANGED", tags, strongest.Id, null, null, tagEvidence));
                        continue;
                    }
                    var needsReview = score.DoNotContact || score.Eligibility != "ELIGIBLE";
                    rows.Add(new(id, needsReview ? "REVIEW" : "ANALYZED",
                        score.DoNotContact ? "CONTACT_REVIEW" : needsReview ? score.Eligibility : null,
                        tags, strongest.Id, score.Total, score.Model, tagEvidence));
                }
                catch (Exception ex) when (ex is DbException or InvalidOperationException && !ct.IsCancellationRequested)
                {
                    logs.CreateLogger("LiveSessionAnalysis").LogWarning("Analysis failed for session {SessionId}, lead {LeadId}: {Type}",
                        sessionId, id, ex.GetType().Name);
                    rows.Add(new(id, "ERROR", "RETRY", [], null, null, null));
                }
            }

            return Results.Ok(new { snapshot = cut.ToString(System.Globalization.CultureInfo.InvariantCulture),
                model = policy.Version, total, unlinkedComments = unlinked, newerComments = high > cut, rows,
                next = leadIds.Count > PageSize ? (int?)page[^1] : null });
        }).RequireAuthorization(p => p.RequireRole(Roles.Admin));
    }

    internal static Signal Detect(long id, string text)
    {
        var value = Spaces().Replace(LiveConversationMatching.Normalize(text), " ").Trim();
        var tags = new List<string>();
        if (OptOut().IsMatch(value)) return new(id, 0, false, ["DO_NOT_CONTACT"]);
        var ambiguous = Ambiguous().IsMatch(value);
        var price = Price().IsMatch(value);
        var docs = Documents().IsMatch(value);
        var when = Timing().IsMatch(value);
        var services = Service().IsMatch(value);
        var loss = Loss().IsMatch(value);
        var exchange = Exchange().IsMatch(value);
        var enroll = Enrollment().IsMatch(value);
        if (price) tags.Add("PRICE_QUESTION");
        if (docs) tags.Add("DOCUMENT_QUESTION");
        if (when) tags.Add("SCHEDULE_QUESTION");
        if (loss) tags.Add("LICENSE_LOSS");
        if (exchange) tags.Add("LICENSE_EXCHANGE");
        if (services || loss || exchange || enroll) tags.Add("SERVICE_INTEREST");
        return new(id, enroll && !ambiguous ? 4 : loss || exchange ? 2 : tags.Count > 0 ? 1 : 0, ambiguous, tags.ToArray());
    }

    [GeneratedRegex("[^a-z0-9]+")] private static partial Regex Spaces();
    [GeneratedRegex(@"\b(khong|ko|k|hong|dung) (can )?(lien he|goi dien|nhan tin|tu van)( nua)?\b|\bdung (goi|lien he|nhan tin)\b")] private static partial Regex OptOut();
    [GeneratedRegex(@"\b(khong|ko|chua) (muon|co nhu cau|dang ky|hoc)\b|\b(hoi giup|hoi ho|neu|gia su|cho ban em|cho nguoi khac)\b")] private static partial Regex Ambiguous();
    [GeneratedRegex(@"\b(hoc phi|le phi|bao gia|gia (bao nhieu|nhiu|bn|sao)|bao nhieu tien|bao nhiu tien|bn tien|chi phi)\b")] private static partial Regex Price();
    [GeneratedRegex(@"\b(giay to|ho so|thu tuc|can nop gi)\b")] private static partial Regex Documents();
    [GeneratedRegex(@"\b(lich hoc|lich thi|khai giang|bao lau|khi nao|may gio)\b")] private static partial Regex Timing();
    [GeneratedRegex(@"\b(hoc lai xe|hoc bang|bang lai|lai xe|thi bang|hang (a1|a|b|c1)|b (so san|so tu dong|ss|td))\b")] private static partial Regex Service();
    [GeneratedRegex(@"\b(mat bang|cap mat|cap lai (bang|gplx)|bang (lai )?(bi )?mat)\b")] private static partial Regex Loss();
    [GeneratedRegex(@"\b(cap doi|doi bang|doi gplx)\b")] private static partial Regex Exchange();
    [GeneratedRegex(@"\b(em|toi|minh|anh|chi) (muon|can|xin) (dang ky|ghi danh|dat lich)\b")] private static partial Regex Enrollment();

    private sealed record Comment(long Id, string Text);
    internal sealed record Signal(long Id, int Intent, bool Ambiguous, string[] Tags);
    private sealed record Row(int LeadId, string Status, string? Reason, string[] Tags, long? EvidenceId, int? ProposedScore, string? Model,
        Dictionary<string,long>? TagEvidence = null);
}
