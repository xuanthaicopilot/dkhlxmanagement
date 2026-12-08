using System.Globalization;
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
    private sealed record ReportFilter(DateOnly From, DateOnly To, string? Source, string? Service,
        string? Owner, int? PartnerId, int? CourseId);
    private sealed record ReportExport(DateOnly From, DateOnly To, string? Source, string? Service,
        string? Owner, int? PartnerId, int? CourseId, string ReasonRef);
    private sealed class CohortRow
    {
        public string Source { get; init; } = "";
        public string Service { get; init; } = "";
        public int Leads { get; init; }
        public int Converted { get; init; }
    }
    private sealed record FinanceBucket(string Kind, string Recipient, long Amount, int Transactions);

    private static void MapReporting(RouteGroupBuilder api)
    {
        api.MapGet("/reports/cohort", async (DateOnly from, DateOnly to, string? source, string? service, string? owner,
            int? partnerId, int? courseId, string? sort, int? page, int? size, AppDb db, HttpContext ctx, V3Features f) =>
        {
            if (!f.Available || !CanUse(ctx.User, Reporting)) return Results.NotFound();
            var filter = new ReportFilter(from, to, source, service, owner, partnerId, courseId);
            var (rangeStart, rangeEnd) = ReportRange(filter);
            var enrollments = ReportEnrollments(db, ctx.User, filter);
            var cohort = CohortRows(db, ctx.User, filter, enrollments, rangeStart, rangeEnd);
            var ordered = sort switch
            {
                null or "leads" => cohort.OrderByDescending(x => x.Leads).ThenBy(x => x.Source).ThenBy(x => x.Service),
                "converted" => cohort.OrderByDescending(x => x.Converted).ThenBy(x => x.Source).ThenBy(x => x.Service),
                "source" => cohort.OrderBy(x => x.Source).ThenBy(x => x.Service),
                _ => throw new RuleException("Cách sắp xếp không hợp lệ.")
            };
            var now = DateTime.UtcNow;
            var created = enrollments.Where(e => e.CreatedAt >= rangeStart && e.CreatedAt < rangeEnd);
            var payments = HasFinance(ctx.User) ? await FinanceBuckets(db, enrollments, rangeStart, rangeEnd) : null;
            var leadRows = await cohort.Select(x => new { x.Leads, x.Converted }).ToListAsync();
            var (p, s) = Paging(page, size);
            var verified = db.V3ExamResults.Where(x => x.At >= rangeStart && x.At < rangeEnd && x.EvidenceRef != null
                && !db.V3ExamResults.Any(r => r.SupersedesId == x.Id) && (x.Outcome == "Passed" || x.Outcome == "Failed")
                && db.ExamAttempts.Any(a => a.Id == x.AttemptId && enrollments.Any(e => e.Id == a.EnrollmentId)));
            return Results.Ok(new
            {
                definition = "cohort-v1", timezone = "Asia/Ho_Chi_Minh", asOf = now, filter, page = p, size = s,
                total = leadRows.Count, rows = await ordered.Skip((p - 1) * s).Take(s).ToListAsync(),
                leads = leadRows.Sum(x => x.Leads), converted = leadRows.Sum(x => x.Converted),
                enrolled = await created.CountAsync(), cancelled = await created.CountAsync(x => x.Status == "Cancelled"),
                activeNow = await enrollments.CountAsync(x => x.Status == "Active"),
                verifiedPassed = await verified.CountAsync(x => x.Outcome == "Passed"), verifiedAttended = await verified.CountAsync(),
                payments
            });
        });
        api.MapPost("/reports/cohort/export", async (ReportExport i, AppDb db, HttpContext ctx, V3Features f) =>
        {
            if (!f.Enabled(Reporting)) return Results.NotFound();
            EvidenceReference(i.ReasonRef);
            var filter = new ReportFilter(i.From, i.To, i.Source, i.Service, i.Owner, i.PartnerId, i.CourseId);
            var (from, to) = ReportRange(filter);
            var rows = await CohortRows(db, ctx.User, filter, ReportEnrollments(db, ctx.User, filter), from, to)
                .OrderBy(x => x.Source).ThenBy(x => x.Service).Take(20001).ToListAsync();
            Need(rows.Count <= 20000, "Tệp quá lớn. Hãy thu hẹp khoảng lọc.");
            Log(db, ctx, "Export", "CohortReport", 0);
            await db.SaveChangesAsync();
            return Csv("dkhlx-cohort-v3.csv", ["Định nghĩa", "Từ ngày", "Đến trước ngày", "Nguồn", "Dịch vụ", "Lead", "Đã ghi danh"],
                rows.Select(x => new[] { "cohort-v1", i.From.ToString("yyyy-MM-dd"), i.To.ToString("yyyy-MM-dd"), MaskTimeline(x.Source), MaskTimeline(x.Service),
                    x.Leads.ToString(CultureInfo.InvariantCulture), x.Converted.ToString(CultureInfo.InvariantCulture) }));
        }).RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Advisor, Roles.Coordinator, Roles.Finance));
    }

    private static (DateTime From, DateTime To) ReportRange(ReportFilter f)
    {
        Need(f.From.Year >= 2000 && f.From < f.To && f.To.DayNumber - f.From.DayNumber <= 366, "Khoảng báo cáo phải từ 1 đến 366 ngày.");
        Text(f.Service, 80);
        Text(f.Source, 80);
        Text(f.Owner, 80);
        return (StartInVietnam(f.From), StartInVietnam(f.To));
    }

    private static IQueryable<Enrollment> ReportEnrollments(AppDb db, ClaimsPrincipal user, ReportFilter f) =>
        ScopeEnrollments(db, user).Where(e => (f.Service == null || f.Service == e.Service) && (f.Owner == null || f.Owner == e.OwnerId)
            && (f.PartnerId == null || f.PartnerId == e.PartnerId) && (f.CourseId == null || f.CourseId == e.CourseId)
            && (f.Source == null || db.Leads.Any(l => l.Id == e.LeadId && l.Source == f.Source)));

    private static IQueryable<CohortRow> CohortRows(AppDb db, ClaimsPrincipal user, ReportFilter f,
        IQueryable<Enrollment> enrollments, DateTime from, DateTime to)
    {
        var leads = ScopeLeads(db, user).Where(l => l.CreatedAt >= from && l.CreatedAt < to
            && (f.Source == null || f.Source == l.Source) && (f.Service == null || f.Service == l.Service)
            && (f.Owner == null || f.Owner == l.OwnerId));
        if (f.PartnerId != null || f.CourseId != null)
            leads = leads.Where(l => enrollments.Any(e => e.LeadId == l.Id));
        var projected = leads.Select(l => new { l.Source, l.Service,
            converted = enrollments.Any(e => e.LeadId == l.Id && e.CreatedAt < to) ? 1 : 0 });
        return projected.GroupBy(x => new { x.Source, x.Service })
            .Select(g => new CohortRow { Source = g.Key.Source, Service = g.Key.Service, Leads = g.Count(), Converted = g.Sum(x => x.converted) });
    }

    private static Task<List<FinanceBucket>> FinanceBuckets(AppDb db, IQueryable<Enrollment> enrollments, DateTime from, DateTime to) =>
        db.Payments.Where(p => p.PaidAt >= from && p.PaidAt < to && enrollments.Any(e => e.Id == p.EnrollmentId))
            .GroupBy(p => new { p.Kind, p.Recipient }).OrderBy(g => g.Key.Kind).ThenBy(g => g.Key.Recipient)
            .Select(g => new FinanceBucket(g.Key.Kind, g.Key.Recipient, g.Sum(p => p.Amount), g.Count())).ToListAsync();
}
