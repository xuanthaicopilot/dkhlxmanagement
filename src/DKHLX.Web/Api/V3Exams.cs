using System.Security.Claims;
using System.Text.Json;
using System.Text.RegularExpressions;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;
using static DKHLX.Web.Api.Management;

namespace DKHLX.Web.Api;

internal static partial class V3
{
    private sealed record ExamInput(int PartnerId, int? SiteId, string Service, string Title, DateTimeOffset StartsAt,
        int? Capacity, string SourceRef, string PolicyRef, string[] Components);
    private sealed record ExamAction(string State, Guid Version);
    private sealed record ExamEntry(int EnrollmentId, Guid OperationId, long FeeAgreed);
    private sealed record ComponentOutcome(string Code, string Outcome);
    private sealed record VerifyExam(Guid Version, string Outcome, string? EvidenceRef, ComponentOutcome[]? Components);
    private sealed record LicenseState(string State, string EvidenceRef, Guid Version);

    private static void MapExams(RouteGroupBuilder api)
    {
        var coordinators = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Coordinator));
        coordinators.MapGet("/exam-events", async (AppDb db, V3Features f, string? service, int? partnerId, string? state, bool? oldest, int? page, int? size) =>
        {
            if (!f.Available) return Results.NotFound();
            var query = from row in db.ExamRounds join policy in db.V3ExamPolicies on row.Id equals policy.RoundId
                        where (service == null || row.Service == service) && (partnerId == null || row.PartnerId == partnerId)
                            && (state == null || policy.State == state)
                        select new { row.Id, row.Title, row.Service, row.StartsAt, row.PartnerId, row.Version, policy.State, policy.SiteId, policy.Capacity };
            var sorted = oldest == true ? query.OrderBy(x => x.StartsAt).ThenBy(x => x.Id) : query.OrderByDescending(x => x.StartsAt).ThenByDescending(x => x.Id);
            var (p, s) = Paging(page, size);
            return Results.Ok(new { page = p, size = s, total = await query.CountAsync(),
                rows = await sorted.Skip((p - 1) * s).Take(s).ToListAsync() });
        });
        coordinators.MapPost("/exam-events", CreateExam);
        coordinators.MapPut("/exam-events/{id:int}/state", UpdateExam);
        coordinators.MapPost("/exam-events/{id:int}/attempts", RegisterV3Exam);
        coordinators.MapPut("/exam-attempts/{id:int}/result", RecordExam);
        coordinators.MapPost("/enrollments/{id:int}/license-status", RecordLicense);
        api.MapGet("/enrollments/{id:int}/exams", async (int id, AppDb db, V3Features f, ClaimsPrincipal user,
            string? outcome, bool? oldest, int? page, int? size) =>
        {
            if (!f.Available || !CanUse(user, Exams) || !await ScopeEnrollments(db, user).AnyAsync(x => x.Id == id))
                return Results.NotFound();
            var query = db.ExamAttempts.Where(x => x.EnrollmentId == id && (outcome == null || x.Result == outcome));
            var ordered = oldest == true ? query.OrderBy(x => x.AttemptNo) : query.OrderByDescending(x => x.AttemptNo);
            var (p, s) = Paging(page, size);
            var rows = await ordered.Skip((p - 1) * s).Take(s).Select(x => new { x.Id, x.RoundId, x.Round.Title, x.Round.StartsAt,
                x.AttemptNo, x.Version, verified = db.V3ExamResults.Any(r => r.AttemptId == x.Id && r.Outcome == x.Result && r.EvidenceRef != null),
                result = x.Result,
                priorAttemptId = db.V3ExamRegistrations.Where(r => r.AttemptId == x.Id).Select(r => r.PriorAttemptId).FirstOrDefault()
            }).ToListAsync();
            var license = await db.V3LicenseEvents.Where(x => x.EnrollmentId == id).OrderByDescending(x => x.Id).Select(x => x.State).FirstOrDefaultAsync();
            return Results.Ok(new { page = p, size = s, total = await query.CountAsync(), rows, license = license ?? "Unknown" });
        });
    }

    private static async Task<IResult> CreateExam(ExamInput i, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Exams)) return Results.NotFound();
        Need(i.StartsAt.Year >= 2000 && i.Capacity is null or > 0 and <= 10000, "Thời điểm hoặc chỉ tiêu thi không hợp lệ.");
        Need(i.Components is { Length: <= 30 } && i.Components.All(x => x != null && Regex.IsMatch(x, "^[a-z][a-z0-9_-]{1,39}$"))
            && i.Components.Distinct().Count() == i.Components.Length, "Danh mục phần thi không hợp lệ.");
        await using var tx = await db.Database.BeginTransactionAsync();
        if (!await db.V3PartnerRoles.AnyAsync(x => x.PartnerId == i.PartnerId && x.Role == "Exam") ||
            !await db.Partners.AnyAsync(x => x.Id == i.PartnerId && x.Active)) return Results.NotFound();
        await RequireSite(db, i.SiteId, i.PartnerId);
        var row = new ExamRound { PartnerId = i.PartnerId, StartsAt = i.StartsAt.UtcDateTime,
            Title = Required(i.Title, 150), Service = Choice(i.Service, ServiceCodes) };
        var source = EvidenceReference(i.SourceRef);
        var policy = EvidenceReference(i.PolicyRef);
        db.ExamRounds.Add(row);
        await db.SaveChangesAsync();
        db.V3ExamPolicies.Add(new V3ExamPolicy { RoundId = row.Id, SiteId = i.SiteId, Capacity = i.Capacity,
            SourceRef = source, PolicyRef = policy, Components = JsonSerializer.Serialize(i.Components) });
        Log(db, ctx, "Create", "ExamRound", row.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { row.Id, row.Version });
    }

    private static async Task<IResult> UpdateExam(int id, ExamAction i, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Exams)) return Results.NotFound();
        await using var tx = await db.Database.BeginTransactionAsync();
        var row = await db.ExamRounds.FindAsync(id);
        var policy = await db.V3ExamPolicies.FindAsync(id);
        if (row == null || policy == null) return Results.NotFound();
        Version(row.Version, i.Version);
        var state = Choice(i.State, ["Confirmed", "Cancelled", "Closed"]);
        Need(state == "Confirmed" && policy.State == "Planned" || state == "Cancelled" && (policy.State is "Planned" or "Confirmed")
            || state == "Closed" && policy.State == "Confirmed", "Không thể chuyển trạng thái đợt thi.");
        if (state == "Cancelled")
        {
            var attempts = await db.ExamAttempts.Where(x => x.RoundId == id).ToListAsync();
            Need(attempts.All(x => x.Result is "Registered" or "Withdrawn"), "Đợt thi đã có kết quả.");
            foreach (var attempt in attempts.Where(x => x.Result == "Registered"))
            {
                attempt.Result = "Withdrawn";
                attempt.Version = Guid.NewGuid();
                db.V3ExamResults.Add(new() { AttemptId = attempt.Id, Outcome = "Withdrawn", Components = "[]", ActorId = UserId(ctx.User) });
            }
        }
        if (state == "Closed") Need(!await db.ExamAttempts.AnyAsync(x => x.RoundId == id && x.Result == "Registered"),
            "Còn lượt đang chờ kết quả.");
        policy.State = state;
        row.Version = Guid.NewGuid();
        Log(db, ctx, state, "ExamRound", row.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { row.Version });
    }

    private static async Task<IResult> RegisterV3Exam(int id, ExamEntry i, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Exams)) return Results.NotFound();
        Need(i.OperationId != Guid.Empty, "Cần mã thao tác.");
        await using var tx = await db.Database.BeginTransactionAsync();
        var e = await ScopeEnrollments(db, ctx.User).SingleOrDefaultAsync(x => x.Id == i.EnrollmentId && (x.Status == "Pending" || x.Status == "Active"));
        var round = await db.ExamRounds.FindAsync(id);
        var policy = await db.V3ExamPolicies.FindAsync(id);
        if (e == null || round == null || policy == null) return Results.NotFound();
        var old = await db.V3ExamRegistrations.SingleOrDefaultAsync(x => x.OperationId == i.OperationId);
        if (old != null)
        {
            var existing = await db.ExamAttempts.FindAsync(old.AttemptId);
            return existing!.RoundId == id && existing.EnrollmentId == e.Id && existing.FeeAgreed == i.FeeAgreed
                && old.ActorId == UserId(ctx.User) ? Results.Ok(new { existing.Id, existing.AttemptNo }) : Results.Conflict();
        }
        Need(policy.State == "Confirmed" && round.StartsAt >= DateTime.UtcNow
            && e.Service == round.Service, "Đợt thi chưa thể ghi nhận đăng ký.");
        Need(e.LeaveUntil == null || e.LeaveUntil < DateOnly.FromDateTime(round.StartsAt.AddHours(7)), "Hồ sơ đang bảo lưu.");
        Need(policy.Capacity == null || await db.ExamAttempts.CountAsync(a => a.RoundId == id && a.Result != "Withdrawn") < policy.Capacity,
            "Đợt thi đã đủ chỉ tiêu.");
        await RequireDocuments(db, e.Id);
        var attempts = db.ExamAttempts.Where(a => a.EnrollmentId == e.Id);
        Need(!await attempts.AnyAsync(a => a.RoundId == id || a.Result == "Registered" || a.Result == "Passed"),
            "Hồ sơ đã đăng ký, có lượt chưa xử lý hoặc đã đạt.");
        var prior = await attempts.OrderByDescending(a => a.AttemptNo).FirstOrDefaultAsync();
        Need(i.FeeAgreed == 0 || prior != null, "Phí thi lại chỉ áp dụng từ lượt thứ hai.");
        var item = new ExamAttempt { RoundId = id, EnrollmentId = e.Id, AttemptNo = (prior?.AttemptNo ?? 0) + 1,
            FeeAgreed = Money(i.FeeAgreed) };
        db.ExamAttempts.Add(item);
        await db.SaveChangesAsync();
        db.V3ExamRegistrations.Add(new V3ExamRegistration { AttemptId = item.Id, PriorAttemptId = prior?.Id,
            OperationId = i.OperationId, ActorId = UserId(ctx.User) });
        Log(db, ctx, "Register", "ExamAttempt", item.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { item.Id, item.AttemptNo });
    }

    private static async Task<IResult> RecordExam(int id, VerifyExam i, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Exams)) return Results.NotFound();
        await using var tx = await db.Database.BeginTransactionAsync();
        var scope = ScopeEnrollments(db, ctx.User);
        var entry = await db.ExamAttempts.Include(x => x.Round).SingleOrDefaultAsync(x => x.Id == id
            && scope.Any(e => e.Id == x.EnrollmentId && (e.Status == "Pending" || e.Status == "Active"))
            && db.V3ExamRegistrations.Any(r => r.AttemptId == id));
        if (entry == null) return Results.NotFound();
        Version(entry.Version, i.Version);
        var policy = await db.V3ExamPolicies.FindAsync(entry.RoundId);
        Need(policy?.State == "Confirmed" && !await db.ExamAttempts.AnyAsync(x => x.EnrollmentId == entry.EnrollmentId && x.AttemptNo > entry.AttemptNo),
            "Đợt hoặc lượt thi đã đóng.");
        var outcome = Choice(i.Outcome, ["Passed", "Failed", "Absent", "Withdrawn"]);
        Need(outcome == "Withdrawn" || entry.Round.StartsAt <= DateTime.UtcNow, "Đợt thi chưa bắt đầu.");
        var reference = outcome == "Withdrawn" ? null : EvidenceReference(i.EvidenceRef);
        if (outcome == "Passed") await RequireDocuments(db, entry.EnrollmentId);
        if (outcome != "Passed")
            Need(!await db.V3LicenseEvents.AnyAsync(x => x.EnrollmentId == entry.EnrollmentId && (x.State == "Issued" || x.State == "Received")),
                "Cần xử lý thông tin cấp bằng trước khi sửa kết quả.");
        var accepted = JsonSerializer.Deserialize<string[]>(policy!.Components)!;
        var results = (i.Components ?? []).Select(x =>
        {
            Need(x != null && accepted.Contains(x.Code), "Phần thi không thuộc chính sách của đợt.");
            return new ComponentOutcome(x!.Code, Choice(x.Outcome, ["Passed", "Failed", "Unknown"]));
        }).ToArray();
        Need(results.Length <= accepted.Length && results.Select(x => x.Code).Distinct().Count() == results.Length
            && (outcome is "Passed" or "Failed" || results.Length == 0), "Kết quả phần thi không hợp lệ.");
        var previous = await db.V3ExamResults.Where(x => x.AttemptId == id).OrderByDescending(x => x.Id).FirstOrDefaultAsync();
        db.V3ExamResults.Add(new V3ExamResult { AttemptId = id, SupersedesId = previous?.Id, Outcome = outcome,
            EvidenceRef = reference, Components = JsonSerializer.Serialize(results), ActorId = UserId(ctx.User) });
        entry.Result = outcome;
        entry.ResultAt = DateTime.UtcNow;
        entry.Version = Guid.NewGuid();
        Log(db, ctx, "RecordResult", "ExamAttempt", id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { entry.Version, entry.Result });
    }

    private static async Task<IResult> RecordLicense(int id, LicenseState i, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Exams)) return Results.NotFound();
        await using var tx = await db.Database.BeginTransactionAsync();
        var e = await ScopeEnrollments(db, ctx.User).SingleOrDefaultAsync(x => x.Id == id && x.Status != "Cancelled");
        if (e == null) return Results.NotFound();
        Version(e.Version, i.Version);
        var state = Choice(i.State, ["Pending", "Issued", "Received"]);
        var last = await db.V3LicenseEvents.Where(x => x.EnrollmentId == id).OrderByDescending(x => x.Id).FirstOrDefaultAsync();
        Need(state == "Pending" && last == null || state == "Issued" && (last == null || last.State == "Pending")
            || state == "Received" && last?.State == "Issued", "Trạng thái GPLX không hợp lệ.");
        db.V3LicenseEvents.Add(new V3LicenseEvent { EnrollmentId = id, State = state, EvidenceRef = EvidenceReference(i.EvidenceRef),
            ActorId = UserId(ctx.User) });
        e.Version = Guid.NewGuid();
        Log(db, ctx, state, "License", id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { e.Version });
    }
}
