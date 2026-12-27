using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal static partial class V3
{
    private static string WorkspacePhone(string phone, bool full) =>
        full || phone.Length == 0 ? phone : phone.Length > 3 ? "•••••••" + phone[^3..] : "•••";

    // A person is counted once by its stored ContactId, never by matching name or phone.
    // These queries are scoped before filtering/paging/aggregating; archived records stay hidden.
    private static void MapStudentWorkspace(RouteGroupBuilder api)
    {
        api.MapGet("/student-workspace", async (V3Features features, AppDb db, ClaimsPrincipal user, string? q,
            string? service, string? status, string? docs, int? partnerId, string? sort, int? page, int? size) =>
        {
            if (!features.Enabled(Recruitment) || !CanUse(user, Recruitment)) return Results.NotFound();
            var (p, s) = Management.Paging(page, size);
            var all = ScopeEnrollments(db, user).AsNoTracking();
            var leads = ScopeLeads(db, user);
            var matched = all;
            var financeOnly = user.IsInRole(Roles.Finance);
            var showPhone = Staff(user);
            var search = Text(q, 100);
            var codeText = search.StartsWith("HV-", StringComparison.OrdinalIgnoreCase) ? search[3..] : "";
            var enrollmentCode = int.TryParse(codeText, out var eid) && eid > 0 ? eid : -1;
            var contactCode = int.TryParse(search.TrimStart('#'), out var cid) && cid > 0 ? cid : -1;
            if (search != "")
            {
                var key = SqliteSearch.Fold(search);
                var phone = showPhone && !search.StartsWith('#') ? SqliteSearch.PhoneOrNull(search) : null;
                matched = matched.Where(e => e.ContactId == contactCode || e.Id == enrollmentCode
                    || (!financeOnly && key != "" && (SqliteSearch.Fold(e.Contact.Name).Contains(key)
                        || SqliteSearch.Fold(e.Service).Contains(key)))
                    || (phone != null && e.Contact.Phone == phone));
            }
            if (!string.IsNullOrWhiteSpace(status)) matched = matched.Where(e => e.Status == status);
            if (partnerId.HasValue) matched = matched.Where(e => e.PartnerId == partnerId);
            if (!string.IsNullOrWhiteSpace(service))
            {
                if (features.StudentFinance && service is "Cấp mất GPLX" or "Cấp đổi GPLX")
                {
                    var lost = db.EnrollmentDeals.Where(d => d.Procedure == "Lost").Select(d => d.EnrollmentId);
                    matched = service == "Cấp mất GPLX"
                        ? matched.Where(e => e.Service == service || e.Service == "Cấp đổi GPLX" && lost.Contains(e.Id))
                        : matched.Where(e => e.Service == service && !lost.Contains(e.Id));
                }
                else matched = matched.Where(e => e.Service == service);
            }
            if (!financeOnly)
            {
                if (docs == "missing") matched = matched.Where(e => db.Documents.Any(d => d.EnrollmentId == e.Id && d.Required && !d.Complete));
                if (docs == "ready") matched = matched.Where(e => db.Documents.Any(d => d.EnrollmentId == e.Id && d.Required)
                    && !db.Documents.Any(d => d.EnrollmentId == e.Id && d.Required && !d.Complete));
            }
            var contacts = db.Contacts.AsNoTracking().Where(c => matched.Any(e => e.ContactId == c.Id));
            var ordered = sort switch
            {
                "oldest" => contacts.OrderBy(c => c.Id),
                "name" when !financeOnly => contacts.OrderBy(c => c.Name).ThenBy(c => c.Id),
                "progress" when !financeOnly => contacts.OrderByDescending(c =>
                    matched.Where(e => e.ContactId == c.Id).Sum(e => e.Steps.Count(t => t.Status == "Done" || t.Status == "Skipped")))
                    .ThenByDescending(c => c.Id),
                _ => contacts.OrderByDescending(c => c.Id)
            };
            var people = await ordered.Skip((p - 1) * s).Take(s).Select(c => new
            {
                c.Id, name = financeOnly ? null : c.Name, phone = showPhone ? c.Phone : "",
                enrollments = all.Count(e => e.ContactId == c.Id),
                matchedEnrollments = matched.Count(e => e.ContactId == c.Id),
                active = all.Count(e => e.ContactId == c.Id && e.Status == "Active"),
                pending = all.Count(e => e.ContactId == c.Id && e.Status == "Pending"),
                leads = leads.Count(l => l.ContactId == c.Id),
            }).ToListAsync();
            var ids = people.Select(c => c.Id).ToArray();
            var pageRows = await all.Where(e => ids.Contains(e.ContactId)).Select(e => new
                { e.Id, e.ContactId, e.Service, e.Status }).ToListAsync();
            var labels = await Management.ServiceLabels(db, features, pageRows.Select(r => r.Id));
            var grouped = pageRows.ToLookup(e => e.ContactId);
            return Results.Ok(new
            {
                page = p, size = s, total = await contacts.CountAsync(),
                enrollmentTotal = await matched.CountAsync(),
                rows = people.Select(c => new
                {
                    c.Id, c.name, phone = WorkspacePhone(c.phone, user.IsInRole(Roles.Admin)), c.enrollments, c.matchedEnrollments,
                    c.active, c.pending, c.leads,
                    services = grouped[c.Id].Select(e => labels.GetValueOrDefault(e.Id)?.Label(e.Service) ?? e.Service).Distinct(),
                    stage = c.active > 0 ? "Active" : c.pending > 0 ? "Pending" : "History"
                })
            });
        });

        api.MapGet("/student-workspace/{id:int}", async (int id, V3Features features, AppDb db, HttpContext ctx) =>
        {
            var user = ctx.User;
            if (!features.Enabled(Recruitment) || !CanUse(user, Recruitment)) return Results.NotFound();
            var leads = ScopeLeads(db, user).Where(l => l.ContactId == id);
            var scope = ScopeEnrollments(db, user).Where(e => e.ContactId == id);
            var contact = await db.Contacts.Where(c => c.Id == id && (scope.Any() || leads.Any()))
                .Select(c => new { c.Id, c.Name, c.Phone, c.ConsentAt }).SingleOrDefaultAsync();
            if (contact == null) return Results.NotFound();
            var fees = HasFinance(user) || user.IsInRole(Roles.Student);
            var financeOnly = user.IsInRole(Roles.Finance);
            var history = await Management.ServiceHistory(db, features, scope);
            var rows = await scope.OrderByDescending(e => e.CreatedAt).ThenByDescending(e => e.Id)
                .Select(e => new
                {
                    e.Id, e.Service, e.Status, e.CreatedAt,
                    completedSteps = financeOnly ? (int?)null : e.Steps.Count(t => t.Status == "Done" || t.Status == "Skipped"),
                    totalSteps = financeOnly ? (int?)null : e.Steps.Count(),
                    agreed = fees ? (long?)(e.TuitionAgreed + db.V3ReceivableChanges.Where(c => c.EnrollmentId == e.Id).Sum(c => c.Amount)) : null,
                    paid = fees ? (long?)db.Payments.Where(t => t.EnrollmentId == e.Id
                        && (t.Kind == "TuitionReceipt" || t.Kind == "TuitionRefund"))
                        .Sum(t => t.Kind == "TuitionReceipt" ? t.Amount : -t.Amount) : null
                }).ToListAsync();
            var serviceLabels = history.Where(h => !h.IsAddon).ToDictionary(h => h.EnrollmentId, h => h.ServiceLabel);
            var open = rows.Where(r => r.Status != "Cancelled").ToArray();
            var aggregate = fees ? new
            {
                agreed = open.Sum(r => r.agreed ?? 0),
                net = rows.Sum(r => r.paid ?? 0),
                outstanding = open.Sum(r => Math.Max(0, (r.agreed ?? 0) - (r.paid ?? 0))),
                overpaid = open.Sum(r => Math.Max(0, (r.paid ?? 0) - (r.agreed ?? 0)))
            } : null;
            var needs = await leads.OrderByDescending(l => l.Id)
                .Select(l => new { l.Id, l.Service, l.Status, l.Source, l.FollowUpAt }).ToListAsync();
            Log(db, ctx, "Read", "Student360", id);
            await db.SaveChangesAsync();
            return Results.Ok(new
            {
                contact.Id, name = financeOnly ? null : contact.Name,
                phone = Staff(user) ? WorkspacePhone(contact.Phone, user.IsInRole(Roles.Admin) || user.IsInRole(Roles.Advisor)) : null,
                enrollmentTotal = rows.Count, leadTotal = needs.Count, serviceHistory = history, money = aggregate,
                enrollments = rows.Select(r => new { r.Id, service = serviceLabels.GetValueOrDefault(r.Id) ?? r.Service, r.Status,
                    r.CreatedAt, r.completedSteps, r.totalSteps }),
                leads = needs
            });
        });
    }
}
