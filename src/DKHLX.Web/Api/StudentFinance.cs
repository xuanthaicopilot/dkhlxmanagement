using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private const long ExtraFee = 200_000;
    private static readonly string[] LicenseClasses =
        ["A1","A2","A3","A4","A","B1","B2","B","C1","C","D1","D2","D","E","FB2","FC","FD","FE","BE","C1E","CE","D1E","D2E","DE"];
    private record DealEdit(DealInput Deal, long ReferralAgreed, DateOnly? TuitionDueOn, Guid Version, string? ReasonRef);

    // Preserve the v8 workflow service key. Use only public service fields in learner projections.
    internal static async Task<Dictionary<int, EnrollmentDeal>> ServiceLabels(AppDb db, V3Features features, IEnumerable<int> keys)
    {
        var ids = keys.Distinct().ToArray();
        if (!features.StudentFinance || ids.Length == 0) return [];
        return await db.EnrollmentDeals.Where(x => ids.Contains(x.EnrollmentId))
            .Select(x => new EnrollmentDeal { EnrollmentId = x.EnrollmentId, Procedure = x.Procedure,
                LicenseClass = x.LicenseClass, FromClass = x.FromClass }).ToDictionaryAsync(x => x.EnrollmentId);
    }

    internal record StudentService(int EnrollmentId, string Service, string ServiceLabel, string Status, DateTime CreatedAt, bool IsAddon = false)
    {
        public string InstanceKey => $"{EnrollmentId}:{(IsAddon ? Service : "main")}";
    }

    internal static async Task<StudentService[]> ServiceHistory(AppDb db, V3Features features, IQueryable<Enrollment> scope)
    {
        var rows = await scope.Select(e => new { e.Id, e.Service, e.Status, e.CreatedAt }).ToListAsync();
        var ids = rows.Select(e => e.Id).ToArray();
        var labels = await ServiceLabels(db, features, ids);
        var addons = (await db.EnrollmentServiceAddons.AsNoTracking().Where(a => ids.Contains(a.EnrollmentId))
            .OrderBy(a => a.Service).ToListAsync()).ToLookup(a => a.EnrollmentId);
        return rows.OrderByDescending(e => e.CreatedAt).ThenByDescending(e => e.Id)
            .SelectMany(e => new[] { new StudentService(e.Id, e.Service, labels.GetValueOrDefault(e.Id)?.Label(e.Service) ?? e.Service, e.Status, e.CreatedAt) }
                .Concat(addons[e.Id].Select(a => new StudentService(e.Id, a.Service, a.Service, e.Status, e.CreatedAt, true))))
            .ToArray();
    }

    private static IQueryable<Enrollment> FindStudents(IQueryable<Enrollment> query, AppDb db, V3Features features,
        string? search, bool allowPhone = false)
    {
        if (string.IsNullOrWhiteSpace(search)) return query;
        var q = search.Trim();
        if (!features.StudentFinance)
            return query.Where(x=>x.Contact.Name.Contains(q) || (allowPhone && x.Contact.Phone.Contains(q)) || x.Service.Contains(q));
        var matchesLost = "Cấp mất GPLX".Contains(q, StringComparison.OrdinalIgnoreCase);
        var lost = db.EnrollmentDeals.Where(x=>x.Procedure=="Lost").Select(x=>x.EnrollmentId);
        return query.Where(x=>x.Contact.Name.Contains(q) || (allowPhone && x.Contact.Phone.Contains(q))
            || (x.Service == "Cấp đổi GPLX" && lost.Contains(x.Id) ? matchesLost : x.Service.Contains(q)));
    }

    private static async Task<Contact> AddDirectContact(ContactEdit input, AppDb db, ClaimsPrincipal user, IConfiguration cfg)
    {
        var phone = Phone(input.Phone);
        if (await db.Contacts.AnyAsync(x => x.Phone == phone))
            throw new ConflictException("Số điện thoại đã có hồ sơ. Chọn hồ sơ cũ hoặc nhờ quản trị đối chiếu.");
        var contact = new Contact { Name = Required(input.Name), Phone = phone, Email = Email(input.Email), Area = Text(input.Area) };
        SetContactConsent(contact, input.Consent, input.ConsentChannel, input.ConsentAt, input.ConsentEvidence);
        await CheckIdentity(db, contact, input.Cccd, cfg, user);
        db.Contacts.Add(contact);
        await db.SaveChangesAsync();
        Audit(db, Actor(user), "Create", "Contact", contact.Id);
        return contact;
    }

    private static async Task<IResult> CreateDirectContact(ContactEdit input, AppDb db, ClaimsPrincipal user, IConfiguration cfg)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var contact = await AddDirectContact(input, db, user, cfg);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { contact.Id });
    }

    private static long? CostFor(bool applies, long? value)
    {
        if (applies) return value.HasValue ? Money(value.Value) : null;
        Need(value is null or 0, "Khoản không sử dụng không được có giá vốn.");
        return 0;
    }

    private static string TariffKey(string service, string? procedure = null) =>
        service == "Cấp đổi GPLX" && procedure == "Lost" ? "Cấp mất GPLX" : service;

    private static void CheckGeneralPrice(ServicePrice? price, long? expected)
    {
        Need(price != null, "Dịch vụ chưa có bảng giá chung. Cấu hình giá hoặc nhập giá thỏa thuận.");
        if (expected.HasValue && price!.DefaultQuote != expected)
            throw new ConflictException("Bảng giá đã thay đổi. Mở lại biểu mẫu để kiểm tra giá mới.");
    }

    private static EnrollmentDeal ValidateDeal(string service, DealInput i, bool finance, bool hasPartner, ServicePrice? tariff = null)
    {
        var procedure = service switch
        {
            "Cấp đổi GPLX" => Choice(i.Procedure, ["Lost","Exchange"]),
            ReplacementService => Choice(i.Procedure, ["Lost","Standard"]),
            "Nâng hạng" => Choice(i.Procedure, ["Upgrade"]),
            _ => Choice(i.Procedure, ["Standard"])
        };
        var license = procedure == "Standard" ? "" : Choice(i.LicenseClass, LicenseClasses);
        var from = procedure == "Upgrade" ? Choice(i.FromClass, LicenseClasses) : "";
        Need(procedure != "Upgrade" || from != license, "Hạng trước và sau khi nâng phải khác nhau.");
        Need(service is "Cấp đổi GPLX" or ReplacementService || !(i.Lookup || i.Correction),
            "Phí tra cứu và cập nhật thông tin chỉ dành cho cấp mất hoặc cấp đổi GPLX.");
        var basis = Choice(i.RevenueBasis, ["Unconfirmed","Service","Referral"]);
        Need(basis != "Referral" || hasPartner, "Hồ sơ thu hộ phải có đối tác.");
        var medical = Choice(i.Medical, ["Pending","Unspecified","Self","Center"]);
        if (i.UseGeneralPrice)
        {
            CheckGeneralPrice(tariff, i.ExpectedGeneralQuote);
            Need(i.QuotedPrice == null, "Không kết hợp giá chung với giá thỏa thuận khác.");
        }
        if (!finance)
            Need(i.QuotedPrice == null && i.ServiceCost == null && i.MedicalCost == null &&
                i.LookupCost == null && i.CorrectionCost == null && !i.Lookup && !i.Correction &&
                basis == "Unconfirmed" && (medical == "Pending" || i.UseGeneralPrice && medical == "Unspecified"),
                "Chỉ Admin/Finance được nhập giá riêng hoặc xác nhận phụ phí.");
        Need(!i.UseCatalogCost || tariff == null || i.ServiceCost == null, "Giá gốc lấy từ bảng giá chung.");
        if (medical == "Pending")
            Need(!i.UseGeneralPrice && i.QuotedPrice == null && i.ServiceCost == null && !i.Lookup && !i.Correction && basis == "Unconfirmed",
                "Chọn nơi khám trước khi xác nhận thỏa thuận.");
        else
            Need(i.UseGeneralPrice || finance && i.QuotedPrice.HasValue, "Cần giá chung hoặc giá chốt do Admin/Finance nhập.");
        var row = new EnrollmentDeal
        {
            Procedure = procedure, LicenseClass = license, FromClass = from,
            Medical = medical, MedicalFee = medical == "Center" ? ExtraFee : 0,
            LookupFee = i.Lookup ? ExtraFee : 0, CorrectionFee = i.Correction ? ExtraFee : 0,
            QuotedPrice = Money(i.UseGeneralPrice ? tariff!.DefaultQuote : i.QuotedPrice ?? 0),
            ServiceCost = medical == "Pending" ? null : CostFor(true,
                (i.UseGeneralPrice || i.UseCatalogCost && tariff != null ? tariff!.BaseCost : i.ServiceCost) ?? DefaultServiceBaseCost(service)),
            MedicalCost = CostFor(medical == "Center", i.MedicalCost),
            LookupCost = CostFor(i.Lookup, i.LookupCost), CorrectionCost = CostFor(i.Correction, i.CorrectionCost),
            RevenueBasis = basis
        };
        Money(row.Total);
        if (row.Cost.HasValue) Money(row.Cost.Value);
        return row;
    }

    // Profit is a forecast on the agreed business model, never a sum of payment rows.
    private static long? EstimatedMargin(EnrollmentDeal? deal, long adjusted, long referral, bool cancelled) =>
        cancelled || deal?.Cost is not long cost ? null : deal.RevenueBasis switch
        {
            "Service" => checked(adjusted - cost),
            "Referral" => checked(referral - cost),
            _ => null
        };

    private static async Task<IResult> UpdateDeal(int id, DealEdit i, AppDb db, ClaimsPrincipal user, V3Features features)
    {
        if (!features.StudentFinance) return Results.NotFound();
        await using var tx = await db.Database.BeginTransactionAsync();
        var row = await db.Enrollments.FindAsync(id);
        if (row == null) return Results.NotFound();
        Version(row.Version, i.Version);
        Need(row.Status != "Cancelled", "Không thay đổi thỏa thuận đã hủy.");
        Need(i.Deal != null && i.Deal.Medical != "Pending", "Chọn nơi khám và xác nhận giá chốt.");
        Need(!i.Deal!.UseGeneralPrice && !i.Deal.UseCatalogCost, "Chỉnh giá đã chốt trong hồ sơ, không áp lại bảng giá mới.");
        var next = ValidateDeal(row.Service, i.Deal, true, row.PartnerId != null);
        next.EnrollmentId = id;
        var prior = await db.EnrollmentDeals.FindAsync(id);
        var firstQuote = prior?.Medical == "Pending";
        var current = prior?.Total ?? row.TuitionAgreed;
        var delta = checked(next.Total - current);
        var adjusted = checked(row.TuitionAgreed + await V3.ReceivableAdjustment(db, id));
        var total = Money(checked(adjusted + delta));
        var payments = await db.Payments.Where(x => x.EnrollmentId == id).ToListAsync();
        var paid = Net(payments, "Tuition");
        Need(delta >= 0 || total >= paid, "Không giảm tổng dưới số đã đóng. Đối soát khoản hoàn trước.");
        Need(Money(i.ReferralAgreed) >= Net(payments, "Referral"), "Phí giới thiệu thấp hơn số thu ròng.");
        Need(i.ReferralAgreed == 0 || row.PartnerId != null, "Cần đối tác để theo dõi phí giới thiệu.");
        CheckDays(null, i.TuitionDueOn);
        var locked = features.Available && (await db.V3Terms.AnyAsync(t => t.EnrollmentId == id)
            || await db.V3ReceivableChanges.AnyAsync(t => t.EnrollmentId == id));
        string? adjustmentReference = null;
        if (locked)
        {
            Need(i.ReferralAgreed == row.ReferralAgreed, "Không sửa phí giới thiệu của thỏa thuận V3.");
            if (delta != 0)
            {
                Need(features.Enabled("Finance"), "Cần bật phân hệ Tài chính V3 để ghi điều chỉnh.");
                // Use the same unique operation identifier for the automatic internal reference.
                // Groups of at most eight hexadecimal characters satisfy the existing privacy validator.
                var operationId = Guid.NewGuid();
                var hex = operationId.ToString("N");
                var reasonRef = string.IsNullOrWhiteSpace(i.ReasonRef)
                    ? $"HS:DC-{hex[..8]}-{hex[8..16]}-{hex[16..24]}-{hex[24..]}"
                    : i.ReasonRef;
                adjustmentReference = V3.EvidenceReference(reasonRef);
                db.V3ReceivableChanges.Add(new V3ReceivableChange { EnrollmentId = id, Amount = delta,
                    ReasonRef = adjustmentReference, ActorId = Actor(user), OperationId = operationId });
            }
        }
        else row.TuitionAgreed = next.Total;
        // Preserve terms, historical cost and existing installments. Mark a mismatched schedule for review.
        var before = new { Contract = prior, Price = current, row.ReferralAgreed, row.TuitionDueOn };
        AuditChange(db, user, "EnrollmentDeal", id, before, new { Contract = next, i.ReferralAgreed, i.TuitionDueOn, delta });
        if (prior == null) db.EnrollmentDeals.Add(next);
        else db.Entry(prior).CurrentValues.SetValues(next);
        row.TuitionDueOn = i.TuitionDueOn;
        row.ReferralAgreed = i.ReferralAgreed;
        if (!locked)
        {
            row.BaseCostAgreed = next.ServiceCost;
            if (firstQuote && features.Enabled("Finance"))
                await V3.SnapshotTerms(db, row, new EnrollmentInput(null, row.ContactId, row.JourneyTemplateId, row.PartnerId,
                    row.CourseId ?? row.RequestedCourseId, row.OwnerId, next.Total, i.ReferralAgreed), features, user);
        }
        row.Version = Guid.NewGuid();
        await Workflows.SyncTuitionWork(db, row, paid, Actor(user), total);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { row.Version, total, adjustmentReference });
    }

    private static async Task<IResult> FinanceAccount(int id, AppDb db, V3Features features)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var x = await db.Enrollments.Include(x => x.Contact).Include(x => x.Partner).SingleOrDefaultAsync(x => x.Id == id);
        if (x == null) return Results.NotFound();
        var payments = await db.Payments.Where(p => p.EnrollmentId == id).OrderByDescending(p => p.Id)
            .Select(p => new {p.Id,p.Kind,p.Recipient,p.Method,p.ExamAttemptId,p.Amount,p.Reference,p.Notes,p.PaidAt,p.CreatedAt}).ToListAsync();
        var deal = features.StudentFinance ? await db.EnrollmentDeals.FindAsync(id) : null;
        var adjustedTotal = checked(x.TuitionAgreed + await V3.ReceivableAdjustment(db, id));
        var locked = features.Available && (await db.V3Terms.AnyAsync(t => t.EnrollmentId == id)
            || await db.V3ReceivableChanges.AnyAsync(t => t.EnrollmentId == id));
        var margin = EstimatedMargin(deal, adjustedTotal, x.ReferralAgreed, x.Status == "Cancelled");
        var installments = await Installments(db, id, payments.Sum(p =>
            p.Kind=="TuitionReceipt" ? p.Amount : p.Kind=="TuitionRefund" ? -p.Amount : 0));
        var examFees = await db.ExamAttempts.Where(a => a.EnrollmentId==id && a.FeeAgreed>0).Select(a => new
        {
            a.Id,a.AttemptNo,a.Round.Title,a.FeeAgreed,
            paid=db.Payments.Where(p=>p.ExamAttemptId==a.Id).Sum(p=>p.Kind=="ExamReceipt"?p.Amount:-p.Amount)
        }).ToListAsync();
        var pendingQuote = await ServicePaymentPolicy.QuotePending(db, x, adjustedTotal, deal?.Medical);
        await tx.CommitAsync();
        return Results.Ok(new { x.Id, name = x.Contact.Name, x.Service, serviceLabel = deal?.Label(x.Service) ?? x.Service,
            x.Status, x.PartnerId, partner=x.Partner?.Name, x.TuitionAgreed, x.TuitionDueOn, x.ReferralAgreed, x.Version, payments,
            deal, adjustedTotal, locked, margin, installments, examFees, x.BaseCostAgreed, pendingQuote,
            allowsInstallments = ServicePaymentPolicy.AllowsInstallments(x.Service),
            requiresFullPaymentForProcessing = ServicePaymentPolicy.RequiresFullPayment(x.Service) });
    }
}
