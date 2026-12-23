using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private const string JourneyDefaultEntity = "ServiceJourneyDefault";
    private sealed record DefaultJourneyInput(int ExpectedDefaultId);

    private static async Task<(List<JourneyTemplate> Rows, HashSet<int> Available, Dictionary<string,int> Defaults)>
        JourneyCatalog(AppDb db, V3Features features)
    {
        var rows = await db.Templates.AsNoTracking().Include(t => t.Steps)
            .OrderBy(t => t.Service).ThenByDescending(t => t.Version).ThenBy(t => t.Id).ToListAsync();
        var now = DateTime.UtcNow;
        var rules = features.Available ? await db.V3Journeys.AsNoTracking().ToListAsync() : [];
        var upcoming = rules.Where(x => !features.Enabled("Operations") || x.State != "Published" || x.EffectiveAt > now)
            .Select(x => x.TemplateId).ToHashSet();
        var available = rows.Where(x => x.Active && !upcoming.Contains(x.Id)).Select(x => x.Id).ToHashSet();
        var managed = rules.Select(x => x.TemplateId).ToHashSet();
        foreach (var older in rows.Where(t => t.PreviousId.HasValue && managed.Contains(t.Id) && available.Contains(t.Id))
                     .Select(t => t.PreviousId!.Value).ToArray()) available.Remove(older);
        var events = await db.AuditLogs.AsNoTracking().Where(x => x.Entity == JourneyDefaultEntity && x.Action == "SetDefault")
            .OrderByDescending(x => x.Id).Select(x => new { x.RecordId, x.Detail }).ToListAsync();
        var requested = events.GroupBy(x => x.RecordId).ToDictionary(x => x.Key, x => x.First().Detail);
        var defaults = new Dictionary<string,int>();
        foreach (var group in rows.Where(x => available.Contains(x.Id)).GroupBy(x => x.Service))
        {
            var fallback = group.First();
            var chosen = requested.TryGetValue(group.Key, out var pinned) && int.TryParse(pinned, out var id)
                ? group.FirstOrDefault(t => t.Id == id)
                : null;
            defaults[group.Key] = (chosen ?? fallback).Id;
        }
        return (rows,available,defaults);
    }

    private sealed record RepairJourneyInput(Guid Version, string? Reason);
    internal static bool JourneyFulfillment(string title)
    {
        var name=title.Trim();
        return !name.StartsWith("Tiếp nhận",StringComparison.OrdinalIgnoreCase)
            && !name.StartsWith("Kiểm tra",StringComparison.OrdinalIgnoreCase)
            && !name.StartsWith("Xác minh thông tin",StringComparison.OrdinalIgnoreCase)
            && !name.Equals("Ghi danh",StringComparison.OrdinalIgnoreCase);
    }

    private static async Task<IResult> RepairEnrollmentJourney(int id, RepairJourneyInput input, AppDb db,
        V3Features features, ClaimsPrincipal user)
    {
        await using var tx=await db.Database.BeginTransactionAsync();
        var row=await db.Enrollments.Include(e=>e.JourneyTemplate).Include(e=>e.Steps).SingleOrDefaultAsync(e=>e.Id==id);
        if (row==null) return Results.NotFound();
        Version(row.Version,input.Version);
        var reason=Required(input.Reason,300);
        Need(row.Service != row.JourneyTemplate.Service, "Hồ sơ đã dùng mẫu đúng dịch vụ; không tự thay lịch sử.");
        const string blocked="Hồ sơ đã có tiến độ, giấy tờ hoặc nghiệp vụ liên quan; giữ lịch sử và không tự đổi mẫu.";
        Need(row.Status=="Pending" && row.CourseId==null && row.RequestedCourseId==null && row.HandoverStatus=="NotSent"
            && row.LeaveUntil==null && row.Steps.All(s=>s.Status=="Pending" && s.CompletedAt==null && s.Notes=="")
            && !await db.Attendance.AnyAsync(x=>x.EnrollmentId==id)
            && !await db.ExamAttempts.AnyAsync(x=>x.EnrollmentId==id)
            && !await db.Licenses.AnyAsync(x=>x.EnrollmentId==id),blocked);
        var docs=await db.Documents.Where(d=>d.EnrollmentId==id).ToListAsync();
        Need(docs.All(d=>!d.Complete && d.CompletedAt==null && !string.IsNullOrWhiteSpace(d.Code)),blocked);
        var docIds=docs.Select(d=>d.Id).ToArray();
        var docAuditIds=docIds.Select(x=>x.ToString()).ToArray();
        var stepAuditIds=row.Steps.Select(s=>s.Id.ToString()).ToArray();
        Need(!await db.AuditLogs.AnyAsync(x=>(x.Entity=="DocumentCheck"&&docAuditIds.Contains(x.RecordId))
            || (x.Entity=="StudentStep"&&stepAuditIds.Contains(x.RecordId))),blocked);
        if (features.Available)
        {
            var states=await db.V3DocumentStates.Where(d=>docIds.Contains(d.DocumentId)).ToListAsync();
            Need(states.All(s=>s.Status=="Missing" && s.VerifiedAt==null && s.ExpiresOn==null
                    && s.Reason==null && s.EvidenceRef==null && s.VerifiedBy==null)
                && !await db.V3Audit.AnyAsync(x=>x.Scope=="Document"&&docIds.Contains(x.RecordId))
                && !await db.V3StepChanges.AnyAsync(s=>s.EnrollmentId==id)
                && !await db.V3CourseWaitlist.AnyAsync(s=>s.EnrollmentId==id)
                && !await db.V3Progress.AnyAsync(s=>s.EnrollmentId==id)
                && !await db.V3LicenseEvents.AnyAsync(s=>s.EnrollmentId==id)
                && !await db.V3Handovers.AnyAsync(s=>s.EnrollmentId==id),blocked);
            db.V3DocumentStates.RemoveRange(states);
        }
        var (templates,_,defaults)=await JourneyCatalog(db,features);
        var target=templates.SingleOrDefault(t=>t.Id==defaults.GetValueOrDefault(row.Service));
        Need(target!=null,"Dịch vụ này chưa có mẫu mặc định hiệu lực.");
        target=await V3.EffectiveTemplate(db,target!,features);
        var previous = new { row.JourneyTemplateId, steps=row.Steps.OrderBy(s=>s.Position).Select(s=>new {s.Id,s.Title,s.DueAt}).ToArray(),
            documents=docs.Select(d=>new {d.Id,d.Code,d.Title,d.Required}).ToArray() };
        db.StudentSteps.RemoveRange(row.Steps);
        db.Documents.RemoveRange(docs);
        row.JourneyTemplate = (await db.Templates.FindAsync(target.Id))!;
        row.JourneyTemplateId=target.Id;
        row.Steps=target.Steps.OrderBy(s=>s.Position).Select(s=>new StudentStep { Title=s.Title, Position=s.Position,
            DueAt=s.DueDays is int days?Now.AddDays(days):null }).ToList();
        row.Version=Guid.NewGuid();
        await V3.SetStepDueDates(db,row,features);
        AuditChange(db,user,"EnrollmentJourneyRepair",id,previous,new { row.JourneyTemplateId, reason });
        await db.SaveChangesAsync();
        if (!await V3.SnapshotDocuments(db,row,features,Now)) await AddStandardDocuments(db,row);
        await db.SaveChangesAsync();
        await SyncDocuments(db,row,UserId(user));
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new {row.JourneyTemplateId,row.Version});
    }

    private static async Task<IResult> ListJourneyTemplates(AppDb db, V3Features features)
    {
        var (rows, available, defaults) = await JourneyCatalog(db, features);
        return Results.Ok(rows.Select(t => new { t.Id,t.Name,t.Service,t.Version,t.Active,t.PreviousId,
            available=available.Contains(t.Id), isDefault=defaults.GetValueOrDefault(t.Service)==t.Id,
            steps=t.Steps.OrderBy(s=>s.Position).Select(s=>new{s.Title,s.Position,s.DueDays}) }));
    }

    private static async Task<IResult> SetJourneyDefault(int id, DefaultJourneyInput input, AppDb db,
        V3Features features, ClaimsPrincipal user)
    {
        await using var tx=await db.Database.BeginTransactionAsync();
        var (rows, available, defaults) = await JourneyCatalog(db, features);
        var row=rows.SingleOrDefault(t=>t.Id==id);
        if(row==null || !available.Contains(id))return Results.NotFound();
        if(defaults.GetValueOrDefault(row.Service)!=input.ExpectedDefaultId)
            return Results.Conflict(new {error="Mẫu mặc định vừa thay đổi. Tải lại danh sách."});
        if (input.ExpectedDefaultId != id)
        {
            db.AuditLogs.Add(new AuditLog { ActorId=UserId(user), Entity=JourneyDefaultEntity,
                Action="SetDefault", RecordId=row.Service, Detail=id.ToString(System.Globalization.CultureInfo.InvariantCulture) });
            await db.SaveChangesAsync();
        }
        await tx.CommitAsync();
        return Results.Ok();
    }
}
