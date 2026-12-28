using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;
using static DKHLX.Web.Services.Workflows;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private record WorkAction(Guid Version, string? Action, string? Outcome, DateTime? DueAt,
        DateTime? ActualAt, DateTime? ReviewAt, string? Reason, string? NextStep,
        string? OwnerId, string? PerformerId);
    private record TransferItem(int Id, Guid Version);
    private record TransferInput(Guid Version, string? OwnerId, string? Reason, List<TransferItem>? Items);

    private static void MapWorkManagement(RouteGroupBuilder api)
    {
        var work = api.MapGroup("/activities").RequireAuthorization(p =>
            p.RequireRole(Roles.Admin, Roles.Advisor, Roles.Coordinator, Roles.Finance));
        work.MapGet("", ListWork);
        work.MapPost("", CreateWork);
        work.MapPost("/{id:int}/action", ActOnWork);
        work.MapGet("/{id:int}/history", async (int id, AppDb db, ClaimsPrincipal u) =>
        {
            if (!await Visible(db, u).AnyAsync(x => x.Id == id)) return Results.NotFound();
            return Results.Ok(await db.ActivityChanges.Where(x => x.ActivityId == id).OrderByDescending(x => x.Id).ToListAsync());
        });
        work.MapPut("/{id:int}", async (int id, ActivityEdit input, AppDb db, ClaimsPrincipal u, IConfiguration cfg) =>
            await ActOnWork(id, new WorkAction(input.Version, input.Done ? "Complete" : "Reopen", null,
                null, null, null, null, null, null, null), db, u, cfg));

        var assignments = api.MapGroup("/assignments").RequireAuthorization(p => p.RequireRole(Roles.Admin));
        assignments.MapGet("/unassigned", async (AppDb db) =>
        {
            var active = db.Users.Where(x => !x.Disabled).Select(x => x.Id);
            var leads = await db.Leads.Where(x => x.Status != "Converted" && x.Status != "Lost" && !active.Contains(x.OwnerId))
                .OrderBy(x => x.Id).Take(100).Select(x => new { x.Id, name = x.Contact.Name, scope = "Lead" }).ToListAsync();
            var enrollments = await db.Enrollments.Where(x => (x.Status == "Pending" || x.Status == "Active") && !active.Contains(x.OwnerId))
                .OrderBy(x => x.Id).Take(100).Select(x => new { x.Id, name = x.Contact.Name, scope = "Enrollment" }).ToListAsync();
            return Results.Ok(leads.Concat(enrollments));
        });
        assignments.MapGet("/{scope}/{id:int}", PreviewAssignment);
        assignments.MapPost("/{scope}/{id:int}", TransferAssignment);
        api.MapGet("/reports/attribution", AttributionReport)
            .RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Finance));
    }

    private static async Task<IResult> ListWork(AppDb db, ClaimsPrincipal u, IConfiguration configuration,
        bool? done, string? queue)
    {
        var now = DateTime.UtcNow;
        var day = now.AddHours(7).Date.AddHours(-7);
        var end = day.AddDays(1);
        var cutoff = now.AddMinutes(-Math.Clamp(configuration.GetValue("Operations:AppointmentGraceMinutes", 0), 0, 1440));
        var active = db.Users.Where(x => !x.Disabled).Select(x => x.Id);
        var rows = Visible(db, u);
        if (done.HasValue) rows = rows.Where(x => x.Done == done.Value);
        if (!string.IsNullOrEmpty(queue))
            rows = queue switch
            {
                "today" => rows.Where(x => !x.Done && x.State == Open && x.DueAt >= day && x.DueAt < end),
                "overdue" => rows.Where(x => !x.Done && x.State == Open && x.Kind != "Appointment" && x.DueAt < now),
                "closing" => rows.Where(x => !x.Done && x.State == Open && x.Kind == "Appointment" && x.DueAt <= cutoff),
                "unassigned" when IsAdmin(u) => rows.Where(x => !x.Done && !active.Contains(x.OwnerId)),
                "waiting" => rows.Where(x => !x.Done && x.State == Waiting),
                _ => rows.Where(x => false)
            };
        var id = Actor(u);
        var isAdmin = IsAdmin(u);
        var isFinance = IsFinance(u);
        var isFinanceOnly = u.IsInRole(Roles.Finance);
        var isAdvisor = u.IsInRole(Roles.Advisor);
        var canUseLead = isAdmin || isAdvisor;
        var page = await rows.OrderBy(x => x.Done).ThenBy(x => x.ReviewAt ?? x.DueAt)
            .ThenByDescending(x => x.Id).Take(300).Select(x => new
            {
                x.Id, x.LeadId, x.EnrollmentId, x.Title, x.Kind, x.Notes, x.DueAt, x.Done, x.State, x.CreatedAt,
                x.Version, x.OwnerId, x.CreatedBy, x.PerformedBy, x.ClosedBy, x.OriginalDueAt, x.CompletedAt,
                x.ActualAt, x.ReviewAt, x.Reason, x.NextStep, x.Outcome, x.PreviousActivityId,
                x.SourceKey,
                ownerName = db.Users.Where(a => a.Id == x.OwnerId).Select(a => a.DisplayName).FirstOrDefault(),
                createdByName = db.Users.Where(a => a.Id == x.CreatedBy).Select(a => a.DisplayName).FirstOrDefault(),
                performerName = db.Users.Where(a => a.Id == x.PerformedBy).Select(a => a.DisplayName).FirstOrDefault(),
                closerName = db.Users.Where(a => a.Id == x.ClosedBy).Select(a => a.DisplayName).FirstOrDefault(),
                needsAssignment = !x.Done && !active.Contains(x.OwnerId),
                requiresOutcome = !x.Done && x.Kind == "Appointment" && x.DueAt <= cutoff,
                overdue = !x.Done && x.State == Open && x.Kind != "Appointment" && x.DueAt < now,
                canOpenLead = canUseLead && !isFinanceOnly && x.LeadId != null
                    && (isAdmin || db.Leads.Any(l => l.Id == x.LeadId && l.OwnerId == id)),
                canOpenEnrollment = x.EnrollmentId != null && (isFinance ||
                    db.Enrollments.Any(e => e.Id == x.EnrollmentId && e.OwnerId == id))
            }).ToListAsync();

        // EF applies IgnoreQueryFilters to the entire translated query, even inside a nested Any.
        // Read successors in a separate bounded query so archived parents/work never reappear in this page.
        var candidates = page.Where(x => x.SourceKey == null && !x.Done && (isAdmin || isAdvisor && x.CreatedBy == id))
            .Select(x => x.Id).ToArray();
        var replacements = candidates.Length == 0 ? new HashSet<int>() :
            (await db.Activities.IgnoreQueryFilters().Where(x => x.PreviousActivityId.HasValue &&
                candidates.Contains(x.PreviousActivityId.Value))
                .Select(x => x.PreviousActivityId!.Value).Distinct().ToListAsync()).ToHashSet();
        return Results.Ok(page.Select(x =>
        {
            var permitted = isAdmin || isAdvisor && x.CreatedBy == id;
            var archive = ArchivePolicy(permitted, isAdmin, permitted
                ? ActivityArchiveBlock(x.SourceKey, x.Done, replacements.Contains(x.Id)) : null);
            return new
            {
                x.Id, x.LeadId, x.EnrollmentId, x.Title, x.Kind, x.Notes, x.DueAt, x.Done, x.State, x.CreatedAt,
                x.Version, x.OwnerId, x.CreatedBy, x.PerformedBy, x.ClosedBy, x.OriginalDueAt, x.CompletedAt,
                x.ActualAt, x.ReviewAt, x.Reason, x.NextStep, x.Outcome, x.PreviousActivityId,
                x.ownerName, x.createdByName, x.performerName, x.closerName, x.needsAssignment, x.requiresOutcome,
                x.overdue, x.canOpenLead, x.canOpenEnrollment, canArchive = archive.CanArchive, archiveBlock = archive.Block
            };
        }));
    }

    private static async Task<IResult> CreateWork(ActivityInput i, AppDb db, ClaimsPrincipal u, IConfiguration cfg)
    {
        await using var write = await db.Database.BeginTransactionAsync();
        Need(!(i.LeadId.HasValue && i.EnrollmentId.HasValue), "Chỉ liên kết một hồ sơ.");
        var kind = Choice(i.Kind, Kinds);
        Need(!u.IsInRole(Roles.Finance) || kind == FinanceWork, "Chỉ xử lý việc tài chính.");
        Need(kind != FinanceWork || IsFinance(u), "Chỉ quản lý hoặc tài chính được giao việc tài chính.");
        if (i.LeadId.HasValue) Need(!u.IsInRole(Roles.Finance) && await Leads(db, u).AnyAsync(l => l.Id == i.LeadId && l.Status != "Converted"), "Lead không hợp lệ.");
        if (i.EnrollmentId.HasValue) Need(await Enrollments(db, u).AnyAsync(e => e.Id == i.EnrollmentId &&
            (kind == FinanceWork || (e.Status != "Cancelled" && e.Status != "Completed"))), "Học viên không hợp lệ.");
        var owner = i.LeadId.HasValue ? await db.Leads.Where(l => l.Id == i.LeadId).Select(l => l.OwnerId).SingleAsync()
            : i.EnrollmentId.HasValue ? await db.Enrollments.Where(e => e.Id == i.EnrollmentId).Select(e => e.OwnerId).SingleAsync()
            : IsAdmin(u) ? "" : Actor(u);
        var recordOwner = owner;
        if (!string.IsNullOrWhiteSpace(i.OwnerId))
        {
            Need(IsAdmin(u) && await Eligible(db, kind).ContainsAsync(i.OwnerId), "Người xử lý không hợp lệ.");
            owner = i.OwnerId;
        }
        if (kind == FinanceWork && u.IsInRole(Roles.Finance)) owner = Actor(u);
        if (!await Eligible(db, kind).ContainsAsync(owner)) owner = "";
        if ((i.LeadId.HasValue || i.EnrollmentId.HasValue) && owner != recordOwner
            && owner != Actor(u) && kind != FinanceWork
            && (!(kind is "Training" or "Exam" or "Document") || !await Coordinators(db).ContainsAsync(owner)))
            throw new RuleException("Việc tư vấn thuộc CTV của hồ sơ. Dùng bàn giao CTV nếu cần đổi người.");
        var due = Utc(i.DueAt);
        // A Zalo import is a user-confirmed business note, not an automatic chat or payment ingest.
        string? importKey = null, importDigest = null;
        if (i.ZaloOperationId.HasValue || i.ZaloContactId.HasValue)
        {
            Need(cfg.GetValue<bool>("ZaloBridge:WriteEnabled"), "Zalo Bridge đang ở chế độ kiểm thử, chưa cho phép ghi hồ sơ.");
            Need((IsAdmin(u) || u.IsInRole(Roles.Advisor)) && i.ZaloOperationId.HasValue
                && i.ZaloOperationId.Value != Guid.Empty && i.ZaloContactId.GetValueOrDefault() > 0
                && (i.LeadId.HasValue || i.EnrollmentId.HasValue)
                && kind is "Appointment" or "FollowUp" or "Other",
                "Nội dung Zalo cần liên kết đúng một nhu cầu hoặc ghi danh.");
            var contact = i.ZaloContactId!.Value;
            Need(await VisibleContacts(db,u).AnyAsync(c=>c.Id==contact) &&
                 (i.LeadId.HasValue
                    ? await Leads(db,u).AnyAsync(l=>l.Id==i.LeadId && l.ContactId==contact && l.Status!="Lost" && l.Status!="Converted")
                    : await Enrollments(db,u).AnyAsync(e=>e.Id==i.EnrollmentId && e.ContactId==contact)),
                "Nhu cầu hoặc ghi danh không thuộc hồ sơ Khách đã xác nhận.");
            Need(string.IsNullOrWhiteSpace(i.OwnerId), "Zalo Bridge không tự thay đổi người phụ trách.");
            Need(!System.Text.RegularExpressions.Regex.IsMatch(i.Notes??"", @"(?<!\d)\d{12}(?!\d)"),
                "Không lưu số CCCD đầy đủ vào ghi chú công việc. Dùng Sổ tra cứu GPLX.");
            importKey = i.ZaloOperationId!.Value.ToString("N");
            var normalized = System.Text.Json.JsonSerializer.Serialize(new { operation=importKey, contact, i.LeadId, i.EnrollmentId,
                kind, title=Required(i.Title), notes=Text(i.Notes,2000), due });
            importDigest = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(normalized)));
            var prior = await db.AuditLogs.Where(a=>a.ActorId==Actor(u)&&a.Entity=="ZaloBridge"&&a.Action=="ImportWork"&&a.RecordId==importKey)
                .OrderByDescending(a=>a.Id).Select(a=>a.Detail).FirstOrDefaultAsync();
            if(prior!=null)
            {
                var fields=prior.Split('|',2);
                var priorId=0;
                Need(fields.Length==2 && fields[1]==importDigest && int.TryParse(fields[0],out priorId)
                    && await Visible(db,u).AnyAsync(a=>a.Id==priorId),
                    "Lần nhận này đã xử lý hoặc hồ sơ không còn trong phạm vi. Tải lại trước khi tạo mới.");
                await write.CommitAsync();
                return Results.Ok(new { id=priorId, duplicate=true });
            }
        }
        void Receipt(int activityId)
        {
            if(importKey!=null) db.AuditLogs.Add(new AuditLog { ActorId=Actor(u), Entity="ZaloBridge",
                Action="ImportWork", RecordId=importKey, Detail=activityId.ToString()+"|"+importDigest });
        }
        Need(kind != "Appointment" || due.HasValue, "Cuộc hẹn cần có giờ dự kiến.");

        // Reuse the current linked appointment when manually recording the same slot.
        if (kind == "Appointment" && (i.LeadId.HasValue || i.EnrollmentId.HasValue))
        {
            var existing = await db.Activities.FirstOrDefaultAsync(x => x.Kind == kind && !x.Done
                && x.LeadId == i.LeadId && x.EnrollmentId == i.EnrollmentId && x.DueAt == due);
            if (existing != null)
            {
                if(importKey!=null)
                {
                    Receipt(existing.Id);
                    await db.SaveChangesAsync();
                    await write.CommitAsync();
                }
                return Results.Ok(new { existing.Id, duplicate = true });
            }
        }

        var activity = new Activity
        {
            LeadId = i.LeadId, EnrollmentId = i.EnrollmentId, OwnerId = owner, CreatedBy = Actor(u),
            Title = Required(i.Title), Kind = kind, Notes = Text(i.Notes, 2000), DueAt = due, OriginalDueAt = due
        };
        db.Activities.Add(activity);
        await db.SaveChangesAsync();
        History(db, activity, "Create", Actor(u), null, null, "");
        Receipt(activity.Id);
        await db.SaveChangesAsync();
        await write.CommitAsync();
        return Results.Ok(new { activity.Id });
    }

    private static async Task<IResult> ActOnWork(int id, WorkAction i, AppDb db, ClaimsPrincipal u, IConfiguration cfg)
    {
        await using var write = await db.Database.BeginTransactionAsync();
        var item = await Visible(db, u).SingleOrDefaultAsync(x => x.Id == id);
        if (item == null) return Results.NotFound();
        Version(item.Version, i.Version);
        var actor = Actor(u);
        var action = Choice(i.Action, ["Complete", "Reopen", "Reschedule", "Wait", "Resume", "Assign", "Cancel"]);
        var previousDue = item.DueAt;
        var previousOwner = item.OwnerId;
        var reason = Text(i.Reason, 500);
        var now = DateTime.UtcNow;
        Activity? successor = null;

        Need(!item.Done || action == "Reopen", "Công việc đã chốt.");
        if (action is "Resume" or "Reopen" && item.LeadId is int linked && item.SourceKey is string key &&
            (key.StartsWith("lead-intelligence/") || key.StartsWith("followup/")))
        {
            var lead = await db.Leads.SingleAsync(l=>l.Id==linked);
            Need(lead.Status is not ("Lost" or "Converted") && !await db.ContactPermissions.AnyAsync(p=>
                p.ContactId==lead.ContactId && p.Purpose=="Consultation" && p.State=="Withdrawn"),
                "Lead không còn phù hợp hoặc đã rút quyền tư vấn.");
            if (key.StartsWith("followup/") && int.TryParse(key.Split('/').ElementAtOrDefault(1), out var rule) &&
                await db.FollowUpRules.AnyAsync(r=>r.Id==rule && r.Condition=="Hot"))
                Need(await CustomerCare.CanClose(db, lead, cfg), "Chưa xác nhận khả năng phục vụ.");
            Need(!await db.Activities.AnyAsync(a=>a.Id!=id && a.SourceKey==key && !a.Done), "Đã có công việc đang xử lý.");
        }
        switch (action)
        {
            case "Assign":
                Need(IsAdmin(u), "Chỉ quản lý được giao việc.");
                var owner = Required(i.OwnerId, 450);
                Need(await Eligible(db, item.Kind).ContainsAsync(owner), "Người xử lý không hợp lệ.");
                if (item.LeadId.HasValue && !IsSpecialist(item))
                    Need(await db.Leads.AnyAsync(x => x.Id == item.LeadId && x.OwnerId == owner)
                        || await Eligible(db, "Appointment").ContainsAsync(owner) && await db.UserRoles.AnyAsync(
                            x => x.UserId == owner && db.Roles.Any(r => r.Id == x.RoleId && r.Name == Roles.Admin)),
                        "Đổi CTV của Lead để bàn giao việc tư vấn.");
                if (item.EnrollmentId.HasValue && !IsSpecialist(item))
                    Need(await db.Enrollments.AnyAsync(x => x.Id == item.EnrollmentId && x.OwnerId == owner)
                        || await db.UserRoles.AnyAsync(
                            x => x.UserId == owner && db.Roles.Any(r => r.Id == x.RoleId && r.Name == Roles.Admin)),
                        "Đổi CTV của hồ sơ để bàn giao việc tư vấn.");
                item.OwnerId = owner;
                reason = Required(i.Reason, 500);
                break;
            case "Wait":
                Need(item.Kind != "Appointment", "Dùng chức năng dời lịch cho cuộc hẹn.");
                var review = Utc(i.ReviewAt);
                Need(review > now, "Ngày rà soát phải ở tương lai.");
                reason = Required(i.Reason, 500);
                item.State = Waiting;
                item.ReviewAt = review;
                item.Reason = reason;
                break;
            case "Resume":
                Need(item.State == Waiting, "Công việc chưa ở trạng thái chờ.");
                item.State = Open;
                item.ReviewAt = null;
                item.Reason = reason;
                break;
            case "Reopen":
                Need(item.Done && item.Kind != "Appointment", "Cuộc hẹn đã chốt. Tạo lịch mới nếu cần.");
                item.Done = false;
                item.State = Open;
                item.Outcome = null;
                item.CompletedAt = null;
                item.ClosedBy = null;
                item.PerformedBy = null;
                break;
            case "Reschedule":
                var newDue = Utc(i.DueAt);
                Need(newDue > now && newDue != previousDue, "Chọn thời điểm mới ở tương lai.");
                reason = Required(i.Reason, 500);
                if (item.Kind == "Appointment")
                {
                    Close(item, actor, "Rescheduled", reason);
                    item.NextStep = Text(i.NextStep, 500);
                    successor = new Activity
                    {
                        LeadId = item.LeadId, EnrollmentId = item.EnrollmentId, OwnerId = item.OwnerId,
                        Title = item.Title, Kind = item.Kind, Notes = item.Notes, SourceKey = item.SourceKey,
                        DueAt = newDue, OriginalDueAt = newDue, PreviousActivityId = item.Id, CreatedBy = actor
                    };
                    db.Activities.Add(successor);
                    if (item.SourceKey != null && item.LeadId.HasValue)
                    {
                        var lead = await db.Leads.FindAsync(item.LeadId.Value);
                        if (lead != null) { lead.FollowUpAt = newDue; lead.Version = Guid.NewGuid(); }
                    }
                }
                else
                {
                    item.OriginalDueAt ??= previousDue ?? newDue;
                    item.DueAt = newDue;
                    item.Reason = reason;
                    item.State = Open;
                    item.ReviewAt = null;
                }
                break;
            case "Cancel":
                reason = Required(i.Reason, 500);
                Close(item, actor, "Cancelled", reason);
                break;
            case "Complete":
                if (item.Kind == "Appointment")
                {
                    var outcome = Choice(i.Outcome, ["Met", "NoShow", "Cancelled"]);
                    var actual = Utc(i.ActualAt);
                    Need(outcome == "Cancelled" || actual.HasValue && actual <= now, "Nhập thời điểm thực tế hợp lệ.");
                    Need(outcome == "Met" || outcome == "Cancelled" || item.DueAt <= now, "Cuộc hẹn chưa đến giờ.");
                    var performer = string.IsNullOrWhiteSpace(i.PerformerId) ? actor : i.PerformerId;
                    Need(performer == actor || IsAdmin(u) && performer == item.OwnerId, "Người thực hiện không hợp lệ.");
                    Close(item, actor, outcome, reason);
                    item.ActualAt = actual;
                    item.PerformedBy = performer;
                    item.NextStep = Required(i.NextStep, 500);
                    if (outcome == "Met")
                    {
                        var enrollment = item.EnrollmentId.HasValue ? await db.Enrollments.FindAsync(item.EnrollmentId.Value) : null;
                        var leadId = item.LeadId ?? enrollment?.LeadId;
                        var lead = leadId.HasValue ? await db.Leads.FindAsync(leadId.Value) : null;
                        await Attribute(db, "Met", lead, enrollment, item, performer, actor, actual!.Value);
                    }
                }
                else
                {
                    var performer = string.IsNullOrWhiteSpace(i.PerformerId) ? actor : i.PerformerId;
                    Need(performer == actor || IsAdmin(u) && performer == item.OwnerId, "Người thực hiện không hợp lệ.");
                    Close(item, actor, "Completed", reason);
                    item.PerformedBy = performer;
                    item.ActualAt = now;
                    item.NextStep = Text(i.NextStep, 500);
                }
                break;
        }

        if (item.Kind == "Appointment" && item.Done && item.Outcome != "Rescheduled"
            && item.SourceKey != null && item.LeadId.HasValue)
        {
            var lead = await db.Leads.FindAsync(item.LeadId.Value);
            if (lead != null && lead.FollowUpAt == previousDue)
            {
                lead.FollowUpAt = null;
                lead.Version = Guid.NewGuid();
            }
        }

        item.Version = Guid.NewGuid();
        History(db, item, action, actor, previousDue, previousOwner, reason);
        await db.SaveChangesAsync();
        await write.CommitAsync();
        return Results.Ok(new { item.Id, nextId = successor?.Id });
    }

    private static async Task<IResult> PreviewAssignment(string scope, int id, AppDb db)
    {
        if (scope is not ("Lead" or "Enrollment")) return Results.NotFound();
        var current = scope == "Lead"
            ? await db.Leads.Where(x => x.Id == id).Select(x => new { x.OwnerId, x.Version }).SingleOrDefaultAsync()
            : await db.Enrollments.Where(x => x.Id == id).Select(x => new { x.OwnerId, x.Version }).SingleOrDefaultAsync();
        if (current == null) return Results.NotFound();
        var items = await OpenTransferable(db, scope, id, current.OwnerId)
            .Select(x => new { x.Id, x.Title, x.Kind, x.DueAt, x.Version }).ToListAsync();
        var history = await db.AssignmentChanges.Where(x => x.Scope == scope && x.RecordId == id)
            .OrderByDescending(x => x.Id).Select(x => new
            {
                x.Id, x.At, x.OwnerId, x.PreviousOwnerId, x.Reason, x.ActorId, x.LegacyBaseline,
                ownerName = db.Users.Where(u => u.Id == x.OwnerId).Select(u => u.DisplayName).FirstOrDefault(),
                previousName = db.Users.Where(u => u.Id == x.PreviousOwnerId).Select(u => u.DisplayName).FirstOrDefault()
            }).ToListAsync();
        var transferable = OpenTransferable(db, scope, id, current.OwnerId);
        var retained = await db.Activities.Where(x => !x.Done && (scope == "Lead" ? x.LeadId == id : x.EnrollmentId == id)
            && !transferable.Any(a => a.Id == x.Id))
            .Select(x => new { x.Id, x.Title, x.Kind, x.DueAt,
                ownerName = db.Users.Where(u => u.Id == x.OwnerId).Select(u => u.DisplayName).FirstOrDefault() }).ToListAsync();
        var ownerName = await db.Users.Where(u => u.Id == current.OwnerId).Select(u => u.DisplayName).SingleOrDefaultAsync();
        return Results.Ok(new { current.OwnerId, current.Version, ownerName, items, retained, history });
    }

    private static async Task<IResult> TransferAssignment(string scope, int id, TransferInput i, AppDb db, ClaimsPrincipal u)
    {
        if (scope is not ("Lead" or "Enrollment")) return Results.NotFound();
        await using var write = await db.Database.BeginTransactionAsync();
        var lead = scope == "Lead" ? await db.Leads.FindAsync(id) : null;
        var enrollment = scope == "Enrollment" ? await db.Enrollments.FindAsync(id) : null;
        if (lead == null && enrollment == null) return Results.NotFound();
        var previous = lead?.OwnerId ?? enrollment!.OwnerId;
        Version(lead?.Version ?? enrollment!.Version, i.Version);
        var next = await Owner(db, u, Required(i.OwnerId, 450), lead != null);
        Need(next != previous, "CTV này đang phụ trách hồ sơ.");
        var reason = Required(i.Reason, 500);
        var items = await OpenTransferable(db, scope, id, previous).OrderBy(x => x.Id).ToListAsync();
        Need(i.Items != null, "Xác nhận danh sách việc sẽ bàn giao.");
        if (!items.Select(x => new TransferItem(x.Id, x.Version)).SequenceEqual(i.Items!.OrderBy(x => x.Id)))
            throw new ConflictException("Danh sách việc đã thay đổi. Xem lại trước khi bàn giao.");
        if (lead != null) { lead.OwnerId = next; lead.Version = Guid.NewGuid(); }
        if (enrollment != null) { enrollment.OwnerId = next; enrollment.Version = Guid.NewGuid(); }
        var actor = Actor(u);
        Assignment(db, scope, id, previous, next, actor, reason);
        foreach (var item in items)
        {
            var previousAssignee = item.OwnerId;
            var eligible = await Eligible(db, item.Kind).ContainsAsync(next);
            item.OwnerId = eligible ? next : "";
            item.Version = Guid.NewGuid();
            History(db, item, "Transfer", actor, item.DueAt, previousAssignee, reason);
        }
        Audit(db, actor, "Transfer", scope, id);
        await db.SaveChangesAsync();
        await write.CommitAsync();
        return Results.Ok(new { transferred = items.Count });
    }

    private static async Task<IResult> AttributionReport(AppDb db, DateTime? from, DateTime? to, int? page, int? size,
        string? creditedTo,string? sort)
    {
        var (p, s) = Paging(page, size);
        var query = db.AttributionEvents.AsNoTracking();
        if (from.HasValue) query = query.Where(x => x.OccurredAt >= Utc(from.Value));
        if (to.HasValue) query = query.Where(x => x.OccurredAt < Utc(to.Value));
        if (!string.IsNullOrWhiteSpace(creditedTo)) query=query.Where(x=>x.CreditedTo==creditedTo);
        var total = await query.CountAsync();
        var order=sort=="oldest"?query.OrderBy(x=>x.OccurredAt).ThenBy(x=>x.Id)
            :query.OrderByDescending(x=>x.OccurredAt).ThenByDescending(x=>x.Id);
        var events = await order.Skip((p - 1) * s).Take(s).ToListAsync();
        var leads = events.Where(x => x.LeadId.HasValue).Select(x => x.LeadId).Distinct().ToList();
        var converted = await db.Enrollments.Where(x => x.LeadId != null && leads.Contains(x.LeadId))
            .ToDictionaryAsync(x => x.LeadId!.Value, x => x.Id);
        var ids = events.Where(x => x.EnrollmentId.HasValue).Select(x => x.EnrollmentId!.Value)
            .Concat(converted.Values).Distinct().ToList();
        var payments = await db.Payments.Where(x => ids.Contains(x.EnrollmentId)).OrderBy(x => x.Id)
            .Select(x => new { x.Id, x.EnrollmentId, x.Kind, x.Recipient, x.Amount, x.PaidAt, x.Reference }).ToListAsync();
        var assignmentIds = events.Where(x => x.AssignmentId.HasValue).Select(x => x.AssignmentId!.Value).Distinct().ToList();
        var assignments = await db.AssignmentChanges.Where(x => assignmentIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
        var actors = events.SelectMany(x => new[] { x.OwnerId, x.PerformerId, x.ConfirmedBy, x.CreditedTo }).Distinct().ToList();
        var dbOwnerNames = await db.Users.Where(x => actors.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.DisplayName);
        return Results.Ok(Page(events.Select(x => new
        {
            attribution = x,
            assignment = x.AssignmentId.HasValue ? assignments.GetValueOrDefault(x.AssignmentId.Value) : null,
            ownerName = dbOwnerNames.GetValueOrDefault(x.OwnerId ?? ""),
            performerName = dbOwnerNames.GetValueOrDefault(x.PerformerId),
            confirmerName = dbOwnerNames.GetValueOrDefault(x.ConfirmedBy),
            creditedName = dbOwnerNames.GetValueOrDefault(x.CreditedTo ?? ""),
            relatedEnrollmentId = x.EnrollmentId ?? (x.LeadId.HasValue
                && converted.TryGetValue(x.LeadId.Value, out var enrollment) ? enrollment : (int?)null),
            ledger = payments.Where(y => y.EnrollmentId == x.EnrollmentId || (x.EnrollmentId == null
                && x.LeadId.HasValue && converted.TryGetValue(x.LeadId.Value, out var linked) && linked == y.EnrollmentId)),
        }).ToList(), total, p, s));
    }
}
