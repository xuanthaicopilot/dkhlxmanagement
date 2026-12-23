using System.Security.Claims;
using System.Text.RegularExpressions;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Services;
public static class Rules
{
    public const string ReplacementService = "Cấp mất GPLX";
    public const string LicenseLookupService = "Tra cứu GPLX";
    public const string LicenseCorrectionService = "Cập nhật thông tin GPLX";
    public const string LicenseRenewalService = "Gia hạn GPLX";
    internal static bool AllowsServiceAddons(string service) =>
        service is "Cấp đổi GPLX" or ReplacementService or "Nâng hạng" or LicenseRenewalService;

    internal static long? DefaultServiceBaseCost(string service) => service switch
    {
        ReplacementService => 700_000, LicenseLookupService => 70_000, _ => null
    };
    internal record ServiceDocument(string Code, string Title, bool Required);

    // Operational checklist: optional documents are verified for the specific case, not treated as legal requirements.
    internal static ServiceDocument[]? InitialServiceDocuments(string service) => service switch
    {
        ReplacementService => [new("identity", "Thông tin định danh của khách", true),
            new("license-record", "Thông tin GPLX đã đối chiếu", true),
            new("photo", "Ảnh hồ sơ (nếu áp dụng)", false), new("health", "Giấy khám sức khỏe (nếu áp dụng)", false)],
        LicenseLookupService => [new("identity", "Thông tin định danh để đối chiếu", true),
            new("lookup-scope", "Thông tin GPLX cần tra cứu", true), new("lookup-result", "Kết quả tra cứu đã đối chiếu", true)],
        LicenseCorrectionService => [new("identity", "Thông tin định danh để đối chiếu", true),
            new("correction-scope", "Thông tin cần cập nhật", true), new("correction-result", "Kết quả cập nhật đã đối chiếu", true)],
        LicenseRenewalService => [new("identity", "Thông tin định danh của khách", true),
            new("license-record", "Thông tin GPLX đã đối chiếu", true),
            new("photo", "Ảnh hồ sơ (nếu áp dụng)", false), new("health", "Giấy khám sức khỏe (nếu áp dụng)", false)],
        _ => null
    };

    public static readonly string[] ServiceCodes = ["A1", "A", "B tự động", "B số sàn", "C1", "C", "D1", "D2", "D", "BE", "C1E", "CE", "D1E", "D2E", "DE", "Nâng hạng", "Cấp đổi GPLX", ReplacementService, LicenseLookupService, LicenseCorrectionService, LicenseRenewalService, "Bổ túc tay lái", "Xe nâng", "Khác"];
    public static readonly string[] LeadStates = ["New", "Consulting", "Quoted", "Appointment", "OnHold", "Lost", "Converted"];
    public static readonly string[] EnrollmentStates = ["Pending", "Active", "Completed", "Cancelled"];
    public static readonly string[] StepStates = ["Pending", "InProgress", "Done", "Skipped", "Blocked"];
    public static readonly string[] HandoverStates = ["NotSent", "Sent", "Accepted", "Rejected"];
    public static readonly string[] PaymentKinds = ["TuitionReceipt", "TuitionRefund", "ReferralReceipt", "ReferralRefund", "ExamReceipt", "ExamRefund"];
    public static string Text(string? s, int max = 200) => (s ?? "").Trim().Length <= max ? (s ?? "").Trim() : throw new RuleException($"Nội dung tối đa {max} ký tự.");
    public static string Required(string? s, int max = 200) { var x = Text(s, max); return x.Length > 0 ? x : throw new RuleException("Thiếu thông tin bắt buộc."); }
    public static string Phone(string? s)
    {
        var x = Regex.Replace(s ?? "", @"[\s().-]", "");
        if (x.StartsWith("+84")) x = "0" + x[3..];
        else if (x.StartsWith("84") && x.Length is 11 or 12) x = "0" + x[2..];
        if (!Regex.IsMatch(x, @"^0[0-9]{9,10}$")) throw new RuleException("Số điện thoại Việt Nam không hợp lệ.");
        return x;
    }
    public static string Email(string? s) { var x = Text(s, 254); if (x.Length > 0 && !System.Net.Mail.MailAddress.TryCreate(x, out _)) throw new RuleException("Email không hợp lệ."); return x; }
    public static string Choice(string? s, string[] options) => s is not null && options.Contains(s) ? s : throw new RuleException("Giá trị lựa chọn không hợp lệ.");
    public static long Money(long n) => n is >= 0 and <= 1_000_000_000_000 ? n : throw new RuleException("Số tiền không hợp lệ.");
    public static DateTime Utc(DateTime value) => value.Kind == DateTimeKind.Unspecified ? DateTime.SpecifyKind(value, DateTimeKind.Utc) : value.ToUniversalTime();
    public static DateTime? Utc(DateTime? value) => value.HasValue ? Utc(value.Value) : null;
    public static string UserId(ClaimsPrincipal u) => u.FindFirstValue(ClaimTypes.NameIdentifier) ?? "system";
    public static void Need(bool ok, string message) { if (!ok) throw new RuleException(message); }
    public static void Version(Guid actual, Guid supplied) { if (actual != supplied) throw new ConflictException("Dữ liệu đã thay đổi. Tải lại trước khi lưu."); }
    public static void Audit(AppDb db, string actor, string action, string entity, object id) => db.AuditLogs.Add(new AuditLog { ActorId = actor, Action = action, Entity = entity, RecordId = id.ToString() ?? "" });
    public static async Task<string> Owner(AppDb db, ClaimsPrincipal user, string? requested, bool leadOnly = false)
    {
        var uid = UserId(user);
        if (!user.IsInRole(Roles.Admin) || string.IsNullOrWhiteSpace(requested)) return uid;
        var valid = await (from u in db.Users join ur in db.UserRoles on u.Id equals ur.UserId join r in db.Roles on ur.RoleId equals r.Id where u.Id == requested && !u.Disabled && (r.Name == Roles.Admin || r.Name == Roles.Advisor || (!leadOnly && r.Name == Roles.Coordinator)) select u.Id).AnyAsync();
        Need(valid, "Người phụ trách không hợp lệ."); return requested;
    }
    public static IQueryable<Lead> Leads(AppDb db, ClaimsPrincipal user) => user.IsInRole(Roles.Admin) ? db.Leads : db.Leads.Where(x => x.OwnerId == UserId(user));
    public static IQueryable<Enrollment> Enrollments(AppDb db, ClaimsPrincipal user) => user.IsInRole(Roles.Admin) || user.IsInRole(Roles.Finance) ? db.Enrollments : db.Enrollments.Where(x => x.OwnerId == UserId(user));
    public static IQueryable<Enrollment> PortalEnrollments(AppDb db, AppUser user, bool student) => student ? db.Enrollments.Where(x => user.ContactId != null && x.ContactId == user.ContactId) : db.Enrollments.Where(x => x.Status != "Cancelled" && user.PartnerId != null && x.PartnerId == user.PartnerId && (x.HandoverStatus == "Sent" || x.HandoverStatus == "Accepted") && x.Contact.ConsentAt != null && x.Contact.ConsentEvidence.Trim() != "" && x.Partner != null && x.Partner.Active);
    public static int Progress(IEnumerable<StudentStep> steps) { var xs = steps.ToList(); return xs.Count == 0 ? 0 : (int)Math.Round(100.0 * xs.Count(x => x.Status is "Done" or "Skipped") / xs.Count); }
    public static long Net(IEnumerable<Payment> items, string prefix, string? recipient = null) => items.Where(x => x.Kind.StartsWith(prefix, StringComparison.Ordinal) && (recipient == null || x.Recipient == recipient)).Sum(x => x.Kind.EndsWith("Refund", StringComparison.Ordinal) ? -x.Amount : x.Amount);
}
public class RuleException(string message) : Exception(message) { }
public class ConflictException(string message) : Exception(message) { }
