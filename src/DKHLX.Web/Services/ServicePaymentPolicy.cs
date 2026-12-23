using DKHLX.Web.Api;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Services;

internal static class ServicePaymentPolicy
{
    private const string QuotePolicyEntity = "ServicePaymentQuote";
    private const string QuoteRequiredAction = "RequireExplicitQuote";

    internal static IQueryable<AuditLog> UnpricedQuoteMarkers(AppDb db) =>
        db.AuditLogs.Where(a => a.Entity == QuotePolicyEntity && a.Action == QuoteRequiredAction);

    internal static bool NeedsQuoteMarker(string service, long baseAmount, long agreed, string? quote) =>
        quote == null && baseAmount == 0 && agreed == 0 && RequiresFullPayment(service);

    internal static async Task<bool> QuotePending(AppDb db, Enrollment enrollment, long agreed, string? quote,
        CancellationToken ct = default) =>
        quote == "Pending" || (NeedsQuoteMarker(enrollment.Service, enrollment.TuitionAgreed, agreed, quote)
            && await UnpricedQuoteMarkers(db).AnyAsync(a => a.RecordId == enrollment.Id.ToString(), ct));

    internal static void RecordUnpricedEnrollment(AppDb db, Enrollment enrollment, string actor) =>
        Audit(db, actor, QuoteRequiredAction, QuotePolicyEntity, enrollment.Id);

    internal const string InstallmentMessage = "Chỉ hạng B (tự động hoặc số sàn) và C1 được lập kế hoạch chia đợt.";

    internal static bool AllowsInstallments(string service) => service is "B" or "B tự động" or "B số sàn" or "C1";
    internal static bool RequiresFullPayment(string service) => service is "A1" or "A" or "Cấp đổi GPLX"
        or ReplacementService or "Cấp lại GPLX" or "Nâng hạng" or "Nâng hạng GPLX" or "Gia hạn" or "Gia hạn GPLX";

    internal static long Remaining(long agreed, long paid) => Math.Max(0, checked(agreed - paid));

    internal static string FullReceiptMessage(long remaining) =>
        $"Dịch vụ này không chia đợt. Cần ghi nhận toàn bộ số học phí còn lại: {remaining.ToString("N0", System.Globalization.CultureInfo.GetCultureInfo("vi-VN"))} ₫.";

    internal static async Task<long> Outstanding(AppDb db, Enrollment enrollment, CancellationToken ct = default)
    {
        var agreed = await ReadAgreed(db, enrollment);
        return Remaining(agreed, await TuitionPaid(db, enrollment.Id, ct));
    }

    internal static async Task RequireFullPaymentForProcessing(AppDb db, Enrollment enrollment,
        CancellationToken ct = default, V3Features? features = null)
    {
        if (!RequiresFullPayment(enrollment.Service)) return;
        var quote = await DealQuoteState(db, enrollment.Id, features, ct);
        var agreed = await ReadAgreed(db, enrollment);
        // A historical zero with no marker is intentionally left untouched.
        Need(!await QuotePending(db, enrollment, agreed, quote, ct), "Chốt học phí trước khi bắt đầu xử lý dịch vụ.");
        Need(Remaining(agreed, await TuitionPaid(db, enrollment.Id, ct)) == 0,
            "Thu đủ học phí thỏa thuận trước khi bắt đầu xử lý dịch vụ.");
    }

    internal static async Task<string?> DealQuoteState(AppDb db, int id, V3Features? features, CancellationToken ct)
    {
        var hasDeals = features?.StudentFinance ?? await db.Database
            .SqlQueryRaw<int>("SELECT 1 AS Value FROM sqlite_schema WHERE type = 'table' AND name = 'EnrollmentDeals'")
            .AnyAsync(ct);
        return hasDeals ? await db.EnrollmentDeals.Where(x => x.EnrollmentId == id)
            .Select(x => x.Medical).SingleOrDefaultAsync(ct) : null;
    }

    internal static async Task<long> ReadAgreed(AppDb db, Enrollment enrollment) =>
        checked(enrollment.TuitionAgreed + await V3.ReceivableAdjustment(db, enrollment.Id));

    internal static Task<long> TuitionPaid(AppDb db, int id, CancellationToken ct) =>
        db.Payments.Where(p => p.EnrollmentId == id && (p.Kind == "TuitionReceipt" || p.Kind == "TuitionRefund"))
            .SumAsync(p => p.Kind == "TuitionReceipt" ? p.Amount : -p.Amount, ct);
}
