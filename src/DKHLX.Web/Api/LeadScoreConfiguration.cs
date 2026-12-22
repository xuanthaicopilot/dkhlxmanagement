using System.Security.Claims;
using System.Text.Json;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Api.LeadIntelligenceScores;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal static class LeadScoreConfiguration
{
    private const string Table = "LeadScoreConfigurationV1";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    internal static readonly Thresholds StandardThresholds = new(80, 60, 40, 20);

    internal static void MapLeadScoreConfiguration(this WebApplication app)
    {
        if (!app.Configuration.GetValue<bool>("LEAD_SCORING_ENABLED")) return;
        var group = app.MapGroup("/api/lead-intelligence/configuration")
            .RequireAuthorization(p => p.RequireRole(Roles.Admin));

        group.MapGet("", async (AppDb db, CancellationToken ct) =>
        {
            var ready = await IntelligenceSchema.Has(db, Table, ct);
            var history = ready ? (await db.Database.SqlQuery<VersionRow>($"""
                SELECT Id, Version, Payload, CreatedAtUtc, Reason FROM LeadScoreConfigurationV1 ORDER BY Id DESC LIMIT 30
                """).ToListAsync(ct)).Select(row => new { row.Id, row.CreatedAtUtc, row.Reason,
                    Policy = Parse(row) }).ToArray() : [];
            return Results.Ok(new { ready, active = history.FirstOrDefault()?.Policy ?? Fallback(app.Configuration), history });
        });

        group.MapPost("/preview", async (Change input, ClaimsPrincipal user, AppDb db, CancellationToken ct) =>
        {
            Validate(input, false);
            var active = await Resolve(db, app.Configuration, ct);
            if (input.ExpectedVersion != active.Version) return Stale();
            var proposal = new Policy("preview", input.Weights!, input.Thresholds!);
            var examples = new List<object>();
            if (await IntelligenceSchema.Has(db, "LeadIntelligenceScoreV1", ct))
            {
                var ids = await db.Database.SqlQuery<int>($"""
                    SELECT s.LeadId AS Value FROM LeadIntelligenceScoreV1 s
                    JOIN Leads l ON l.Id=s.LeadId AND l.Status NOT IN ('Lost','Converted')
                    WHERE coalesce((SELECT z.Action FROM AuditLogs z WHERE z.Entity='Lead' AND z.RecordId=CAST(l.Id AS TEXT)
                    AND z.Action IN ('RecordArchive','RecordRestore') ORDER BY z.Id DESC LIMIT 1),'') <> 'RecordArchive'
                    GROUP BY s.LeadId ORDER BY max(s.Id) DESC LIMIT 8
                    """).ToListAsync(ct);
                foreach (var id in ids)
                {
                    if (await Calculate(id, true, null, user, db, app.Configuration, ct, active)
                            is IValueHttpResult { Value: Score old } &&
                        await Calculate(id, true, null, user, db, app.Configuration, ct, proposal)
                            is IValueHttpResult { Value: Score next })
                        examples.Add(new { leadId = id, current = old.Total, currentGrade = old.Grade,
                            proposed = next.Total, proposedGrade = next.Grade });
                }
            }
            return Results.Ok(new { active.Version, examples,
                scale = new[] { 20, 40, 60, 80, 100 }.Select(total =>
                    new { total, current = active.Thresholds.Grade(total), proposed = proposal.Thresholds.Grade(total) }) });
        });

        group.MapPost("", async (Change input, ClaimsPrincipal user, AppDb db, CancellationToken ct) =>
        {
            Validate(input, true);
            if (!await IntelligenceSchema.Has(db, Table, ct)) return Results.Json(new
            {
                error = "Chưa có bảng cấu hình SQLite. Sao lưu và chạy migrate-live-replay bằng image mới trước khi lưu."
            }, statusCode: 503);
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var active = await Resolve(db, app.Configuration, ct);
            if (input.ExpectedVersion != active.Version) return Stale();
            if (active.Weights == input.Weights && active.Thresholds == input.Thresholds)
                return Results.Ok(new { active, changed = false });
            var policy = new Policy("dkhlx-ui-" + Guid.NewGuid().ToString("N"), input.Weights!, input.Thresholds!);
            var payload = JsonSerializer.Serialize(policy, Json);
            var at = DateTime.UtcNow.ToString("O");
            var actor = UserId(user);
            var reason = input.Reason!.Trim();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO LeadScoreConfigurationV1(Version,Payload,CreatedAtUtc,ActorId,Reason)
                VALUES ({policy.Version},{payload},{at},{actor},{reason})
                """, ct);
            Audit(db, actor, "ActivateLeadScoreConfiguration", "LeadScoreConfiguration", policy.Version);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return Results.Ok(new { active = policy, changed = true });
        });
    }

    private static Policy Fallback(IConfiguration cfg)
    {
        var (version, weights) = ModelConfiguration(cfg);
        return new(version, weights, StandardThresholds);
    }

    internal static async Task<Policy> Resolve(AppDb db, IConfiguration cfg, CancellationToken ct)
    {
        if (!await IntelligenceSchema.Has(db, Table, ct)) return Fallback(cfg);
        var row = await db.Database.SqlQuery<VersionRow>($"""
            SELECT Id, Version, Payload, CreatedAtUtc, Reason FROM LeadScoreConfigurationV1 ORDER BY Id DESC LIMIT 1
            """).SingleOrDefaultAsync(ct);
        return row is null ? Fallback(cfg) : Parse(row);
    }

    private static Policy Parse(VersionRow row)
    {
        var policy = JsonSerializer.Deserialize<Policy>(row.Payload, Json)
            ?? throw new InvalidOperationException("Cấu hình điểm lưu trữ không hợp lệ.");
        if (policy.Version != row.Version || !Valid(policy.Weights, policy.Thresholds))
            throw new InvalidOperationException("Cấu hình điểm lưu trữ không hợp lệ.");
        return policy;
    }

    private static bool Valid(ScoringWeights? weights, Thresholds? thresholds)
    {
        if (weights is null || thresholds is null) return false;
        int[] caps = [weights.Intent, weights.Fit, weights.Readiness, weights.Contact, weights.Recency];
        return caps.All(x => x is >= 0 and <= 100) && caps.Sum() == 100 &&
            thresholds.Cold >= 1 && thresholds.Cold < thresholds.Potential && thresholds.Potential < thresholds.Warm &&
            thresholds.Warm < thresholds.Hot && thresholds.Hot <= 100;
    }

    private static void Validate(Change input, bool save)
    {
        Need(input.ExpectedVersion is { Length: > 0 and <= 80 } && Valid(input.Weights, input.Thresholds),
            "Tổng 5 trọng số phải bằng 100; các ngưỡng Lạnh, Tiềm năng, Ấm, Nóng phải tăng dần từ 1 đến 100.");
        if (save) Required(input.Reason, 300);
    }

    private static IResult Stale() => Results.Conflict(new { error = "Cấu hình đã đổi. Tải lại trước khi áp dụng." });
    internal sealed record Change(string? ExpectedVersion, ScoringWeights? Weights, Thresholds? Thresholds, string? Reason);
    internal sealed record Policy(string Version, ScoringWeights Weights, Thresholds Thresholds);
    internal sealed record Thresholds(int Hot, int Warm, int Potential, int Cold)
    {
        internal string Grade(int total) => total >= Hot ? "HOT" : total >= Warm ? "WARM" :
            total >= Potential ? "POTENTIAL" : total >= Cold ? "COLD" : "UNQUALIFIED";
    }
    internal sealed record VersionRow(int Id, string Version, string Payload, string CreatedAtUtc, string Reason);
}
