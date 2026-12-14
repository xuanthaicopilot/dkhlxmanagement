using System.Security.Claims;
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
    private const string Recruitment = "Recruitment", Documents = "Documents";
    private const string Operations = "Operations", Finance = "Finance", Exams = "Exams", Reporting = "Reporting";

    internal static void MapV3(this WebApplication app)
    {
        var api = app.MapGroup("/api/v3").RequireAuthorization();
        api.MapGet("/features", (ClaimsPrincipal user, V3Features features) =>
            new { modules = V3Features.Modules.Where(m => features.Enabled(m) && CanUse(user, m)) });
        api.MapGet("/services", async (V3Features features, AppDb db, ClaimsPrincipal user) =>
            features.Available && (Staff(user) || HasFinance(user))
                ? Results.Ok(await db.V3Services.AsNoTracking().OrderBy(x => x.Name).ToListAsync())
                : Results.NotFound());
        api.MapGet("/audit", async (AppDb db, V3Features features, int? page, int? size, string? scope, int? recordId) =>
        {
            if (!features.Available) return Results.NotFound();
            var (p, s) = Paging(page, size);
            var query = db.V3Audit.AsNoTracking().Where(a => (scope == null || a.Scope == scope)
                && (recordId == null || a.RecordId == recordId));
            return Results.Ok(new { page = p, size = s, total = await query.CountAsync(),
                rows = await query.OrderByDescending(a => a.Id).Skip((p - 1) * s).Take(s).ToListAsync() });
        }).RequireAuthorization(p => p.RequireRole(Roles.Admin));
        MapRecruitment(api);
        MapDocuments(api);
        MapV3Operations(api);
        MapV3Finance(api);
        MapWorkflows(api);
        MapExams(api);
        MapReporting(api);
    }

    private static bool Staff(ClaimsPrincipal u) => u.IsInRole(Roles.Admin) || u.IsInRole(Roles.Advisor) || u.IsInRole(Roles.Coordinator);
    private static bool HasFinance(ClaimsPrincipal u) => u.IsInRole(Roles.Admin) || u.IsInRole(Roles.Finance);
    private static bool CanUse(ClaimsPrincipal user, string module) => module switch
    {
        Recruitment => Staff(user) || HasFinance(user) || user.IsInRole(Roles.Student) || user.IsInRole(Roles.Partner),
        Documents => Staff(user) || user.IsInRole(Roles.Student) || user.IsInRole(Roles.Partner),
        Operations or Exams => Staff(user) || user.IsInRole(Roles.Student) || user.IsInRole(Roles.Partner),
        Finance => HasFinance(user) || user.IsInRole(Roles.Student),
        Reporting => Staff(user) || HasFinance(user),
        _ => false
    };

    private static IQueryable<Enrollment> ScopeEnrollments(AppDb db, ClaimsPrincipal u)
    {
        if (u.IsInRole(Roles.Student) || u.IsInRole(Roles.Partner))
        {
            var user = db.Users.Where(x => x.Id == UserId(u) && !x.Disabled);
            return u.IsInRole(Roles.Student)
                ? db.Enrollments.Where(e => user.Any(a => a.ContactId == e.ContactId))
                : db.Enrollments.Where(e => e.PartnerId != null && user.Any(a => a.PartnerId == e.PartnerId)
                    && e.Partner!.Active && e.HandoverStatus == "Accepted" && e.Status != "Cancelled"
                    && e.Contact.ConsentAt != null && e.Contact.ConsentEvidence.Trim() != "");
        }
        return Staff(u) || HasFinance(u) ? Enrollments(db, u) : db.Enrollments.Where(_ => false);
    }

    private static IQueryable<Lead> ScopeLeads(AppDb db, ClaimsPrincipal u) =>
        u.IsInRole(Roles.Admin) || u.IsInRole(Roles.Advisor) ? Leads(db, u) : db.Leads.Where(_ => false);

    private static void Log(AppDb db, HttpContext context, string action, string scope, int id) =>
        db.V3Audit.Add(new()
        {
            Action = action, Scope = scope, RecordId = id,
            ActorId = UserId(context.User), TraceId = context.TraceIdentifier
        });

    private static bool CanEditDocuments(ClaimsPrincipal user) => user.IsInRole(Roles.Admin) || user.IsInRole(Roles.Coordinator);

    internal static string EvidenceReference(string? input)
    {
        var value = Required(input, 80);
        Need(Regex.IsMatch(value, @"^[A-Za-z][A-Za-z0-9-]{1,30}:[A-Za-z0-9_-]{2,48}$")
            && !Regex.IsMatch(value, @"[0-9]{9,}"), "Dùng mã tham chiếu nội bộ dạng HS:ABC-123.");
        return value;
    }
}
