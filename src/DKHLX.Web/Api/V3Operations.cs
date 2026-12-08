using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;
using static DKHLX.Web.Api.Management;

namespace DKHLX.Web.Api;

internal static partial class V3
{
    private sealed record SiteInput(string Code, string Name, string Address, bool Active, Guid? Version);
    private sealed record AgreementInput(string ServiceCode, int? SiteId, DateOnly StartsOn, DateOnly? EndsBefore, string TermsRef);
    private sealed record IntakeInput(string Code, string State, int? SiteId, DateTimeOffset? OpensAt, DateTimeOffset? ClosesAt, Guid? Version);
    private sealed record AssignmentInput(Guid Version, int CourseId, int? WaitId, Guid? WaitVersion, string ReasonCode);
    private sealed record ProgressInput(int? StepId, int? SupersedesId, string Category, string Verification, int? Minutes,
        string? EvidenceRef, DateTimeOffset OccurredAt, Guid OperationId);

    private static void MapV3Operations(RouteGroupBuilder api)
    {
        var admin = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Admin));
        var operators = api.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Coordinator));
        api.MapGet("/partners/{id:int}", async (int id, AppDb db, V3Features f, ClaimsPrincipal u) =>
        {
            if (!f.Available || !Staff(u)) return Results.NotFound();
            var partner = await db.Partners.Where(p => p.Id == id).Select(p => new { p.Id, p.Name, p.Active }).SingleOrDefaultAsync();
            if (partner == null) return Results.NotFound();
            return Results.Ok(new { partner,
                roles = await db.V3PartnerRoles.Where(r => r.PartnerId == id).OrderBy(r => r.Role).Select(r => r.Role).ToListAsync(),
                sites = await db.V3PartnerSites.Where(x => x.PartnerId == id).OrderBy(x => x.Name).Take(100).ToListAsync() });
        });
        admin.MapPut("/partners/{id:int}/roles/{role}", async (int id, string role, AppDb db, V3Features f, HttpContext ctx) =>
        {
            if (!f.Enabled(Operations)) return Results.NotFound();
            Choice(role, ["Office", "Training", "Exam", "Practice", "Other"]);
            await using var tx = await db.Database.BeginTransactionAsync();
            if (!await db.Partners.AnyAsync(p => p.Id == id && p.Active)) return Results.NotFound();
            if (!await db.V3PartnerRoles.AnyAsync(x => x.PartnerId == id && x.Role == role))
            {
                db.V3PartnerRoles.Add(new() { PartnerId = id, Role = role });
                Log(db, ctx, "AddRole", "Partner", id);
                await db.SaveChangesAsync();
            }
            await tx.CommitAsync();
            return Results.Ok();
        });
        admin.MapPost("/partners/{id:int}/sites", (int id, SiteInput input, AppDb db, V3Features f, HttpContext ctx) =>
            SaveSite(id, null, input, db, f, ctx));
        admin.MapPut("/partners/{id:int}/sites/{siteId:int}", (int id, int siteId, SiteInput input, AppDb db, V3Features f, HttpContext ctx) =>
            SaveSite(id, siteId, input, db, f, ctx));
        admin.MapGet("/partners/{id:int}/agreements", async (int id, V3Features f, AppDb db, int? page, int? size, string? service, bool? oldest) =>
        {
            if (!f.Available || !await db.Partners.AnyAsync(p => p.Id == id)) return Results.NotFound();
            var query = db.V3Agreements.Where(a => a.PartnerId == id && (service == null || a.ServiceCode == service));
            var sorted = oldest == true ? query.OrderBy(a => a.StartsOn).ThenBy(a => a.Id) : query.OrderByDescending(a => a.StartsOn).ThenByDescending(a => a.Id);
            var (p, s) = Paging(page, size);
            return Results.Ok(new { page = p, size = s, total = await query.CountAsync(),
                rows = await sorted.Skip((p - 1) * s).Take(s).ToListAsync() });
        });
        admin.MapPost("/partners/{id:int}/agreements", PublishAgreement);
        operators.MapPut("/courses/{id:int}/intake", SaveIntake);
        operators.MapPost("/courses/{id:int}/waitlist/{enrollmentId:int}", JoinWaitlist);
        operators.MapGet("/courses/{id:int}/waitlist", async (int id, V3Features f, AppDb db, ClaimsPrincipal u, string? state, bool? newest, int? page, int? size) =>
        {
            if (!f.Available) return Results.NotFound();
            var scope = ScopeEnrollments(db, u);
            var query = db.V3CourseWaitlist.Where(x => x.CourseId == id && (state == null || x.State == state)
                && scope.Any(e => e.Id == x.EnrollmentId));
            var sorted = newest == true ? query.OrderByDescending(x => x.Id) : query.OrderBy(x => x.Id);
            var (p, s) = Paging(page, size);
            return Results.Ok(new { page = p, size = s, total = await query.CountAsync(), rows = await sorted.Skip((p - 1) * s)
                .Take(s).Select(x => new { x.Id, x.EnrollmentId, x.State, x.At, x.Version }).ToListAsync() });
        });
        operators.MapPut("/enrollments/{id:int}/course", AssignCourse);
        operators.MapGet("/enrollments/{id:int}/handovers", async (int id, V3Features f, AppDb db, ClaimsPrincipal user, int? page) =>
        {
            if (!f.Available || !await ScopeEnrollments(db, user).AnyAsync(e => e.Id == id)) return Results.NotFound();
            var (p, s) = Paging(page, 30);
            var q = db.V3Handovers.Where(x => x.EnrollmentId == id);
            return Results.Ok(new { page = p, size = s, total = await q.CountAsync(),
                rows = await q.OrderByDescending(x => x.Id).Skip((p - 1) * s).Take(s).ToListAsync() });
        });
        api.MapGet("/enrollments/{id:int}/progress", GetProgress);
        api.MapPost("/enrollments/{id:int}/progress", RecordProgress);
    }

    private static async Task<IResult> SaveSite(int id, int? siteId, SiteInput input, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Operations)) return Results.NotFound();
        var site = siteId == null ? new V3PartnerSite { PartnerId = id } :
            await db.V3PartnerSites.SingleOrDefaultAsync(s => s.Id == siteId && s.PartnerId == id);
        if (site == null || !await db.Partners.AnyAsync(p => p.Id == id && p.Active)) return Results.NotFound();
        if (siteId != null && site.Version != input.Version) return Results.Conflict();
        site.Code = Required(input.Code, 40);
        site.Name = Required(input.Name, 160);
        site.Address = Text(input.Address, 200);
        site.Active = input.Active;
        site.Version = Guid.NewGuid();
        if (siteId == null) db.V3PartnerSites.Add(site);
        Log(db, ctx, "SaveSite", "Partner", id);
        await db.SaveChangesAsync();
        return Results.Ok(new { site.Id, site.Version });
    }

    private static async Task<IResult> PublishAgreement(int id, AgreementInput input, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Operations)) return Results.NotFound();
        var service = Required(input.ServiceCode, 40);
        Need(input.StartsOn >= VietnamToday && (input.EndsBefore == null || input.EndsBefore > input.StartsOn), "Hiệu lực thỏa thuận không hợp lệ.");
        await using var tx = await db.Database.BeginTransactionAsync();
        if (!await db.Partners.AnyAsync(p => p.Id == id && p.Active) ||
            !await db.V3Services.AnyAsync(s => s.Code == service && s.Active)) return Results.NotFound();
        await RequireSite(db, input.SiteId, id);
        var same = db.V3Agreements.Where(a => a.PartnerId == id && a.ServiceCode == service);
        Need(!await same.AnyAsync(a => a.SiteId == input.SiteId && (a.EndsBefore == null || input.StartsOn < a.EndsBefore)
            && (input.EndsBefore == null || a.StartsOn < input.EndsBefore)), "Thời hạn thỏa thuận bị trùng.");
        var rev = await same.MaxAsync(a => (int?)a.Revision) ?? 0;
        var agreement = new V3Agreement { PartnerId = id, SiteId = input.SiteId, ServiceCode = service, Revision = rev + 1,
            StartsOn = input.StartsOn, EndsBefore = input.EndsBefore, TermsRef = EvidenceReference(input.TermsRef), ActorId = UserId(ctx.User) };
        db.V3Agreements.Add(agreement);
        Log(db, ctx, "PublishAgreement", "Partner", id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { agreement.Id, agreement.Revision });
    }

    private static async Task RequireSite(AppDb db, int? siteId, int partnerId) =>
        Need(siteId == null || await db.V3PartnerSites.AnyAsync(s => s.Id == siteId && s.PartnerId == partnerId && s.Active),
            "Địa điểm không thuộc đối tác đang hoạt động.");

    private static async Task<IResult> SaveIntake(int id, IntakeInput input, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Operations)) return Results.NotFound();
        var opens = input.OpensAt?.UtcDateTime;
        var closes = input.ClosesAt?.UtcDateTime;
        Need(opens == null || closes == null || opens < closes, "Ngày mở và đóng nhận hồ sơ không hợp lệ.");
        var course = await db.Courses.FindAsync(id);
        if (course == null) return Results.NotFound();
        var row = await db.V3CoursePolicies.FindAsync(id);
        if (row?.Version != input.Version) return Results.Conflict();
        await RequireSite(db, input.SiteId, course.PartnerId);
        if (row == null)
        {
            row = new V3CoursePolicy { CourseId = id };
            db.V3CoursePolicies.Add(row);
        }
        row.State = Choice(input.State, ["Draft", "Open", "Closed", "Cancelled"]);
        row.Code = Required(input.Code, 40);
        row.SiteId = input.SiteId;
        row.OpensAt = opens;
        row.ClosesAt = closes;
        row.Version = Guid.NewGuid();
        Log(db, ctx, "ConfigureIntake", "Course", id);
        await db.SaveChangesAsync();
        return Results.Ok(new { row.Version });
    }

    internal static async Task RequireIntake(AppDb db, int courseId)
    {
        if (!await SchemaAvailable(db)) return;
        var rule = await db.V3CoursePolicies.FindAsync(courseId);
        var now = DateTime.UtcNow;
        Need(rule == null || rule.State == "Open" && (rule.OpensAt == null || rule.OpensAt <= now)
            && (rule.ClosesAt == null || rule.ClosesAt > now), "Lớp đang đóng nhận hồ sơ.");
    }

    private static async Task<IResult> JoinWaitlist(int id, int enrollmentId, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Operations)) return Results.NotFound();
        await using var tx = await db.Database.BeginTransactionAsync();
        var row = await ScopeEnrollments(db, ctx.User).SingleOrDefaultAsync(e => e.Id == enrollmentId
            && (e.Status == "Pending" || e.Status == "Active"));
        if (row == null) return Results.NotFound();
        if (!await db.Courses.AnyAsync(c => c.Id == id && c.Active && c.PartnerId == row.PartnerId && c.Service == row.Service && c.Partner.Active))
            return Results.NotFound();
        Need(row.CourseId != id, "Hồ sơ đã thuộc lớp này.");
        await RequireIntake(db, id);
        var entry = await db.V3CourseWaitlist.SingleOrDefaultAsync(a => a.CourseId == id && a.EnrollmentId == enrollmentId);
        if (entry != null) return Results.Ok(new { entry.Id, entry.State, entry.Version });
        entry = new V3CourseWait { CourseId = id, EnrollmentId = enrollmentId, ActorId = UserId(ctx.User) };
        db.V3CourseWaitlist.Add(entry);
        Log(db, ctx, "JoinWaitlist", "Enrollment", enrollmentId);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { entry.Id, entry.State, entry.Version });
    }

    private static async Task<IResult> AssignCourse(int id, AssignmentInput input, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Operations)) return Results.NotFound();
        await using var tx = await db.Database.BeginTransactionAsync();
        var row = await ScopeEnrollments(db, ctx.User).SingleOrDefaultAsync(e => e.Id == id && (e.Status == "Pending" || e.Status == "Active"));
        if (row == null) return Results.NotFound();
        Version(row.Version, input.Version);
        var wait = input.WaitId == null ? null : await db.V3CourseWaitlist.SingleOrDefaultAsync(x => x.Id == input.WaitId
            && x.CourseId == input.CourseId && x.EnrollmentId == id && x.State == "Waiting");
        if (input.WaitId != null && wait == null) return Results.NotFound();
        if (wait != null && wait.Version != input.WaitVersion) return Results.Conflict();
        Need(row.CourseId != input.CourseId, "Hồ sơ đã thuộc lớp này.");
        Need(row.LeaveUntil == null || row.LeaveUntil < VietnamToday, "Hồ sơ đang bảo lưu.");
        await RequireDocuments(db, id);
        await ValidateCourse(db, row.PartnerId, input.CourseId, row.Service, id, capacityConflict: true);
        var move = new V3CourseMove { EnrollmentId = id, PreviousCourseId = row.CourseId, CourseId = input.CourseId,
            ReasonCode = Choice(input.ReasonCode, ["Assignment", "Schedule", "LearnerRequest", "Waitlist", "Other"]), ActorId = UserId(ctx.User) };
        db.V3CourseMoves.Add(move);
        row.CourseId = input.CourseId;
        row.RequestedCourseId = null;
        row.Version = Guid.NewGuid();
        var startsAt = await db.Courses.Where(c => c.Id == input.CourseId).Select(c => c.StartAt).SingleAsync();
        await ApplyWorkflowAnchor(db, row, "CourseStart", startsAt);
        if (wait != null) { wait.State = "Promoted"; wait.Version = Guid.NewGuid(); }
        Log(db, ctx, "AssignCourse", "Enrollment", id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { row.Version, row.CourseId });
    }

    internal static void RecordHandover(AppDb db, V3Features f, Enrollment row, int? partnerId, string state, ClaimsPrincipal u)
    {
        if (!f.Enabled(Operations) || row.PartnerId == partnerId && row.HandoverStatus == state) return;
        db.V3Handovers.Add(new V3Handover { EnrollmentId = row.Id, PreviousPartnerId = row.PartnerId,
            PartnerId = partnerId, State = state == "NotSent"
                ? row.HandoverStatus is "Sent" or "Accepted" ? "Revoked" : "AssignmentChanged"
                : state, ActorId = UserId(u) });
    }

    private static async Task<IResult> GetProgress(int id, V3Features f, AppDb db, ClaimsPrincipal user,
        int? page, int? size, string? category, bool? oldest)
    {
        if (!f.Available || !CanUse(user, Operations) || !await ScopeEnrollments(db, user).AnyAsync(e => e.Id == id))
            return Results.NotFound();
        var parts = db.V3Progress.Where(x => x.EnrollmentId == id && (category == null || x.Category == category));
        var sorted = oldest == true ? parts.OrderBy(x => x.Id) : parts.OrderByDescending(x => x.Id);
        var (p, s) = Paging(page, size);
        var rows = await sorted.Skip((p - 1) * s).Take(s).Select(x => new { x.Id, x.Category, x.StepId, x.Source, x.Minutes, x.OccurredAt,
            x.RecordedAt, x.SupersedesId,
            verification = db.V3Progress.Any(y => y.SupersedesId == x.Id) ? "Superseded" : x.Verification }).ToListAsync();
        var steps = db.StudentSteps.Where(x => x.EnrollmentId == id);
        return Results.Ok(new { page = p, size = s, total = await parts.CountAsync(), rows,
            operationalTotal = await steps.CountAsync(), operationalComplete = await steps.CountAsync(x => x.Status == "Done" || x.Status == "Skipped"),
            legalEligibility = "Unknown" });
    }

    private static async Task<IResult> RecordProgress(int id, ProgressInput input, V3Features f, AppDb db, HttpContext ctx)
    {
        if (!f.Enabled(Operations)) return Results.NotFound();
        var canVerify = CanEditDocuments(ctx.User);
        var partner = ctx.User.IsInRole(Roles.Partner);
        if (!canVerify && !partner) return Results.Forbid();
        await using var tx = await db.Database.BeginTransactionAsync();
        if (!await ScopeEnrollments(db, ctx.User).AnyAsync(e => e.Id == id && (e.Status == "Pending" || e.Status == "Active")))
            return Results.NotFound();
        Need(input.OperationId != Guid.Empty, "Cần mã thao tác.");
        Need(input.OccurredAt.Year >= 2000 && input.OccurredAt <= DateTimeOffset.UtcNow.AddMinutes(5), "Thời điểm ghi nhận không hợp lệ.");
        Need(input.Minutes is null or >= 0 and <= 60000, "Thời lượng không hợp lệ.");
        var category = Choice(input.Category, ["Theory", "Cabin", "PracticeYard", "PracticeRoad", "InternalExam", "Other"]);
        var verification = Choice(input.Verification, canVerify ? ["Unverified", "Verified", "Rejected"] : ["Unverified"]);
        var evidence = verification == "Unverified" ? null : EvidenceReference(input.EvidenceRef);
        if (input.StepId != null && !await db.StudentSteps.AnyAsync(x => x.Id == input.StepId && x.EnrollmentId == id))
            return Results.NotFound();
        var source = partner ? "Partner" : "Manual";
        var actor = UserId(ctx.User);
        var occurredAt = input.OccurredAt.UtcDateTime;
        var old = await db.V3Progress.SingleOrDefaultAsync(x => x.OperationId == input.OperationId);
        if (old != null)
            return old.ActorId == actor && old.EnrollmentId == id && old.StepId == input.StepId && old.SupersedesId == input.SupersedesId
                && old.Category == category && old.Verification == verification && old.Minutes == input.Minutes
                && old.OccurredAt == occurredAt && old.EvidenceRef == evidence ? Results.Ok(new { old.Id }) : Results.Conflict();
        if (input.SupersedesId != null && !await db.V3Progress.AnyAsync(x => x.Id == input.SupersedesId
            && x.EnrollmentId == id && x.StepId == input.StepId && x.Category == category && (canVerify || x.ActorId == actor && x.Verification == "Unverified")))
            return Results.NotFound();
        var row = new V3Progress { EnrollmentId = id, StepId = input.StepId, SupersedesId = input.SupersedesId,
            Category = category, Verification = verification, EvidenceRef = evidence, Minutes = input.Minutes, OccurredAt = occurredAt,
            OperationId = input.OperationId, Source = source, ActorId = actor };
        db.V3Progress.Add(row);
        Log(db, ctx, "RecordProgress", "Enrollment", id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { row.Id });
    }
}
