using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private record ArchiveInput(Guid Version, string? Reason);

    private static void MapRecordArchive(RouteGroupBuilder api)
    {
        var archive = api.MapGroup("/record-archive");
        archive.MapPost("/{scope}/{id:int}", (string scope, int id, ArchiveInput input, AppDb db, ClaimsPrincipal u) =>
            ChangeArchive(scope, id, input, db, u, restore: false))
            .RequireAuthorization(policy => policy.RequireRole(Roles.Admin, Roles.Advisor));
        archive.MapGet("", ArchivedRecords)
            .RequireAuthorization(policy => policy.RequireRole(Roles.Admin));
        archive.MapPost("/{scope}/{id:int}/restore", (string scope, int id, ArchiveInput input, AppDb db, ClaimsPrincipal u) =>
            ChangeArchive(scope, id, input, db, u, restore: true))
            .RequireAuthorization(policy => policy.RequireRole(Roles.Admin));
    }

    // Audit provenance is append-only. An assignee is not necessarily the creator.
    private static IQueryable<AuditLog> CreationEvidence(AppDb db, string entity, int id) =>
        db.AuditLogs.Where(a => a.Entity == entity && a.RecordId == id.ToString()
            && (a.Action == "Create" || entity == "Lead" && a.Action == "Import"));

    private static async Task<bool> CreatedByAdvisor(AppDb db, string entity, int id, ClaimsPrincipal u)
    {
        if (!u.IsInRole(Roles.Advisor)) return false;
        var creators = await CreationEvidence(db, entity, id).Select(a => a.ActorId).Distinct().Take(2).ToListAsync();
        return creators.Count == 1 && creators[0] == Actor(u);
    }

    private static async Task<IResult> ArchivedRecords(AppDb db)
    {
        var entries = await db.AuditLogs.AsNoTracking()
            .Where(a => a.Action == AppDb.ArchiveAction &&
                !db.AuditLogs.Any(b => b.Entity == a.Entity && b.RecordId == a.RecordId && b.Id > a.Id
                    && (b.Action == AppDb.ArchiveAction || b.Action == AppDb.RestoreAction)))
            .OrderByDescending(a => a.Id).Take(100).ToListAsync();
        var lookup = entries.Where(a => int.TryParse(a.RecordId,out _))
            .ToDictionary(a => (a.Entity,Id:int.Parse(a.RecordId)));
        int[] IDs(string scope) => lookup.Keys.Where(k => k.Entity == scope).Select(k => k.Id).ToArray();
        var leads = IDs("Lead");
        var enrollments = IDs("Enrollment");
        var work = IDs("Activity");
        var rows = new List<ArchivedRecord>();
        foreach (var row in await db.Leads.IgnoreQueryFilters().AsNoTracking().Where(x => leads.Contains(x.Id))
            .Select(x => new {x.Id, Name=x.Contact.Name, x.Version}).ToListAsync())
            rows.Add(new("Lead", row.Id, row.Name, row.Version, lookup[("Lead",row.Id)].At));
        foreach (var row in await db.Enrollments.IgnoreQueryFilters().AsNoTracking().Where(x => enrollments.Contains(x.Id))
            .Select(x => new {x.Id, Name=x.Contact.Name, x.Version}).ToListAsync())
            rows.Add(new("Enrollment", row.Id, row.Name, row.Version, lookup[("Enrollment",row.Id)].At));
        foreach (var row in await db.Activities.IgnoreQueryFilters().AsNoTracking().Where(x => work.Contains(x.Id))
            .Select(x => new {x.Id, Name=x.Title, x.Version}).ToListAsync())
            rows.Add(new("Activity", row.Id, row.Name, row.Version, lookup[("Activity",row.Id)].At));
        return Results.Ok(rows.OrderByDescending(x => x.ArchivedAt));
    }

    private sealed record ArchivedRecord(string Scope, int Id, string Name, Guid Version, DateTime ArchivedAt);

    private sealed record ArchiveBlock(string Code, string Message);
    private sealed record ArchiveDecision(bool CanArchive, ArchiveBlock? Block);

    private static ArchiveDecision ArchivePolicy(bool permitted, bool admin, ArchiveBlock? block) =>
        new(permitted && block == null, admin ? block : null);

    private static async Task<ArchiveBlock?> LeadArchiveBlock(AppDb db, Lead row)
    {
        if (row.Status == "Converted" || await db.Enrollments.IgnoreQueryFilters().AnyAsync(x => x.LeadId == row.Id))
            return new("LeadEnrolled", "Lead đã ghi danh hoặc có hồ sơ ghi danh liên kết. Hồ sơ cần được giữ lại.");
        if (row.ExternalId != null || await db.LiveInteractions.AnyAsync(x => x.LeadId == row.Id)
            || await db.Conversations.AnyAsync(x => x.LeadId == row.Id))
            return new("LeadSynced", "Lead có lịch sử đồng bộ hoặc hội thoại. Hồ sơ cần được giữ lại.");
        return null;
    }

    private static async Task<ArchiveBlock?> EnrollmentArchiveBlock(AppDb db, Enrollment row)
    {
        var id = row.Id;
        if (row.LeadId != null) return new("EnrollmentFromLead", "Ghi danh được chuyển từ Lead. Hệ thống giữ liên kết và lịch sử ghi danh.");
        if (row.CourseId != null) return new("EnrollmentAssignedCourse", "Ghi danh đã được xếp lớp.");
        if (row.HandoverStatus != "NotSent") return new("EnrollmentHandover", "Ghi danh đã có trạng thái bàn giao đối tác.");
        if (row.Status != "Pending") return new("EnrollmentNotDraft", "Ghi danh không còn ở trạng thái Chờ xử lý.");
        if (await db.Payments.AnyAsync(x => x.EnrollmentId == id))
            return new("EnrollmentLedger", "Ghi danh đã có giao dịch tài chính. Sổ giao dịch không cho xóa hoặc sửa bút toán đã ghi.");
        if (await db.ExamAttempts.AnyAsync(x => x.EnrollmentId == id))
            return new("EnrollmentExam", "Ghi danh đã có lượt sát hạch.");
        if (await db.Licenses.AnyAsync(x => x.EnrollmentId == id))
            return new("EnrollmentLicense", "Ghi danh đã có hồ sơ bàn giao giấy phép.");
        if (await V3.SchemaAvailable(db))
        {
            if (await db.V3CourseWaitlist.AnyAsync(x => x.EnrollmentId == id))
                return new("EnrollmentWaitlist", "Ghi danh đã có lịch sử danh sách chờ lớp.");
            if (await db.V3Progress.AnyAsync(x => x.EnrollmentId == id))
                return new("EnrollmentProgress", "Ghi danh đã có lịch sử tiến độ đào tạo.");
            if (await db.V3LicenseEvents.AnyAsync(x => x.EnrollmentId == id))
                return new("EnrollmentLicenseEvents", "Ghi danh đã có lịch sử xử lý giấy phép.");
            if (await db.V3Handovers.AnyAsync(x => x.EnrollmentId == id))
                return new("EnrollmentHandoverEvents", "Ghi danh đã có lịch sử bàn giao đối tác.");
        }
        return null;
    }

    private static ArchiveBlock? ActivityArchiveBlock(string? sourceKey, bool done, bool replaced)
    {
        if (sourceKey != null) return new("WorkGenerated", "Công việc do hệ thống tạo để theo dõi nghiệp vụ; không thể đưa vào thùng rác.");
        if (done) return new("WorkClosed", "Công việc đã kết thúc. Kết quả và lịch sử cần được giữ lại.");
        if (replaced) return new("WorkReplaced", "Công việc đã có bản thay thế. Hệ thống giữ liên kết giữa hai bản.");
        return null;
    }

    private static void RequireArchivable(ArchiveBlock? block)
    {
        if (block != null) Need(false, block.Message);
    }

    private static async Task<IResult> ChangeArchive(string scope, int id, ArchiveInput input, AppDb db, ClaimsPrincipal u, bool restore)
    {
        var admin = IsAdmin(u);
        if (scope is not ("Lead" or "Enrollment" or "Activity")) return Results.NotFound();
        if (restore && !admin) return Results.Forbid();
        await using var tx = await db.Database.BeginTransactionAsync();
        var actor = Actor(u);
        var recordId = id.ToString();
        var archiveAction = await db.AuditLogs.Where(a => a.Entity == scope && a.RecordId == recordId
            && (a.Action == AppDb.ArchiveAction || a.Action == AppDb.RestoreAction))
            .OrderByDescending(a => a.Id).Select(a => a.Action).FirstOrDefaultAsync();
        if ((archiveAction == AppDb.ArchiveAction) != restore) return Results.NotFound();

        if (scope == "Lead")
        {
            var query = restore ? db.Leads.IgnoreQueryFilters() : Leads(db,u);
            var row = await query.SingleOrDefaultAsync(x => x.Id == id);
            if (row == null || !admin && !await CreatedByAdvisor(db,scope,id,u)) return Results.NotFound();
            Version(row.Version,input.Version);
            if (!restore) RequireArchivable(await LeadArchiveBlock(db, row));
            row.Version = Guid.NewGuid();
        }
        else if (scope == "Enrollment")
        {
            var query = restore ? db.Enrollments.IgnoreQueryFilters() : Enrollments(db,u);
            var row = await query.SingleOrDefaultAsync(x => x.Id == id);
            if (row == null || !admin && !await CreatedByAdvisor(db,scope,id,u)) return Results.NotFound();
            Version(row.Version,input.Version);
            if (!restore) RequireArchivable(await EnrollmentArchiveBlock(db, row));
            row.Version = Guid.NewGuid();
        }
        else
        {
            var query = restore ? db.Activities.IgnoreQueryFilters() : DKHLX.Web.Services.Workflows.Visible(db,u);
            var row = await query.SingleOrDefaultAsync(x => x.Id == id);
            if (row == null || !admin && (string.IsNullOrEmpty(row.CreatedBy) || row.CreatedBy != actor))
                return Results.NotFound();
            Version(row.Version,input.Version);
            if (restore)
            {
                Need(row.LeadId == null || await db.Leads.AnyAsync(x => x.Id == row.LeadId),
                    "Khôi phục Lead liên quan trước.");
                Need(row.EnrollmentId == null || await db.Enrollments.AnyAsync(x => x.Id == row.EnrollmentId),
                    "Khôi phục ghi danh liên quan trước.");
            }
            else RequireArchivable(ActivityArchiveBlock(row.SourceKey, row.Done, row.SourceKey == null && !row.Done &&
                await db.Activities.IgnoreQueryFilters().AnyAsync(x => x.PreviousActivityId == id)));
            row.Version = Guid.NewGuid();
        }
        db.AuditLogs.Add(new AuditLog { Entity = scope, RecordId = recordId, ActorId = actor,
            Action = restore ? AppDb.RestoreAction : AppDb.ArchiveAction, Detail = Required(input.Reason,300) });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok();
    }
}
