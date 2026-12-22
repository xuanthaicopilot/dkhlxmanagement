using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Data.Sqlite;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private const int RevenueRowLimit = 10000;
    private const string UnassignedOwner = "unassigned";
    private record RevenueFilter(DateOnly? From, DateOnly? To, string? Bucket, string? Owner, string? Service, string? Source);
    private record RevenueExportInput(RevenueFilter Filter, string? Reason);
    private record RevenueChoice(string Key, string Label);
    private record RevenueCash(long Receipts, long Refunds, long PartnerNet, int Transactions)
    {
        public long Net => Receipts - Refunds;
    }
    private record RevenueAmounts(int Enrolled, int Cancelled, long Due, long Outstanding, long Receipts, long Refunds,
        long PartnerNet, long KnownCost, long OtherCost, int MissingCost, int MissingOtherCost)
    {
        public long Net => Receipts - Refunds;
        public long? Profit => MissingCost + MissingOtherCost == 0 ? Net - KnownCost - OtherCost : null;
    }
    private record RevenueGroup(string Key, string Label, RevenueAmounts Amounts);
    private record RevenueCashGroup(string Key, string Label, RevenueCash Amounts);
    private record RevenueReport(DateOnly From, DateOnly To, string Bucket, RevenueAmounts Totals,
        RevenueChoice[] Owners, string[] Services, string[] Sources,
        RevenueGroup[] ByDate, RevenueGroup[] ByOwner, RevenueGroup[] ByService, RevenueCash Cash,
        RevenueCashGroup[] CashByDate, RevenueCashGroup[] CashByOwner, RevenueCashGroup[] CashByService,
        RevenueCashGroup[] CashByActor);
    private record RevenueLedger(string Kind, string Recipient, long Amount, DateTime PaidAt, string CreatedBy);
    private record RevenueRow(DateTime CreatedAt, string Owner, string Service, RevenueAmounts Amounts);

    private static void MapRevenueProfit(RouteGroupBuilder reports)
    {
        reports.MapGet("/reports/revenue", async (DateOnly? from, DateOnly? to, string? bucket, string? owner,
            string? service, string? source, AppDb db, ClaimsPrincipal user, V3Features features, CancellationToken ct) =>
            Results.Ok(await BuildRevenueReport(new(from, to, bucket, owner, service, source), db, user, features, ct)));
        reports.MapPost("/reports/revenue.csv", (RevenueExportInput input, AppDb db, ClaimsPrincipal user,
            V3Features features, CancellationToken ct) => ExportRevenue(input, db, user, features, false, ct));
        reports.MapPost("/reports/revenue.xlsx", (RevenueExportInput input, AppDb db, ClaimsPrincipal user,
            V3Features features, CancellationToken ct) => ExportRevenue(input, db, user, features, true, ct));
    }

    private static async Task<RevenueReport> BuildRevenueReport(RevenueFilter f, AppDb db, ClaimsPrincipal user,
        V3Features features, CancellationToken ct)
    {
        CheckDays(f.From, f.To);
        var end = f.To ?? LocalDay;
        var firstOfMonth = new DateOnly(end.Year, end.Month, 1);
        var first = f.From ?? firstOfMonth;
        CheckDays(first, end);
        Need(end.DayNumber - first.DayNumber < 366, "Chọn tối đa 366 ngày mỗi báo cáo.");
        var bucket = Choice(f.Bucket ?? "day", ["day", "week", "month"]);
        var ownerFilter = Text(f.Owner, 100);
        var serviceFilter = Text(f.Service, 100);
        var sourceFilter = Text(f.Source, 200);
        var start = StartOfLocalDay(first);
        var finish = StartOfLocalDay(end.AddDays(1));
        // The same scope supplies both cohorts. All projections intentionally omit learner identity and ledger notes.
        await db.Database.OpenConnectionAsync(ct);
        await using var tx = ((SqliteConnection)db.Database.GetDbConnection()).BeginTransaction(deferred: true);
        await using (var joined = await db.Database.UseTransactionAsync(tx, ct))
        {
            return await ReadRevenueSnapshot(finish, start, first, end, bucket, ownerFilter, serviceFilter, sourceFilter, db, user, features, tx, ct);
        }
    }

    private static async Task<RevenueReport> ReadRevenueSnapshot(DateTime finish, DateTime start, DateOnly first, DateOnly end,
        string bucket, string ownerFilter, string serviceFilter, string sourceFilter, AppDb db,
        ClaimsPrincipal user, V3Features features, SqliteTransaction tx, CancellationToken ct)
    {
        var scoped = Enrollments(db, user).AsNoTracking();
        var inPeriod = db.Payments.AsNoTracking().Where(p => p.PaidAt >= start && p.PaidAt < finish);
        // Include old enrollments only if they have a payment in the period. No entire historical cash scan.
        var scopeRows = await (from e in scoped
            join l in db.Leads.AsNoTracking() on e.LeadId equals (int?)l.Id into leads
            from l in leads.DefaultIfEmpty()
            where e.CreatedAt >= start && e.CreatedAt < finish || inPeriod.Any(p => p.EnrollmentId == e.Id)
            orderby e.Id
            select new { e.Id, e.CreatedAt, e.OwnerId, e.Service, e.Status, e.TuitionAgreed, e.BaseCostAgreed,
                Source = e.LeadId == null ? "Ghi danh trực tiếp" : l == null || l.Source == "" ? "Không rõ nguồn" : l.Source })
            .Take(RevenueRowLimit + 1).ToListAsync(ct);
        Need(scopeRows.Count <= RevenueRowLimit, "Quá nhiều hồ sơ trong kỳ. Chọn khoảng ngày ngắn hơn.");
        var scopeIds = scopeRows.Select(e => e.Id).ToArray();
        var deals = features.StudentFinance
            ? await db.EnrollmentDeals.AsNoTracking().Where(d => scopeIds.Contains(d.EnrollmentId)).ToDictionaryAsync(d => d.EnrollmentId, ct)
            : new Dictionary<int, EnrollmentDeal>();
        string Service(int id, string service) => service == "Cấp đổi GPLX" && deals.GetValueOrDefault(id)?.Procedure == "Lost"
            ? "Cấp mất GPLX" : service;
        static string Owner(string? id) => string.IsNullOrWhiteSpace(id) ? UnassignedOwner : id;
        var matching = scopeRows.Where(e => (string.IsNullOrEmpty(ownerFilter) || Owner(e.OwnerId) == ownerFilter) &&
            (string.IsNullOrEmpty(serviceFilter) || Service(e.Id, e.Service) == serviceFilter) &&
            (string.IsNullOrEmpty(sourceFilter) || e.Source == sourceFilter)).ToArray();
        var cohort = matching.Where(e => e.CreatedAt >= start && e.CreatedAt < finish).ToArray();
        var cohortIds = cohort.Select(e => e.Id).ToArray();
        var matchIds = matching.Select(e => e.Id).ToArray();
        var ledger = await db.Payments.AsNoTracking()
            .Where(p => p.PaidAt < finish && (cohortIds.Contains(p.EnrollmentId) ||
                p.PaidAt >= start && matchIds.Contains(p.EnrollmentId)))
            .Select(p => new { p.EnrollmentId, Line = new RevenueLedger(p.Kind, p.Recipient, p.Amount, p.PaidAt, p.CreatedBy) })
            .Take(RevenueRowLimit * 10 + 1).ToListAsync(ct);
        Need(ledger.Count <= RevenueRowLimit * 10, "Quá nhiều giao dịch trong kỳ. Chọn khoảng ngày ngắn hơn.");
        var adjustments = await V3.SchemaAvailable(db)
            ? await db.V3ReceivableChanges.AsNoTracking()
                .Where(x => cohortIds.Contains(x.EnrollmentId) && x.At < finish)
                .GroupBy(x => x.EnrollmentId).Select(x => new { Id = x.Key, Amount = x.Sum(a => a.Amount) })
                .ToDictionaryAsync(x => x.Id, x => x.Amount, ct)
            : new Dictionary<int, long>();
        var ownerIds = scopeRows.Select(e => Owner(e.OwnerId))
            .Concat(ledger.Select(p => Owner(p.Line.CreatedBy))).Where(id => id != UnassignedOwner).Distinct().ToArray();
        var names = await db.Users.AsNoTracking().Where(u => ownerIds.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.DisplayName, ct);
        await tx.CommitAsync(ct);
        string Person(string id, string unknown) => id == UnassignedOwner ? unknown :
            names.TryGetValue(id, out var name) && !string.IsNullOrWhiteSpace(name) ? name : "Không tìm thấy tên (" + id + ")";
        string OwnerName(string id) => Person(id, "Chưa phân công");
        string Key(DateTime utc)
        {
            var date = DateOnly.FromDateTime(utc.AddHours(7));
            return (bucket == "week" ? date.AddDays(-((int)date.DayOfWeek + 6) % 7)
                : bucket == "month" ? new DateOnly(date.Year, date.Month, 1) : date).ToString("yyyy-MM-dd");
        }
        var ledgerByEnrollment = ledger.ToLookup(p => p.EnrollmentId, p => p.Line);
        var rows = cohort.Select(e =>
        {
            var deal = deals.GetValueOrDefault(e.Id);
            var cost = deal?.ServiceCost ?? e.BaseCostAgreed;
            bool missingOther = deal is not null && (deal.MedicalFee > 0 && !deal.MedicalCost.HasValue ||
                deal.LookupFee > 0 && !deal.LookupCost.HasValue || deal.CorrectionFee > 0 && !deal.CorrectionCost.HasValue);
            var other = (deal?.MedicalCost ?? 0) + (deal?.LookupCost ?? 0) + (deal?.CorrectionCost ?? 0);
            var lines = ledgerByEnrollment[e.Id].ToArray();
            var cash = SumRevenueCash(lines);
            var tuitionPaid = lines.Sum(p => p.Kind == "TuitionReceipt" ? p.Amount : p.Kind == "TuitionRefund" ? -p.Amount : 0);
            var cancel = e.Status == "Cancelled";
            var due = cancel ? 0 : Math.Max(0, e.TuitionAgreed + adjustments.GetValueOrDefault(e.Id));
            // Canceled profiles retain actual cash. Charge costs for them only when cash was collected or known costs exist.
            var costRelevant = !cancel || lines.Length > 0 || cost > 0 || other > 0;
            return new RevenueRow(e.CreatedAt, Owner(e.OwnerId), Service(e.Id, e.Service),
                new(cancel ? 0 : 1, cancel ? 1 : 0, due, cancel ? 0 : Math.Max(0, due - tuitionPaid),
                    cash.Receipts, cash.Refunds, cash.PartnerNet, cost ?? 0, other,
                    costRelevant && !cost.HasValue ? 1 : 0, costRelevant && missingOther ? 1 : 0));
        }).ToArray();
        RevenueGroup[] Group(Func<RevenueRow, string> groupKey, Func<string, string> label) =>
            rows.GroupBy(groupKey).Select(g => new RevenueGroup(g.Key, label(g.Key), SumRevenue(g.Select(x => x.Amounts))))
                .OrderBy(x => x.Label).ThenBy(x => x.Key).ToArray();
        var lookup = matching.ToDictionary(e => e.Id);
        var cashLines = ledger.Where(x => x.Line.PaidAt >= start).Select(x =>
            (x.Line, Owner: Owner(lookup[x.EnrollmentId].OwnerId), Service: Service(x.EnrollmentId, lookup[x.EnrollmentId].Service))).ToArray();
        var cashRows = cashLines.Select(x => x.Line).ToArray();
        RevenueCashGroup[] CashGroup(IEnumerable<(string Key, RevenueLedger Line)> source, Func<string, string> label) =>
            source.GroupBy(x => x.Key).Select(g => new RevenueCashGroup(g.Key, label(g.Key), SumRevenueCash(g.Select(x => x.Line))))
                .OrderBy(x => x.Label).ThenBy(x => x.Key).ToArray();
        return new(first, end, bucket, SumRevenue(rows.Select(r => r.Amounts)),
            scopeRows.Select(e => Owner(e.OwnerId)).Distinct().Select(id => new RevenueChoice(id, OwnerName(id))).OrderBy(x => x.Label).ToArray(),
            scopeRows.Select(e => Service(e.Id, e.Service)).Distinct().Order().ToArray(),
            scopeRows.Select(e => e.Source).Distinct().Order().ToArray(),
            Group(r => Key(r.CreatedAt), k => k), Group(r => r.Owner, OwnerName), Group(r => r.Service, k => k),
            SumRevenueCash(cashRows), CashGroup(cashLines.Select(x => (Key(x.Line.PaidAt), x.Line)), k => k),
            CashGroup(cashLines.Select(x => (x.Owner, x.Line)), OwnerName),
            CashGroup(cashLines.Select(x => (x.Service, x.Line)), k => k),
            CashGroup(cashRows.Select(x => (Owner(x.CreatedBy), x)), id => Person(id, "Không rõ người ghi")));
    }

    private static RevenueAmounts SumRevenue(IEnumerable<RevenueAmounts> source)
    {
        var s = source.ToArray();
        return new(s.Sum(x => x.Enrolled), s.Sum(x => x.Cancelled), s.Sum(x => x.Due), s.Sum(x => x.Outstanding),
            s.Sum(x => x.Receipts), s.Sum(x => x.Refunds), s.Sum(x => x.PartnerNet), s.Sum(x => x.KnownCost),
            s.Sum(x => x.OtherCost), s.Sum(x => x.MissingCost), s.Sum(x => x.MissingOtherCost));
    }

    private static RevenueCash SumRevenueCash(IEnumerable<RevenueLedger> source)
    {
        var lines = source.Where(p => PaymentKinds.Contains(p.Kind)).ToArray();
        long Signed(RevenueLedger p) => p.Kind.EndsWith("Receipt", StringComparison.Ordinal) ? p.Amount : -p.Amount;
        return new(lines.Where(p => p.Recipient == "DKHLX" && p.Kind.EndsWith("Receipt", StringComparison.Ordinal)).Sum(p => p.Amount),
            lines.Where(p => p.Recipient == "DKHLX" && p.Kind.EndsWith("Refund", StringComparison.Ordinal)).Sum(p => p.Amount),
            lines.Where(p => p.Recipient == "Partner").Sum(Signed), lines.Length);
    }

    private static async Task<IResult> ExportRevenue(RevenueExportInput input, AppDb db, ClaimsPrincipal user,
        V3Features features, bool xlsx, CancellationToken ct)
    {
        Need(input.Filter is not null, "Cần chọn bộ lọc báo cáo.");
        var reason = Required(input.Reason, 500);
        var report = await BuildRevenueReport(input.Filter!, db, user, features, ct);
        var rows = RevenueExportRows(report);
        var file = RevenueFile(rows, xlsx);
        db.AuditLogs.Add(new AuditLog
        {
            ActorId = Actor(user), Action = xlsx ? "ExportXlsx" : "ExportCsv", Entity = "RevenueProfit",
            RecordId = rows.Count.ToString(System.Globalization.CultureInfo.InvariantCulture), Detail = reason
        });
        await db.SaveChangesAsync(ct);
        return file;
    }
}
