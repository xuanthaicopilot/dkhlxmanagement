using System.Security.Claims;
using System.Text.Json;
using DKHLX.Web.Services;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal static class LeadIntelligenceScores
{
    private const string Model = "dkhlx-score-v1";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    internal static void MapLeadIntelligenceScores(this WebApplication app)
    {
        if (!app.Configuration.GetValue<bool>("LEAD_SCORING_ENABLED")) return;
        app.MapGet("/api/lead-intelligence", ListScores)
            .RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Advisor));
        app.MapPost("/api/lead-intelligence/scores.csv", async ([AsParameters] ScoreFilter filter, ExportInput input,
            ClaimsPrincipal user, AppDb db, CancellationToken ct) =>
        {
            if (!await IntelligenceSchema.Has(db, "LeadIntelligenceScoreV1", ct)) return Results.StatusCode(503);
            var reason = Required(input.Reason, 500);
            var rows = await FilterScores(db, user, filter).Take(5001).ToListAsync(ct);
            Need(rows.Count <= 5000, "Thu hẹp bộ lọc để xuất tối đa 5.000 Lead.");
            var file = Management.Csv("lead-intelligence.csv",
                ["leadId", "service", "total", "grade", "eligibility", "permission", "sessionId", "scoredAt", "care"],
                rows.Select(x => new[] { x.LeadId.ToString(), x.Service, x.Total.ToString(), x.Grade, x.Eligibility,
                    x.Permission, x.SessionId.ToString(), x.CreatedAtUtc, x.Care }));
            await Management.RecordExport(db, user, "LeadIntelligence", rows.Count, reason);
            return file;
        }).RequireAuthorization(p => p.RequireRole(Roles.Admin));
        app.MapPost("/api/lead-intelligence/recalculate", async (BatchScore input, ClaimsPrincipal user, AppDb db,
            IConfiguration cfg, CancellationToken ct) =>
        {
            Need(input.LeadIds is { Length: > 0 and <= 50 } && input.LeadIds.All(x => x > 0) &&
                input.LeadIds.Distinct().Count() == input.LeadIds.Length, "Chọn từ 1 đến 50 Lead khác nhau.");
            if (!await IntelligenceSchema.Has(db, "LeadIntelligenceScoreV1", ct)) return Results.StatusCode(503);
            var scoringModel = await LeadScoreConfiguration.Resolve(db, cfg, ct);
            if (input.ExpectedModel is not null && input.ExpectedModel != scoringModel.Version)
                return Results.Conflict(new { error = "Phiên bản chấm điểm đã đổi. Hãy xem trước lại." });
            // Commit each lead separately using a single model snapshot.
            var results = new List<object>();
            foreach (var leadId in input.LeadIds)
            {
                var result = await Calculate(leadId, input.Preview, null, user, db, cfg, ct, scoringModel);
                if (result is IValueHttpResult { Value: Score score })
                    results.Add(new { leadId, status = "SCORED", score.Total, score.Grade, score.Model });
                else
                    results.Add(new { leadId, status = "NO_VALID_EVIDENCE" });
                db.ChangeTracker.Clear();
            }
            return Results.Ok(new { input.Preview, model = scoringModel.Version, results });
        }).RequireAuthorization(p => p.RequireRole(Roles.Admin));
        app.MapPost("/api/lead-intelligence/refresh-recency", async (AppDb db, CancellationToken ct) =>
        {
            if (!await IntelligenceSchema.Has(db, "LeadIntelligenceScoreV1", ct)) return Results.StatusCode(503);
            return Results.Ok(new { updated = await RefreshRecency(db, DateTime.UtcNow, ct) });
        }).RequireAuthorization(p => p.RequireRole(Roles.Admin));
        var group = app.MapGroup("/api/leads/{leadId:int}/intelligence")
            .RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Advisor));

        group.MapGet("", async (int leadId, ClaimsPrincipal user, AppDb db, IConfiguration cfg, CancellationToken ct) =>
        {
            if (!await IntelligenceSchema.Has(db, "LeadIntelligenceScoreV1", ct)) return Results.StatusCode(503);
            if (!await Leads(db, user).AnyAsync(x => x.Id == leadId, ct)) return Results.NotFound();
            var rows = await db.Database.SqlQuery<SavedScore>($"""
                SELECT Id,EvidenceId,Payload,Total,CreatedAtUtc FROM LeadIntelligenceScoreV1
                WHERE LeadId={leadId} ORDER BY Id DESC LIMIT 30
                """).ToListAsync(ct);
            var candidateEvidence = await db.LiveInteractions.AsNoTracking()
                .Where(x => x.LeadId == leadId && x.Kind == "Comment" && x.State=="Processed" && x.OccurredAt<=DateTime.UtcNow &&
                    db.LiveSessions.Any(s => s.Id == x.LiveSessionId && s.EndedAt != null))
                .OrderByDescending(x => x.OccurredAt).ThenByDescending(x => x.Id).Take(30)
                .Select(x => new { x.Id, x.Content, x.OccurredAt, x.LiveSessionId }).ToListAsync(ct);
            var conversation = await db.Database.SqlQuery<ReviewedTurn>($"""
                SELECT i.Id AS CommentId, i.Content AS CustomerComment, i.LiveSessionId, i.OccurredAt,
                       t.Id AS TranscriptId, t.Text AS HostReply, r.Id AS ReplayId
                FROM LeadConversationLinkV1 l JOIN LiveInteractions i ON i.Id=l.CommentId
                JOIN LeadTranscriptV1 t ON t.Id=l.TranscriptId JOIN LeadIntelligenceReplayV1 r ON r.Id=t.ReplayId
                WHERE i.LeadId={leadId} AND r.SessionId=i.LiveSessionId AND l.Status='CONFIRMED'
                ORDER BY i.OccurredAt DESC,i.Id DESC,t.Id DESC LIMIT 30
                """).ToListAsync(ct);
            var insights = await db.Database.SqlQuery<ReviewedTags>($"""
                SELECT b.SessionId, b.CreatedAtUtc, m.Payload FROM LeadMuseResultV1 m
                JOIN LeadMuseBatchV1 b ON b.Id=m.BatchId
                WHERE m.LeadId={leadId} AND m.Status='APPROVED'
                ORDER BY b.CreatedAtUtc DESC,b.Id DESC LIMIT 30
                """).ToListAsync(ct);
            return Results.Ok(new { model = cfg["LeadIntelligence:ScoringModelVersion"] ?? Model, candidateEvidence, conversation,
                postLiveAIEnabled = PostLiveAssessmentViews.Enabled(cfg),
                matchingEnabled = cfg.GetValue<bool>("CONVERSATION_MATCHING_ENABLED"),
                insights = insights.Select(i => new
                {
                    i.SessionId, i.CreatedAtUtc,
                    result = JsonSerializer.Deserialize<LiveMuseReview.ResultRow>(i.Payload, Json)
                }),
                history = rows.Select(r => new
                { r.Id, r.EvidenceId, r.Total, r.CreatedAtUtc, score = JsonSerializer.Deserialize<Score>(r.Payload, Json) }) });
        });

        group.MapPost("/score", (int leadId, bool? preview, ScoreInput input, ClaimsPrincipal user, AppDb db,
            IConfiguration cfg, CancellationToken ct) => Calculate(leadId, preview == true, input, user, db, cfg, ct));
    }

    internal static async Task<IResult> Calculate(int leadId, bool preview, ScoreInput? input, ClaimsPrincipal user,
        AppDb db, IConfiguration cfg, CancellationToken ct, LeadScoreConfiguration.Policy? modelOverride = null)
    {
        if (!await IntelligenceSchema.Has(db, "LeadIntelligenceScoreV1", ct)) return Results.StatusCode(503);
        var policy = modelOverride ?? await LeadScoreConfiguration.Resolve(db, cfg, ct);
        var (modelVersion, weights, thresholds) = policy;
        await using var tx = preview ? null : await db.Database.BeginTransactionAsync(ct);
        var lead = await Leads(db, user).Include(x => x.Contact).SingleOrDefaultAsync(x => x.Id == leadId, ct);
        if (lead is null) return Results.NotFound();
        var previous = await db.Database.SqlQuery<string>($"""
            SELECT Payload AS Value FROM LeadIntelligenceScoreV1 WHERE LeadId={leadId} ORDER BY Id DESC LIMIT 1
            """).SingleOrDefaultAsync(ct);
        var now = DateTime.UtcNow;
        var today = DateOnly.FromDateTime(now.AddHours(7));
        DateOnly? target = null;
        if (input is null)
        {
            if (lead.Status is "Lost" or "Converted" || previous is null) return Results.NotFound();
            var saved = JsonSerializer.Deserialize<Score>(previous, Json);
            input = saved?.Input;
            target = saved?.ServiceTargetDate;
            if (target == null && input?.DaysUntilService is >= 0 and <= 36500)
            {
                // Legacy recency-only snapshots copied the input. Use the first snapshot in
                // the current uninterrupted run of identical inputs, not its latest refresh.
                var anchor = await db.Database.SqlQuery<string>($"""
                    SELECT CreatedAtUtc AS Value FROM LeadIntelligenceScoreV1
                    WHERE LeadId={leadId} AND Id>coalesce((SELECT max(h.Id) FROM LeadIntelligenceScoreV1 h
                      WHERE h.LeadId={leadId} AND json_extract(h.Payload,'$.input')!=json_extract({previous},'$.input')),0)
                    ORDER BY Id LIMIT 1
                    """).SingleAsync(ct);
                if (DateTimeOffset.TryParse(anchor,out var stamp))
                    target = DateOnly.FromDateTime(stamp.UtcDateTime.AddHours(7)).AddDays(input.DaysUntilService.Value);
            }
            if (input is null) return Results.NotFound();
        }
        Need(input.Intent is >= 0 and <= 4 && input.Readiness is >= 0 and <= 3 &&
            input.DaysUntilService is null or (>= 0 and <= 36500) && (input.PreferredArea?.Length ?? 0) <= 160 &&
            !(input.TravelConfirmed && input.TravelUnavailable),
            "Dữ liệu chấm điểm không hợp lệ.");
        var evidence = await db.LiveInteractions.AsNoTracking().SingleOrDefaultAsync(x =>
            x.Id == input.EvidenceId && x.LeadId == leadId && x.Kind == "Comment" && x.State=="Processed" && x.OccurredAt<=now &&
            db.LiveSessions.Any(s => s.Id == x.LiveSessionId && s.EndedAt != null), ct);
        if (evidence is null) return Results.NotFound();
        if (input.DaysUntilService is int days) target ??= today.AddDays(days);
        var remaining = target.HasValue ? Math.Max(0,target.Value.DayNumber - today.DayNumber) : (int?)null;
        var permissions = await db.ContactPermissions.AsNoTracking()
            .Where(x => x.ContactId == lead.ContactId && x.Purpose == "Consultation").ToListAsync(ct);
        var withdrawn = permissions.Any(x => x.State == "Withdrawn");
        var phoneGranted = permissions.Any(x => x.State == "Granted" && x.Channel == "Điện thoại");
        var inbox = await db.Conversations.AnyAsync(x => x.LeadId == lead.Id &&
            db.Messages.Any(m => m.ConversationId == x.Id && m.Direction == "Inbound") &&
            db.Messages.Any(m => m.ConversationId == x.Id && m.Direction == "Outbound" && m.State == "Delivered"), ct);
        var last = await db.Database.SqlQuery<DateTime?>($"""
            SELECT max(At) AS Value FROM (
              SELECT max(i.OccurredAt) AS At FROM LiveInteractions i WHERE i.LeadId={leadId} AND i.Kind='Comment'
                AND i.State='Processed' AND i.OccurredAt<={now}
              UNION ALL SELECT max(m.At) FROM Conversations c JOIN Messages m ON c.Id=m.ConversationId
                WHERE c.LeadId={leadId} AND m.Direction='Inbound' AND m.State='Received' AND m.At<={now})
            """).SingleAsync(ct);
        var recencyHours = last.HasValue ? (now - last.Value).TotalHours : double.PositiveInfinity;
        var nationwide = ConfigValues(cfg, "NationwideServices", ["Cấp đổi GPLX","Cấp mất GPLX","Cấp lại GPLX"]);
        var regional = ConfigValues(cfg, "RegionalServices", ["A1", "A", "B tự động", "B số sàn", "C1"]);
        var areas = ConfigValues(cfg, "TrainingAreas", ["TP.HCM","TP HCM","TPHCM","Hồ Chí Minh","Thành phố Hồ Chí Minh","Bình Dương"]);
        var area = input.PreferredArea?.Trim() ?? "";
        var service = LiveConversationMatching.Normalize(lead.Service);
        var isNationwide = nationwide.Contains(service);
        var eligible = isNationwide ? "ELIGIBLE" :
            !regional.Contains(service) ? "SERVICE_UNSUPPORTED" :
            input.TravelConfirmed || (area.Length > 0 && areas.Contains(LiveConversationMatching.Normalize(area))) ? "ELIGIBLE" :
            area.Length == 0 || areas.Count == 0 ? "LOCATION_UNKNOWN" :
            input.TravelUnavailable ? "OUT_OF_SERVICE_AREA" : "TRAVEL_CONFIRMATION_REQUIRED";

        int[] intentPoints = [0, 8, 18, 28, 35];
        int[] standardReadiness = [0, 5, 5, 10];
        int[] procedureReadiness = [0, 5, 7, 10];
        var intent = intentPoints[input.Intent];
        var fit = eligible switch { "ELIGIBLE" => 25, "SERVICE_UNSUPPORTED" => 0, _ => 10 };
        var timing = remaining switch { null => 0, <= 7 => 10, <= 30 => 7, <= 90 => 4, _ => 1 };
        var readiness = timing + (isNationwide ? procedureReadiness : standardReadiness)[input.Readiness];
        var contact = lead.Contact.Phone.Length > 0 ? (input.PhoneVerified && phoneGranted && !withdrawn ? 15 : 12) :
            inbox ? 10 : evidence.ExternalUserId.Length > 0 ? 5 : 0;
        var recency = recencyHours switch { < 0 => 0, <= 24 => 5, <= 72 => 4, <= 168 => 2, _ => 0 };
        intent = Weighted(intent, 35, weights.Intent);
        fit = Weighted(fit, 25, weights.Fit);
        readiness = Weighted(readiness, 20, weights.Readiness);
        contact = Weighted(contact, 15, weights.Contact);
        recency = Weighted(recency, 5, weights.Recency);
        var total = intent + fit + readiness + contact + recency;
        var grade = thresholds.Grade(total);
        var score = new Score(modelVersion, evidence.OccurredAt, input, lead.Service, eligible, withdrawn, phoneGranted,
            grade, intent, fit, readiness, contact, recency, total, weights, target, last, thresholds);
        if (preview == true) return Results.Ok(score);
        var payload = JsonSerializer.Serialize(score, Json);
        if (previous != payload)
        {
            var timestamp = now.ToString("O");
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO LeadIntelligenceScoreV1(LeadId,EvidenceId,Payload,Total,CreatedAtUtc)
                VALUES ({leadId},{input.EvidenceId},{payload},{total},{timestamp})
                """, ct);
            Audit(db, UserId(user), "ScoreLeadIntelligence", "Lead", leadId);
        }

        if (eligible != "ELIGIBLE" || withdrawn)
            await CustomerCare.CancelHotTasks(db, leadId);
        var taskKey = "lead-intelligence/verify-area/" + leadId;
        if (cfg.GetValue<bool>("CUSTOMER_CARE_AUTOMATION_ENABLED") && input.Intent >= 2 && !withdrawn &&
            lead.Status is not ("Lost" or "Converted") && lead.OwnerId.Length > 0 &&
            eligible is "LOCATION_UNKNOWN" or "TRAVEL_CONFIRMATION_REQUIRED" &&
            !await db.Activities.AnyAsync(x => x.SourceKey == taskKey && !x.Done && x.State != "Cancelled", ct))
        {
            db.Activities.Add(new Activity { LeadId = leadId, OwnerId = lead.OwnerId, CreatedBy = UserId(user),
                Kind = "FollowUp", Title = "Rà soát khu vực phục vụ từ hồ sơ", SourceKey = taskKey,
                DueAt = ReviewDueAt(cfg, now) });
            Audit(db, UserId(user), "CreateLeadIntelligenceReviewTask", "Lead", leadId);
        }
        await db.SaveChangesAsync(ct);
        await tx!.CommitAsync(ct);
        return Results.Ok(score);
    }

    private static DateTime? ReviewDueAt(IConfiguration cfg, DateTime now)
    {
        var options = cfg.GetSection("LeadIntelligence:AreaReviewSla");
        var minutes = options.GetValue("Minutes", 0);
        if (minutes == 0) return null;
        var start = options.GetValue("StartHour", 8);
        var end = options.GetValue("EndHour", 17);
        var days = options.GetSection("Workdays").Get<DayOfWeek[]>() ??
            [DayOfWeek.Monday, DayOfWeek.Tuesday, DayOfWeek.Wednesday, DayOfWeek.Thursday, DayOfWeek.Friday];
        Need(minutes is > 0 and <= 1440 && start is >= 0 and < 24 && end > start && end <= 24 &&
            days.Length > 0 && days.All(Enum.IsDefined), "Kiểm tra cấu hình SLA rà soát khu vực.");
        var remaining = TimeSpan.FromMinutes(minutes);
        var local = now.AddHours(7);
        while (true)
        {
            var from = local.Date.AddHours(start);
            var to = local.Date.AddHours(end);
            if (days.Contains(local.DayOfWeek) && local < to)
            {
                if (local < from) local = from;
                if (local + remaining <= to) return (local + remaining).AddHours(-7);
                remaining -= to - local;
            }
            local = local.Date.AddDays(1);
        }
    }

    internal static (string Version, ScoringWeights Weights) ModelConfiguration(IConfiguration cfg)
    {
        var version = (cfg["LeadIntelligence:ScoringModelVersion"] ?? Model).Trim();
        var section = cfg.GetSection("LeadIntelligence:ScoringWeights");
        var weights = new ScoringWeights(section.GetValue("Intent", 35), section.GetValue("Fit", 25),
            section.GetValue("Readiness", 20), section.GetValue("Contact", 15), section.GetValue("Recency", 5));
        var caps = new[] { weights.Intent, weights.Fit, weights.Readiness, weights.Contact, weights.Recency };
        Need(caps.All(x => x is >= 0 and <= 100) && caps.Sum() == 100 && version.Length is > 0 and <= 80,
            "Kiểm tra phiên bản và tổng trọng số mô hình điểm.");
        Need(weights == new ScoringWeights(35, 25, 20, 15, 5) || version != Model,
            "Đặt phiên bản mới khi thay trọng số mặc định.");
        return (version, weights);
    }

    private static int Weighted(int value, int baseline, int weight) =>
        (int)Math.Round(value * weight / (decimal)baseline, MidpointRounding.AwayFromZero);

    internal static Task<int> RefreshRecency(AppDb db, DateTime utc, CancellationToken ct)
    {
        var stamped = utc.ToString("O");
        var day = utc.AddHours(-24);
        var threeDays = utc.AddHours(-72);
        var week = utc.AddHours(-168);
        return db.Database.ExecuteSqlInterpolatedAsync($"""
            WITH latest AS (
                SELECT s.*, (SELECT max(At) FROM (
                    SELECT max(i.OccurredAt) AS At FROM LiveInteractions i WHERE i.LeadId=s.LeadId
                      AND i.Kind='Comment' AND i.State='Processed' AND i.OccurredAt<={utc}
                    UNION ALL SELECT max(m.At) FROM Conversations c JOIN Messages m ON c.Id=m.ConversationId
                      WHERE c.LeadId=s.LeadId AND m.Direction='Inbound' AND m.State='Received' AND m.At<={utc})) AS LatestAt
                FROM LeadIntelligenceScoreV1 s JOIN Leads l ON l.Id=s.LeadId
                WHERE l.Status NOT IN ('Lost','Converted')
                  AND coalesce((SELECT z.Action FROM AuditLogs z WHERE z.Entity='Lead' AND z.RecordId=CAST(l.Id AS TEXT)
                    AND z.Action IN ('RecordArchive','RecordRestore') ORDER BY z.Id DESC LIMIT 1),'') <> 'RecordArchive'
                  AND s.Id=(SELECT max(h.Id) FROM LeadIntelligenceScoreV1 h WHERE h.LeadId=s.LeadId)
            ), current_score AS (
                SELECT *, CAST(json_extract(Payload,'$.recency') AS INTEGER) AS OldRecency,
                    coalesce(json_extract(Payload,'$.weights.recency'),5) AS RecencyWeight,
                    CASE WHEN LatestAt>={day} THEN 5 WHEN LatestAt>={threeDays} THEN 4
                         WHEN LatestAt>={week} THEN 2 ELSE 0 END AS RawRecency
                FROM latest
            ), weighted AS (
                SELECT *, CAST(round(RawRecency * RecencyWeight / 5.0) AS INTEGER) AS NewRecency FROM current_score
            ), updated AS (
                SELECT *, Total - OldRecency + NewRecency AS NewTotal FROM weighted
                WHERE NewRecency!=OldRecency OR julianday(LatestAt) IS NOT julianday(json_extract(Payload,'$.lastInteractionAt'))
                ORDER BY Id LIMIT 200
            )
            INSERT INTO LeadIntelligenceScoreV1(LeadId,EvidenceId,Payload,Total,CreatedAtUtc)
            SELECT LeadId,EvidenceId,json_set(Payload,'$.lastInteractionAt',replace(LatestAt,' ','T'),'$.total',NewTotal,'$.recency',NewRecency,'$.grade',
                CASE WHEN NewTotal>=coalesce(json_extract(Payload,'$.thresholds.hot'),80) THEN 'HOT'
                     WHEN NewTotal>=coalesce(json_extract(Payload,'$.thresholds.warm'),60) THEN 'WARM'
                     WHEN NewTotal>=coalesce(json_extract(Payload,'$.thresholds.potential'),40) THEN 'POTENTIAL'
                     WHEN NewTotal>=coalesce(json_extract(Payload,'$.thresholds.cold'),20) THEN 'COLD' ELSE 'UNQUALIFIED' END),NewTotal,{stamped}
            FROM updated
            """, ct);
    }

    private static async Task<IResult> ListScores(ClaimsPrincipal user, AppDb db, [AsParameters] ScoreFilter filter,
        int? page, CancellationToken ct)
    {
        if (!await IntelligenceSchema.Has(db, "LeadIntelligenceScoreV1", ct)) return Results.StatusCode(503);
        return Results.Ok(await FilterScores(db, user, filter).Skip((Math.Clamp(page ?? 1, 1, 10000) - 1) * 30)
            .Take(30).ToListAsync(ct));
    }

    private static IOrderedQueryable<ScoredLead> FilterScores(AppDb db, ClaimsPrincipal user, ScoreFilter filter)
    {
        var (grade, eligibility, service, phone, permission, owner, session, sort, care) = filter;
        var actor = UserId(user);
        var allOwners = user.IsInRole(Roles.Admin);
        var now = DateTime.UtcNow;
        var rows = db.Database.SqlQuery<ScoredLead>($"""
            SELECT l.Id AS LeadId, c.Name, l.OwnerId, l.Status, l.Service, s.Total,
                json_extract(s.Payload,'$.grade') AS Grade, json_extract(s.Payload,'$.eligibility') AS Eligibility,
                CASE WHEN c.Phone='' THEN 0 ELSE 1 END AS HasPhone, s.CreatedAtUtc,
                CASE WHEN EXISTS(SELECT 1 FROM ContactPermissions p WHERE p.ContactId=l.ContactId
                    AND p.Purpose='Consultation' AND p.State='Withdrawn') THEN 'Withdrawn'
                     WHEN EXISTS(SELECT 1 FROM ContactPermissions p WHERE p.ContactId=l.ContactId
                    AND p.Purpose='Consultation' AND p.State='Granted') THEN 'Granted'
                     ELSE 'Unknown' END AS Permission,
                i.LiveSessionId AS SessionId,
                CASE WHEN EXISTS(SELECT 1 FROM Activities a WHERE a.LeadId=l.Id AND a.Done=0 AND a.DueAt<{now}
                     AND coalesce((SELECT z.Action FROM AuditLogs z WHERE z.Entity='Activity' AND z.RecordId=CAST(a.Id AS TEXT)
                    AND z.Action IN ('RecordArchive','RecordRestore') ORDER BY z.Id DESC LIMIT 1),'') <> 'RecordArchive')
                     THEN 'OVERDUE'
                     WHEN EXISTS(SELECT 1 FROM Activities a WHERE a.LeadId=l.Id AND a.Done=0
                     AND coalesce((SELECT z.Action FROM AuditLogs z WHERE z.Entity='Activity' AND z.RecordId=CAST(a.Id AS TEXT)
                    AND z.Action IN ('RecordArchive','RecordRestore') ORDER BY z.Id DESC LIMIT 1),'') <> 'RecordArchive') THEN 'OPEN'
                     ELSE 'NONE' END AS Care
            FROM Leads l JOIN Contacts c ON c.Id=l.ContactId
            JOIN LeadIntelligenceScoreV1 s ON s.Id=
                (SELECT MAX(x.Id) FROM LeadIntelligenceScoreV1 x WHERE x.LeadId=l.Id)
            JOIN LiveInteractions i ON i.Id=s.EvidenceId
            WHERE ({allOwners} OR l.OwnerId={actor})
              AND coalesce((SELECT z.Action FROM AuditLogs z WHERE z.Entity='Lead' AND z.RecordId=CAST(l.Id AS TEXT)
                    AND z.Action IN ('RecordArchive','RecordRestore') ORDER BY z.Id DESC LIMIT 1),'') <> 'RecordArchive'
            """);
        if (!string.IsNullOrEmpty(grade)) rows = rows.Where(x => x.Grade == grade);
        if (!string.IsNullOrEmpty(eligibility)) rows = rows.Where(x => x.Eligibility == eligibility);
        if (!string.IsNullOrEmpty(service)) rows = rows.Where(x => x.Service == service);
        if (phone is "yes" or "no") rows = rows.Where(x => x.HasPhone == (phone == "yes"));
        if (!string.IsNullOrEmpty(permission)) rows = rows.Where(x => x.Permission == permission);
        if (!string.IsNullOrEmpty(owner)) rows = rows.Where(x => x.OwnerId == owner);
        if (session is > 0) rows = rows.Where(x => x.SessionId == session);
        if (care is "OVERDUE" or "OPEN" or "NONE") rows = rows.Where(x => x.Care == care);
        var ordered = sort == "recent" ? rows.OrderByDescending(x => x.CreatedAtUtc) :
            rows.OrderByDescending(x => x.Total);
        return ordered.ThenBy(x => x.LeadId);
    }

    private static HashSet<string> ConfigValues(IConfiguration cfg, string key, string[] defaults) =>
        (cfg.GetSection("LeadIntelligence:" + key).Get<string[]>() ?? defaults)
            .Select(LiveConversationMatching.Normalize).ToHashSet(StringComparer.OrdinalIgnoreCase);

    internal sealed record ScoreInput(long EvidenceId, int Intent, int Readiness, int? DaysUntilService,
        string? PreferredArea, bool TravelConfirmed, bool PhoneVerified, bool TravelUnavailable = false);
    internal sealed record Score(string Model, DateTime EvidenceAt, ScoreInput Input, string Service,
        string Eligibility, bool DoNotContact, bool PhonePermission, string Grade, int PurchaseIntent, int ServiceFit,
        int Readiness, int Contactability, int Recency, int Total, ScoringWeights? Weights, DateOnly? ServiceTargetDate = null, DateTime? LastInteractionAt = null, LeadScoreConfiguration.Thresholds? Thresholds = null);
    internal sealed record ScoringWeights(int Intent, int Fit, int Readiness, int Contact, int Recency);
    internal sealed record BatchScore(int[] LeadIds, bool Preview = true, string? ExpectedModel = null);
    internal sealed record ExportInput(string? Reason);
    internal sealed record ScoreFilter(string? Grade, string? Eligibility, string? Service, string? Phone,
        string? Permission, string? Owner, int? Session, string? Sort, string? Care);
    internal sealed record SavedScore(long Id, long EvidenceId, string Payload, int Total, string CreatedAtUtc);
    internal sealed record ReviewedTurn(long CommentId, string CustomerComment, int LiveSessionId, DateTime OccurredAt,
        long TranscriptId, string HostReply, long ReplayId);
    internal sealed record ReviewedTags(int SessionId, string CreatedAtUtc, string Payload);
    internal sealed record ScoredLead(int LeadId, string Name, string OwnerId, string Status, string Service,
        int Total, string Grade, string Eligibility, bool HasPhone, string CreatedAtUtc, string Permission, int SessionId,
        string Care);
}
