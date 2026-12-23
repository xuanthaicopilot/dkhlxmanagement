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
    private sealed record ChecklistItem(string Code, string Title, bool Required);
    private sealed record PublishChecklist(string ServiceCode, string PolicyRef, DateTimeOffset EffectiveAt, ChecklistItem[] Items, int? ExpectedRevision = null);
    private sealed record DocumentChange(string Status, Guid? Version, DateOnly? ExpiresOn, string? EvidenceRef, string? Reason);
    private static readonly string[] DocumentStates = ["Missing", "Received", "Verified", "Rejected", "Expired", "NotApplicable"];
    private static DateOnly VietnamToday => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(7));

    private static void MapDocuments(RouteGroupBuilder api)
    {
        api.MapGet("/document-templates", async (V3Features features, AppDb db, string? service, int? page, int? size, bool? oldest) =>
        {
            if (!features.Available) return Results.NotFound();
            var (p, s) = Paging(page, size);
            var query = db.V3DocumentTemplates.AsNoTracking().Where(t => service == null || t.ServiceCode == service);
            var ordered = oldest == true ? query.OrderBy(t => t.Id) : query.OrderByDescending(t => t.Id);
            var rows = await ordered.Skip((p - 1) * s).Take(s).ToListAsync();
            return Results.Ok(new { page = p, size = s, total = await query.CountAsync(), rows = rows.Select(t => new
                { t.Id, t.ServiceCode, t.Revision, t.PolicyRef, t.EffectiveAt, t.PublishedAt, appliesForNew=features.Enabled(Documents) || t.PublishedBy!="system", items = Items(t) }) });
        }).RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Coordinator));
        api.MapPost("/document-templates", async (PublishChecklist input, V3Features features, AppDb db, HttpContext ctx) =>
        {
            if (!features.Available) return Results.NotFound();
            Need(input.Items is { Length: > 0 and <= 30 }, "Checklist cần từ 1 đến 30 mục.");
            var items = input.Items!.Select(item =>
            {
                Need(item != null, "Mục checklist không hợp lệ.");
                var code = Required(item!.Code, 40);
                Need(Regex.IsMatch(code, "^[a-z][a-z0-9_-]{1,39}$"), "Mã mục checklist không hợp lệ.");
                return new ChecklistItem(code, Required(item.Title, 140), item.Required);
            }).ToArray();
            Need(items.Select(i => i.Code).Distinct().Count() == items.Length, "Mã mục checklist bị trùng.");
            var service = Required(input.ServiceCode, 40);
            var effectiveAt = input.EffectiveAt.UtcDateTime;
            Need(effectiveAt >= DateTime.UtcNow.AddMinutes(-5), "Chọn giờ hiệu lực hiện tại hoặc tương lai.");
            await using var tx = await db.Database.BeginTransactionAsync();
            if (!await db.V3Services.AnyAsync(s => s.Code == service && s.Active)) return Results.NotFound();
            var prior = await db.V3DocumentTemplates.Where(t => t.ServiceCode == service).OrderByDescending(t => t.Revision).FirstOrDefaultAsync();
            if (input.ExpectedRevision.HasValue && (prior?.Revision ?? 0)!=input.ExpectedRevision.Value)
                return Results.Conflict(new {error="Checklist vừa thay đổi. Tải lại bản mới nhất."});
            Need(prior == null || prior.EffectiveAt < effectiveAt, "Hiệu lực phải sau phiên bản đã công bố gần nhất.");
            var template = new V3DocumentTemplate
            {
                ServiceCode = service, Revision = (prior?.Revision ?? 0) + 1,
                EffectiveAt = effectiveAt, PolicyRef = EvidenceReference(input.PolicyRef), PublishedBy = UserId(ctx.User),
                PublishedAt = DateTime.UtcNow, Checklist = JsonSerializer.Serialize(items)
            };
            db.V3DocumentTemplates.Add(template);
            await db.SaveChangesAsync();
            Log(db, ctx, "Publish", "DocumentTemplate", template.Id);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { template.Id, template.Revision });
        }).RequireAuthorization(p => p.RequireRole(Roles.Admin));
        api.MapGet("/enrollments/{id:int}/documents", async (int id, AppDb db, V3Features features, HttpContext ctx,
            string? status, bool? required, bool? oldest, int? page, int? size) =>
        {
            if (!features.Available || !CanUse(ctx.User, Documents) ||
                !await ScopeEnrollments(db, ctx.User).AnyAsync(e => e.Id == id)) return Results.NotFound();
            var today = VietnamToday;
            var query = from doc in db.Documents
                        join state in db.V3DocumentStates on doc.Id equals state.DocumentId into metadata
                        from state in metadata.DefaultIfEmpty()
                        where doc.EnrollmentId == id && (required == null || doc.Required == required)
                        select new
                        {
                            doc.Id, doc.Code, doc.Title, doc.Required,
                            status = state == null ? doc.Complete ? "LegacyRecorded" : "Missing"
                                : state.Status == "Verified" && state.ExpiresOn < today ? "Expired" : state.Status,
                            templateId = state == null ? null : state.TemplateId,
                            expiresOn = state == null ? null : state.ExpiresOn,
                            verifiedAt = state == null ? null : state.VerifiedAt,
                            version = state == null ? (Guid?)null : state.Version
                        };
            if (status != null)
            {
                Choice(status, [..DocumentStates, "LegacyRecorded"]);
                query = query.Where(d => d.status == status);
            }
            var (p, s) = Paging(page, size);
            var ordered = oldest == true ? query.OrderBy(d => d.Id) : query.OrderByDescending(d => d.Id);
            var rows = await ordered.Skip((p - 1) * s).Take(s).ToListAsync();
            Log(db, ctx, "Read", "Documents", id);
            await db.SaveChangesAsync();
            return Results.Ok(new { page = p, size = s, total = await query.CountAsync(), rows });
        });
        api.MapPut("/enrollments/{id:int}/documents/{docId:int}", UpdateDocument);
    }

    private static async Task<IResult> UpdateDocument(int id, int docId, DocumentChange input, AppDb db,
        V3Features features, HttpContext ctx)
    {
        if (!features.Enabled(Documents)) return Results.NotFound();
        if (!CanEditDocuments(ctx.User)) return Results.Forbid();
        await using var tx = await db.Database.BeginTransactionAsync();
        var enrollment = await ScopeEnrollments(db, ctx.User).SingleOrDefaultAsync(e => e.Id == id && (e.Status == "Pending" || e.Status == "Active"));
        if (enrollment == null) return Results.NotFound();
        var doc = await db.Documents.SingleOrDefaultAsync(d => d.Id == docId && d.EnrollmentId == id);
        if (doc == null) return Results.NotFound();
        var state = await db.V3DocumentStates.FindAsync(docId);
        if (state?.Version != input.Version) return Results.Conflict();
        var status = Choice(input.Status, DocumentStates);
        Need(status != "NotApplicable" || !doc.Required, "Không thể bỏ qua giấy tờ bắt buộc.");
        Need(status != "Verified" || input.ExpiresOn == null || input.ExpiresOn >= VietnamToday, "Giấy tờ đã hết hạn.");
        var evidence = status == "Verified" ? EvidenceReference(input.EvidenceRef) : null;
        var reason = status is "Rejected" or "Expired" or "NotApplicable"
            ? Choice(input.Reason, ["Unreadable", "Incorrect", "Outdated", "NotRequired", "Other"]) : null;
        if (state == null)
        {
            state = new V3DocumentStatus { DocumentId = docId };
            db.V3DocumentStates.Add(state);
        }
        state.Status = status;
        state.ExpiresOn = status == "Verified" ? input.ExpiresOn : null;
        state.VerifiedAt = status == "Verified" ? DateTime.UtcNow : null;
        state.VerifiedBy = status == "Verified" ? UserId(ctx.User) : null;
        state.Version = Guid.NewGuid();
        state.EvidenceRef = evidence;
        state.Reason = reason;
        doc.Complete = status is "Verified" or "NotApplicable";
        doc.CompletedAt = doc.Complete ? state.VerifiedAt : null;
        Log(db, ctx, status, "Document", docId);
        await db.SaveChangesAsync();
        await Management.SyncDocuments(db, enrollment, UserId(ctx.User));
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { state.Status, state.Version });
    }

    internal static async Task<bool> SnapshotDocuments(AppDb db, Enrollment enrollment, V3Features features, DateTime? asOf = null)
    {
        if (!features.Available) return false;
        var managed = features.Enabled(Documents);
        var effectiveAt = asOf ?? enrollment.CreatedAt;
        var template = await db.V3DocumentTemplates.Where(t => t.EffectiveAt <= effectiveAt && (managed || t.PublishedBy != "system")
            && db.V3Services.Any(s => s.Code == t.ServiceCode && s.LegacyCode == enrollment.Service && s.Active))
            .OrderByDescending(t => t.EffectiveAt).FirstOrDefaultAsync();
        if (template == null) return false;
        var rows = Items(template).Select(item => new DocumentCheck { EnrollmentId = enrollment.Id,
            Code = item.Code, Title = item.Title, Required = item.Required }).ToArray();
        db.Documents.AddRange(rows);
        await db.SaveChangesAsync();
        if (managed) db.V3DocumentStates.AddRange(rows.Select(doc => new V3DocumentStatus { DocumentId = doc.Id, TemplateId = template.Id }));
        else Audit(db, template.PublishedBy, "Snapshot", "ServiceDocumentChecklist", enrollment.Id);
        return true;
    }

    internal static async Task<bool> SchemaAvailable(AppDb db) =>
        await db.Schema.AnyAsync(s => s.Id == 1 && s.Version == SchemaInfo.CurrentVersion);

    private static ChecklistItem[] Items(V3DocumentTemplate template) =>
        JsonSerializer.Deserialize<ChecklistItem[]>(template.Checklist)!;
}
