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
    private sealed record WorkflowStep(string Code, string Title, bool Required, string Role, string Anchor,
        int? DueDays, string? Prerequisite, bool EvidenceRequired);
    private sealed record WorkflowInput(int PreviousId, string Name, string PolicyRef, WorkflowStep[] Steps);
    private sealed record WorkflowPublish(Guid Version, DateTimeOffset EffectiveAt);
    private sealed record StepTransition(Guid Version, string Status, string? EvidenceRef, string? ReasonCode);

    private static void MapWorkflows(RouteGroupBuilder api)
    {
        var admin = api.MapGroup("/workflows").RequireAuthorization(p => p.RequireRole(Roles.Admin));
        admin.MapGet("", async (AppDb db, V3Features f, string? state, string? service, int? page, int? size, bool? oldest) =>
        {
            if (!f.Available) return Results.NotFound();
            var q = from config in db.V3Journeys join template in db.Templates on config.TemplateId equals template.Id
                    where (state == null || config.State == state) && (service == null || template.Service == service)
                    select new { template.Id, template.Name, template.Service, revision = template.Version, config.State, config.Version, config.EffectiveAt };
            var order = oldest == true ? q.OrderBy(x => x.Id) : q.OrderByDescending(x => x.Id);
            var (p, s) = Paging(page, size);
            return Results.Ok(new { page = p, size = s, total = await q.CountAsync(),
                rows = await order.Skip((p - 1) * s).Take(s).ToListAsync() });
        });
        admin.MapPost("", DraftWorkflow);
        admin.MapPut("/{id:int}/publish", PublishWorkflow);
        api.MapPut("/enrollments/{id:int}/steps/{stepId:int}", TransitionStep);
    }

    private static async Task<IResult> DraftWorkflow(WorkflowInput i, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Operations)) return Results.NotFound();
        Need(i.Steps is { Length: > 0 and <= 50 }, "Lộ trình cần từ 1 đến 50 bước.");
        var policy = EvidenceReference(i.PolicyRef);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var steps = i.Steps!.Select(step =>
        {
            Need(step != null, "Bước không hợp lệ.");
            var code = Required(step!.Code, 40);
            Need(Regex.IsMatch(code, "^[a-z][a-z0-9_-]{1,39}$") && !seen.Contains(code)
                && (step.Prerequisite == null || seen.Contains(step.Prerequisite)), "Mã bước hoặc điều kiện trước không hợp lệ.");
            seen.Add(code);
            Need(step.DueDays is null or >= 0 and <= 3650, "Hạn dự kiến không hợp lệ.");
            return step with { Code = code, Title = Required(step.Title, 160),
                Anchor = Choice(step.Anchor, ["Enrollment", "Handover", "CourseStart", "PreviousStep"]),
                Role = Choice(step.Role, [Roles.Admin, Roles.Coordinator, Roles.Advisor, Roles.Partner]) };
        }).ToArray();
        await using var tx = await db.Database.BeginTransactionAsync();
        var previous = await db.Templates.SingleOrDefaultAsync(t => t.Id == i.PreviousId && t.Active);
        if (previous == null) return Results.NotFound();
        if (await db.Templates.AnyAsync(t => t.PreviousId == previous.Id)) return Results.Conflict();
        var template = new JourneyTemplate { Name = Required(i.Name, 160), Service = previous.Service,
            PreviousId = previous.Id, Active = false, Version = previous.Version + 1,
            Steps = steps.Select((s, n) => new TemplateStep { Title = s.Title, Position = n + 1, DueDays = s.DueDays }).ToList() };
        db.Templates.Add(template);
        await db.SaveChangesAsync();
        var draft = new V3Journey { TemplateId = template.Id, PolicyRef = policy, Definition = JsonSerializer.Serialize(steps) };
        db.V3Journeys.Add(draft);
        Log(db, ctx, "CreateDraft", "Journey", template.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { template.Id, draft.Version });
    }

    private static async Task<IResult> PublishWorkflow(int id, WorkflowPublish i, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Operations)) return Results.NotFound();
        var effective = i.EffectiveAt.UtcDateTime;
        Need(effective >= DateTime.UtcNow.AddMinutes(-5), "Hiệu lực không hợp lệ.");
        await using var tx = await db.Database.BeginTransactionAsync();
        var config = await db.V3Journeys.FindAsync(id);
        if (config == null) return Results.NotFound();
        Version(config.Version, i.Version);
        Need(config.State == "Draft", "Chỉ công bố bản nháp.");
        var template = await db.Templates.FindAsync(id);
        var prior = await db.V3Journeys.FindAsync(template!.PreviousId!.Value);
        Need(prior?.EffectiveAt == null || prior.EffectiveAt < effective, "Hiệu lực phải sau phiên bản trước.");
        config.State = "Published";
        config.EffectiveAt = effective;
        config.PublishedBy = UserId(ctx.User);
        config.Version = Guid.NewGuid();
        template.Active = true;
        Log(db, ctx, "Publish", "Journey", id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { config.Version });
    }

    internal static async Task<JourneyTemplate> EffectiveTemplate(AppDb db, JourneyTemplate selected, V3Features f)
    {
        if (!f.Available) return selected;
        var template = selected;
        var now = DateTime.UtcNow;
        while (f.Enabled(Operations))
        {
            var next = await db.Templates.Include(t => t.Steps).SingleOrDefaultAsync(t => t.PreviousId == template.Id
                && t.Active && db.V3Journeys.Any(x => x.TemplateId == t.Id && x.State == "Published" && x.EffectiveAt <= now));
            if (next == null) break;
            template = next;
        }
        var rule = await db.V3Journeys.FindAsync(template.Id);
        Need(rule == null || f.Enabled(Operations) && rule.State == "Published" && rule.EffectiveAt <= now,
            "Mẫu lộ trình chưa có hiệu lực.");
        return template;
    }

    internal static async Task<bool> ManagedWorkflow(AppDb db, int templateId) =>
        await SchemaAvailable(db) && await db.V3Journeys.AnyAsync(x => x.TemplateId == templateId);

    internal static async Task SetStepDueDates(AppDb db, Enrollment row, V3Features f)
    {
        if (!f.Enabled(Operations)) return;
        var workflow = await db.V3Journeys.FindAsync(row.JourneyTemplateId);
        if (workflow == null) return;
        var definition = JsonSerializer.Deserialize<WorkflowStep[]>(workflow.Definition)!;
        var courseStart = row.RequestedCourseId == null ? null : await db.Courses.Where(x => x.Id == row.RequestedCourseId)
            .Select(x => (DateTime?)x.StartAt).SingleOrDefaultAsync();
        foreach (var step in row.Steps)
        {
            var rule = definition[step.Position - 1];
            var anchor = rule.Anchor switch
            {
                "Enrollment" => row.CreatedAt, "Handover" => row.HandoverAt, "CourseStart" => courseStart, _ => null
            };
            step.DueAt = rule.DueDays is int days ? anchor?.AddDays(days) : null;
        }
    }

    internal static async Task ApplyWorkflowAnchor(AppDb db, Enrollment enrollment, string anchor, DateTime at)
    {
        if (!await SchemaAvailable(db)) return;
        var workflow = await db.V3Journeys.FindAsync(enrollment.JourneyTemplateId);
        if (workflow == null) return;
        var definition = JsonSerializer.Deserialize<WorkflowStep[]>(workflow.Definition)!;
        var steps = await db.StudentSteps.Where(x => x.EnrollmentId == enrollment.Id && (x.Status == "Pending" || x.Status == "Blocked")).ToListAsync();
        foreach (var step in steps)
        {
            var rule = definition[step.Position - 1];
            if (rule.Anchor != anchor || rule.DueDays is not int offset) continue;
            step.DueAt = at.AddDays(offset);
            step.Version = Guid.NewGuid();
        }
    }

    private static async Task<IResult> TransitionStep(int id, int stepId, StepTransition i, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Operations)) return Results.NotFound();
        await using var tx = await db.Database.BeginTransactionAsync();
        var row = await ScopeEnrollments(db, ctx.User).SingleOrDefaultAsync(e => e.Id == id && (e.Status == "Pending" || e.Status == "Active"));
        if (row == null) return Results.NotFound();
        var step = await db.StudentSteps.SingleOrDefaultAsync(s => s.Id == stepId && s.EnrollmentId == id);
        var workflow = await db.V3Journeys.FindAsync(row.JourneyTemplateId);
        if (step == null || workflow == null) return Results.NotFound();
        var definition = JsonSerializer.Deserialize<WorkflowStep[]>(workflow.Definition)!;
        var rule = definition[step.Position - 1];
        if (!ctx.User.IsInRole(Roles.Admin) && !ctx.User.IsInRole(rule.Role)) return Results.Forbid();
        Version(step.Version, i.Version);
        var next = Choice(i.Status, StepStates);
        if (next!=step.Status && next is ("InProgress" or "Done") && JourneyFulfillment(rule.Title))
            await ServicePaymentPolicy.RequireFullPaymentForProcessing(db,row,features:f);
        var complete = step.Status is "Done" or "Skipped";
        var finishing = next is "Done" or "Skipped";
        Need(next != step.Status && (!complete || !finishing && CanEditDocuments(ctx.User)), "Không thể chuyển trạng thái này.");
        Need(next != "Skipped" || !rule.Required, "Không thể bỏ qua bước bắt buộc.");
        var reason = next is "Blocked" or "Skipped" || complete
            ? Choice(i.ReasonCode, ["Incomplete", "Waiting", "Correction", "NotApplicable", "Other"]) : null;
        var evidence = next == "Done" && rule.EvidenceRequired ? EvidenceReference(i.EvidenceRef) : null;
        if (finishing && rule.Prerequisite != null)
        {
            var prior = Array.FindIndex(definition, s => s.Code == rule.Prerequisite) + 1;
            Need(await db.StudentSteps.AnyAsync(s => s.EnrollmentId == id && s.Position == prior && (s.Status == "Done" || s.Status == "Skipped")),
                "Cần hoàn thành bước trước.");
        }
        if (complete)
        {
            var dependants = definition.Select((s, n) => (s, n)).Where(x => x.s.Prerequisite == rule.Code).Select(x => x.n + 1).ToArray();
            Need(!await db.StudentSteps.AnyAsync(s => s.EnrollmentId == id && dependants.Contains(s.Position) && (s.Status == "Done" || s.Status == "Skipped")),
                "Cần mở lại các bước phụ thuộc trước.");
        }
        db.V3StepChanges.Add(new V3StepChange { EnrollmentId = id, StepId = stepId, From = step.Status, To = next,
            ActorId = UserId(ctx.User), EvidenceRef = evidence, ReasonCode = reason });
        step.Status = next;
        step.CompletedAt = finishing ? DateTime.UtcNow : null;
        step.Version = Guid.NewGuid();
        if (finishing && step.Position < definition.Length)
        {
            var following = definition[step.Position];
            if (following.Anchor == "PreviousStep" && following.DueDays is int offset)
            {
                var after = await db.StudentSteps.SingleAsync(s => s.EnrollmentId == id && s.Position == step.Position + 1);
                if (after.DueAt == null) { after.DueAt = step.CompletedAt?.AddDays(offset); after.Version = Guid.NewGuid(); }
            }
        }
        Log(db, ctx, "Transition", "JourneyStep", stepId);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { step.Status, step.Version });
    }
}
