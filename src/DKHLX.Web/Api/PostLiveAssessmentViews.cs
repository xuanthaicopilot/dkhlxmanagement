using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal static class PostLiveAssessmentViews
{
    private const int PageSize = 30;
    private sealed record Stored(int SessionId, int LeadId, string Status, string? Reason,
        string? ResultJson, string? ScoreJson, string UpdatedAtUtc);
    private sealed record StatusCount(string Status, int Count);
    private sealed record Fact(string Field, string Value, long CommentId, string Quote);
    private sealed record ViewRow(int SessionId,int LeadId,string Status,string? Reason,List<Fact> Facts,
        int? Score,string? Grade,string? Model,string UpdatedAtUtc);

    internal static bool Enabled(IConfiguration cfg) =>
        cfg.GetValue<bool>("PostLiveAI:Enabled") && cfg.GetValue<bool>("LEAD_SCORING_ENABLED");

    internal static void MapPostLiveAssessmentViews(this WebApplication app)
    {
        if (!Enabled(app.Configuration)) return;
        app.MapGet("/api/live/sessions/{sessionId:int}/post-live-ai", async (int sessionId, int? after,
            AppDb db, IConfiguration cfg, CancellationToken ct) =>
        {
            if (after is < 0) return Results.BadRequest();
            var session = await db.LiveSessions.AsNoTracking().SingleOrDefaultAsync(s => s.Id == sessionId, ct);
            if (session is null) return Results.NotFound();
            if (!await IntelligenceSchema.Has(db, "PostLiveAssessmentV1", ct))
                return Results.Ok(new { state = "needs_migration" });
            if (session.EndedAt is null)
                return Results.Ok(new { state = "live_not_ended" });

            var source = db.LiveInteractions.AsNoTracking().Where(x => x.LiveSessionId == sessionId && x.Kind == "Comment");
            var pending = await source.CountAsync(x => x.State == "Pending", ct);
            var processed = source.Where(x => x.State == "Processed" && x.OccurredAt <= session.EndedAt.Value);
            var total = await processed.Where(x => x.LeadId != null).Select(x => x.LeadId).Distinct().CountAsync(ct);
            var unlinked = await processed.CountAsync(x => x.LeadId == null, ct);
            var failed = await source.CountAsync(x => x.State == "DeadLetter", ct);
            var counts = await db.Database.SqlQuery<StatusCount>($"""
                SELECT Status, COUNT(*) AS Count FROM PostLiveAssessmentV1 WHERE SessionId={sessionId} GROUP BY Status
                """).ToListAsync(ct);
            var cursor = after ?? 0;
            var rows = await db.Database.SqlQuery<Stored>($"""
                SELECT SessionId, LeadId, Status, Reason, ResultJson, ScoreJson, UpdatedAtUtc
                FROM PostLiveAssessmentV1 WHERE SessionId={sessionId} AND LeadId>{cursor}
                ORDER BY LeadId LIMIT {PageSize+1}
                """).ToListAsync(ct);
            var cutoff = cfg["PostLiveAI:StartUtc"];
            var cutoffValid = !string.IsNullOrWhiteSpace(cutoff) && cutoff.EndsWith('Z') &&
                DateTimeOffset.TryParse(cutoff, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out _);
            var callLimit = Math.Clamp(cfg.GetValue("PostLiveAI:MaxCallsPerDay",100),0,1000);
            var todayUtc = DateTime.UtcNow.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture);
            var callsToday = await IntelligenceSchema.Has(db,"PostLiveAIBudgetV1",ct)
                ? await db.Database.SqlQuery<int>($"SELECT Calls AS Value FROM PostLiveAIBudgetV1 WHERE DayUtc={todayUtc}").SingleOrDefaultAsync(ct)
                : 0;
            var state = !cutoffValid ? "needs_start" :
                string.IsNullOrWhiteSpace(cfg["PostLiveAI:Model"]) || cfg.GetValue("PostLiveAI:Port",11434) is <1 or >65535 ? "needs_model" :
                session.EndedAt.Value < DateTimeOffset.Parse(cutoff!, CultureInfo.InvariantCulture).UtcDateTime ? "before_start" :
                pending > 0 ? "waiting_comments" : total == 0 ? "no_linked_leads" :
                callsToday >= callLimit ? "call_limit_reached" : "ready";
            return Results.Ok(new {
                state, total, pending, unlinked, failed, callsToday, callLimit, apply = cfg.GetValue<bool>("PostLiveAI:Apply"), counts,
                next = rows.Count > PageSize ? (int?)rows[PageSize-1].LeadId : null,
                rows = await ProtectEvidence(db,rows.Take(PageSize),ct)
            });
        }).RequireAuthorization(p => p.RequireRole(Roles.Admin));

        app.MapGet("/api/leads/{leadId:int}/post-live-ai", async (int leadId, AppDb db, ClaimsPrincipal user, CancellationToken ct) =>
        {
            if (!await Leads(db,user).AsNoTracking().AnyAsync(l=>l.Id==leadId, ct)) return Results.NotFound();
            if (!await IntelligenceSchema.Has(db,"PostLiveAssessmentV1",ct))
                return Results.Ok(new { state="needs_migration", rows=Array.Empty<object>() });
            var rows=await db.Database.SqlQuery<Stored>($"""
                SELECT SessionId, LeadId, Status, Reason, ResultJson, ScoreJson, UpdatedAtUtc
                FROM PostLiveAssessmentV1 WHERE LeadId={leadId}
                ORDER BY SessionId DESC LIMIT 15
                """).ToListAsync(ct);
            return Results.Ok(new { state="ready", rows=await ProtectEvidence(db,rows,ct) });
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin,Roles.Advisor));
    }

    private static async Task<ViewRow[]> ProtectEvidence(AppDb db,IEnumerable<Stored> stored,CancellationToken ct)
    {
        var rows=stored.Select(View).ToArray();
        var keys=rows.SelectMany(r=>r.Facts).Select(f=>f.CommentId).Distinct().ToArray();
        var current=await db.LiveInteractions.AsNoTracking()
            .Where(x=>keys.Contains(x.Id) && x.Kind=="Comment" && x.State=="Processed" && x.LeadId!=null &&
                db.LiveSessions.Any(s=>s.Id==x.LiveSessionId && s.EndedAt!=null && x.OccurredAt<=s.EndedAt))
            .Select(x=>new {x.Id,x.LiveSessionId,x.LeadId,x.Content}).ToDictionaryAsync(x=>x.Id,ct);
        return rows.Select(r=>(r.Score!=null && r.Facts.Count==0) ||
            r.Facts.Any(f=>!current.TryGetValue(f.CommentId,out var x) || x.LiveSessionId!=r.SessionId ||
                x.LeadId!=r.LeadId || !PostLiveInference.Redact(x.Content).Contains(f.Quote,StringComparison.Ordinal))
            ? r with {Status="REVIEW",Reason="STALE_EVIDENCE",Facts=[],Score=null,Grade=null,Model=null} : r).ToArray();
    }

    private static ViewRow View(Stored row)
    {
        var facts=new List<Fact>();
        int? score=null;
        string? grade=null,model=null;
        try
        {
            if (!string.IsNullOrWhiteSpace(row.ResultJson))
            {
                using var parsed=JsonDocument.Parse(row.ResultJson);
                if (parsed.RootElement.ValueKind==JsonValueKind.Object &&
                    parsed.RootElement.TryGetProperty("facts",out var entries) && entries.ValueKind==JsonValueKind.Array)
                foreach (var f in entries.EnumerateArray().Take(12))
                {
                    if (f.ValueKind!=JsonValueKind.Object || !f.TryGetProperty("commentId",out var id) ||
                        id.ValueKind!=JsonValueKind.Number || !id.TryGetInt64(out var commentId) || commentId<=0) continue;
                    var field=Text(f,"field",80);
                    var value=Text(f,"value",160);
                    if (field.Length>0 && value.Length>0) facts.Add(new(field,value,commentId,Text(f,"quote",240)));
                }
            }
            if (!string.IsNullOrWhiteSpace(row.ScoreJson))
            {
                using var parsed=JsonDocument.Parse(row.ScoreJson);
                if (parsed.RootElement.ValueKind==JsonValueKind.Object)
                {
                    if (parsed.RootElement.TryGetProperty("total",out var total) && total.ValueKind==JsonValueKind.Number &&
                        total.TryGetInt32(out var v) && v is >=0 and <=100)score=v;
                    grade=Text(parsed.RootElement,"grade",40);
                    model=Text(parsed.RootElement,"model",80);
                }
            }
        }
        catch(JsonException) { }
        // Expose only the known structured result, never the provider's original response.
        var reason = row.Reason?.Length <= 80 && row.Reason.All(ch => char.IsAsciiLetterOrDigit(ch) || ch=='_')
            ? row.Reason : null;
        return new ViewRow(row.SessionId,row.LeadId,row.Status,reason,facts,score,grade,model,row.UpdatedAtUtc);
    }

    private static string Text(JsonElement item,string key,int limit)
    {
        if (!item.TryGetProperty(key,out var value) || value.ValueKind is not (JsonValueKind.String or JsonValueKind.Number or JsonValueKind.True or JsonValueKind.False)) return "";
        var text=value.ToString();
        return text[..Math.Min(text.Length,limit)];
    }
}
