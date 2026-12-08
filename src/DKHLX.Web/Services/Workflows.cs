using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Services;

internal static class Workflows
{
    internal const string Open = "Open";
    internal const string Waiting = "Waiting";
    internal const string Closed = "Done";
    internal const string FinanceWork = "Finance";
    internal static readonly string[] Kinds =
        ["FollowUp", "Call", "Appointment", "Document", "Training", "Exam", "Other", FinanceWork];

    internal static IQueryable<Activity> Visible(AppDb db, ClaimsPrincipal user)
    {
        if (user.IsInRole(Roles.Admin)) return db.Activities;
        var uid = UserId(user);
        var finance = user.IsInRole(Roles.Finance);
        var coordinator = user.IsInRole(Roles.Coordinator);
        return db.Activities.Where(x => x.OwnerId == uid && (finance
            ? x.Kind == FinanceWork
            : x.Kind != FinanceWork
              && (x.LeadId == null || db.Leads.Any(l => l.Id == x.LeadId && l.OwnerId == uid)
                  || coordinator && (x.Kind == "Training" || x.Kind == "Exam" || x.Kind == "Document"))
              && (x.EnrollmentId == null || db.Enrollments.Any(e => e.Id == x.EnrollmentId && e.OwnerId == uid)
                  || coordinator && (x.Kind == "Training" || x.Kind == "Exam" || x.Kind == "Document"))));
    }

    internal static IQueryable<string> Eligible(AppDb db, string kind) =>
        from user in db.Users
        join membership in db.UserRoles on user.Id equals membership.UserId
        join role in db.Roles on membership.RoleId equals role.Id
        where !user.Disabled && (kind == FinanceWork
            ? role.Name == Roles.Finance
            : role.Name == Roles.Admin || role.Name == Roles.Advisor
              || ((kind == "Training" || kind == "Exam" || kind == "Document") && role.Name == Roles.Coordinator))
        select user.Id;

    internal static bool IsSpecialist(Activity item) =>
        item.Kind is "Training" or "Exam" or "Document" or FinanceWork;

    internal static IQueryable<string> Coordinators(AppDb db) =>
        from membership in db.UserRoles
        join role in db.Roles on membership.RoleId equals role.Id
        where role.Name == Roles.Coordinator
        select membership.UserId;

    internal static IQueryable<Activity> OpenTransferable(AppDb db, string scope, int id, string owner) =>
        db.Activities.Where(a => !a.Done && (scope == "Lead" ? a.LeadId == id : a.EnrollmentId == id)
            && (a.OwnerId == owner || a.OwnerId == "") && a.Kind != FinanceWork
            && (!(a.Kind == "Training" || a.Kind == "Exam" || a.Kind == "Document")
                || !Coordinators(db).Contains(a.OwnerId)));

    internal static void Assignment(AppDb db, string scope, int id, string? previous, string owner, string actor, string reason)
    {
        db.AssignmentChanges.Add(new AssignmentChange
        {
            Scope = scope, RecordId = id, PreviousOwnerId = previous, OwnerId = owner,
            ActorId = actor, Reason = reason, At = DateTime.UtcNow
        });
    }

    internal static void History(AppDb db, Activity item, string action, string actor, DateTime? previousDue,
        string? previousOwner, string reason)
    {
        db.ActivityChanges.Add(new ActivityChange
        {
            ActivityId = item.Id, Action = action, ActorId = actor, At = DateTime.UtcNow,
            PreviousDueAt = previousDue, DueAt = item.DueAt, PreviousOwnerId = previousOwner,
            OwnerId = item.OwnerId, Reason = reason
        });
    }

    internal static void Close(Activity item, string actor, string outcome, string reason)
    {
        item.Done = true;
        item.State = Closed;
        item.Outcome = outcome;
        item.Reason = reason;
        item.ReviewAt = null;
        item.ClosedBy = actor;
        item.CompletedAt = DateTime.UtcNow;
        item.Version = Guid.NewGuid();
    }

    internal static async Task SyncLeadAppointment(AppDb db, Lead lead, string actor)
    {
        var source = $"lead-appointment:{lead.Id}";
        var existing = await db.Activities.Where(x => x.SourceKey == source).OrderByDescending(x => x.Id).FirstOrDefaultAsync();
        if (existing == null && lead.FollowUpAt.HasValue)
        {
            existing = await db.Activities.FirstOrDefaultAsync(x => x.LeadId == lead.Id && !x.Done
                && x.Kind == "Appointment" && x.DueAt == lead.FollowUpAt);
            if (existing != null)
            {
                existing.SourceKey = source;
                existing.Version = Guid.NewGuid();
            }
        }
        // A later save of the same Lead must not resurrect an already confirmed appointment.
        if (existing?.DueAt == lead.FollowUpAt) return;
        if (existing is { Done: false })
        {
            Close(existing, actor, lead.FollowUpAt.HasValue ? "Rescheduled" : "Cancelled", "Cập nhật mốc hẹn trên Lead");
            History(db, existing, existing.Outcome!, actor, existing.DueAt, existing.OwnerId, existing.Reason);
        }
        if (lead.FollowUpAt.HasValue)
            db.Activities.Add(new Activity
            {
                LeadId = lead.Id, Kind = "Appointment", Title = "Cuộc hẹn từ Lead",
                SourceKey = source, PreviousActivityId = existing?.Id, CreatedBy = actor,
                OwnerId = await Eligible(db, "Appointment").ContainsAsync(lead.OwnerId) ? lead.OwnerId : "",
                DueAt = lead.FollowUpAt, OriginalDueAt = lead.FollowUpAt
            });
    }

    internal static async Task RecordLead(AppDb db, Lead lead, string actor, string reason)
    {
        Assignment(db, "Lead", lead.Id, null, lead.OwnerId, actor, reason);
        await SyncLeadAppointment(db, lead, actor);
    }

    internal static async Task RecordEnrollment(AppDb db, Enrollment enrollment, Lead? lead, string actor)
    {
        Assignment(db, "Enrollment", enrollment.Id, null, enrollment.OwnerId, actor, lead == null ? "Ghi danh" : "Ghi danh từ Lead");
        await db.SaveChangesAsync();
        await Attribute(db, "Enrolled", lead, enrollment, null, actor, actor, enrollment.CreatedAt);
        await SyncTuitionWork(db, enrollment, 0, actor);
        if (lead == null) return;

        var pending = await db.Activities.Where(x => x.LeadId == lead.Id && !x.Done).ToListAsync();
        foreach (var item in pending)
        {
            if (item.Kind is "FollowUp" or "Call")
            {
                Close(item, actor, "Cancelled", "Đã ghi danh, dừng việc tư vấn mở");
                History(db, item, "ConversionCancel", actor, item.DueAt, item.OwnerId, item.Reason);
                continue;
            }
            var previousOwner = item.OwnerId;
            item.LeadId = null;
            item.EnrollmentId = enrollment.Id;
            // Future appointments remain actionable after conversion. Specialist assignments stay with their handler.
            if (item.Kind != FinanceWork && previousOwner == lead.OwnerId) item.OwnerId = enrollment.OwnerId;
            item.Version = Guid.NewGuid();
            History(db, item, "ConversionTransfer", actor, item.DueAt, previousOwner, $"Chuyển từ Lead #{lead.Id}");
        }
    }

    private static async Task<string> FinanceAssignee(AppDb db)
    {
        var owners = await Eligible(db, FinanceWork).Distinct().Take(2).ToListAsync();
        return owners.Count == 1 ? owners[0] : "";
    }

    internal static async Task SyncTuitionWork(AppDb db, Enrollment enrollment, long tuitionNet, string actor, long? adjustedTuition = null)
    {
        if (enrollment.Status == "Cancelled") return;
        var key = $"tuition-follow-up:{enrollment.Id}";
        var open = await db.Activities.FirstOrDefaultAsync(x => x.SourceKey == key && !x.Done);
        if (tuitionNet >= (adjustedTuition ?? enrollment.TuitionAgreed))
        {
            if (open == null) return;
            Close(open, actor, "Completed", "Sổ học phí đã đủ theo thỏa thuận");
            History(db, open, "LedgerSettled", actor, open.DueAt, open.OwnerId, open.Reason);
            return;
        }
        if (open != null) return;
        db.Activities.Add(new Activity
        {
            EnrollmentId = enrollment.Id, Kind = FinanceWork, SourceKey = key, OwnerId = await FinanceAssignee(db),
            Title = "Theo dõi công nợ học phí", CreatedBy = actor,
            Notes = "Đối chiếu phần học phí còn lại trong hồ sơ tài chính."
        });
    }

    internal static async Task CancelEnrollmentWork(AppDb db, Enrollment enrollment, string actor)
    {
        var pending = await db.Activities.Where(x => x.EnrollmentId == enrollment.Id && !x.Done).ToListAsync();
        var tuitionKey = $"tuition-follow-up:{enrollment.Id}";
        foreach (var item in pending.Where(x => x.Kind != FinanceWork || x.SourceKey == tuitionKey))
        {
            Close(item, actor, "Cancelled", "Hồ sơ ghi danh đã hủy");
            History(db, item, "EnrollmentCancelled", actor, item.DueAt, item.OwnerId, item.Reason);
        }

        var payments = await db.Payments.Where(x => x.EnrollmentId == enrollment.Id).ToListAsync();
        var cancellationKey = $"cancellation-finance:{enrollment.Id}";
        if ((Net(payments, "Tuition") > 0 || Net(payments, "Referral") > 0) && pending.All(x => x.SourceKey != cancellationKey))
        {
            db.Activities.Add(new Activity
            {
                EnrollmentId = enrollment.Id, OwnerId = await FinanceAssignee(db), SourceKey = cancellationKey,
                Kind = FinanceWork, Title = "Đối soát thu / hoàn hồ sơ đã hủy", CreatedBy = actor,
                Notes = "Kiểm tra sổ giao dịch và xác nhận bước xử lý tiếp theo."
            });
        }
    }

    internal static async Task Attribute(AppDb db, string kind, Lead? lead, Enrollment? enrollment, Activity? activity,
        string performer, string confirmer, DateTime occurredAt)
    {
        var scope = enrollment == null ? "Lead" : "Enrollment";
        var id = enrollment?.Id ?? lead?.Id;
        var assignment = id.HasValue
            ? await db.AssignmentChanges.Where(a => a.Scope == scope && a.RecordId == id && a.At <= occurredAt)
                .OrderByDescending(a => a.At).ThenByDescending(a => a.Id).FirstOrDefaultAsync()
            : null;

        // A new enrollment and its initial assignment are recorded together. A migrated baseline
        // never fills in an earlier appointment's unknown historical attribution.
        if (kind == "Enrolled" && assignment == null && id.HasValue)
            assignment = await db.AssignmentChanges.Where(a => a.Scope == scope && a.RecordId == id)
                .OrderBy(a => a.Id).FirstOrDefaultAsync();

        db.AttributionEvents.Add(new AttributionEvent
        {
            Kind = kind, LeadId = lead?.Id ?? enrollment?.LeadId, EnrollmentId = enrollment?.Id, ActivityId = activity?.Id,
            AssignmentId = assignment?.Id, OwnerId = assignment?.OwnerId,
            Source = lead?.Source ?? "", ReferralSource = lead?.ReferralSource ?? "",
            PerformerId = performer, ConfirmedBy = confirmer,
            // Credit is proposed from historical ownership. It is not a payable commission.
            CreditedTo = string.IsNullOrEmpty(assignment?.OwnerId) ? null : assignment.OwnerId,
            OccurredAt = occurredAt, RecordedAt = DateTime.UtcNow,
        });
    }
}
