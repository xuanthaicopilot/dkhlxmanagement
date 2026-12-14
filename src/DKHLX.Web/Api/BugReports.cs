using System.Security.Claims;
using System.Text.RegularExpressions;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal static partial class BugReports
{
    private static readonly string[] Areas =
        ["dashboard", "leads", "live", "care", "students", "training", "finance", "exams", "portal", "reports", "admin", "other"];
    private static readonly string[] Severities = ["P0", "P1", "P2", "P3"];
    private static readonly string[] Statuses =
        ["New", "Investigating", "NeedsDiscussion", "Fixing", "ReadyForRetest", "Closed", "Reopened"];
    private static readonly Dictionary<string, string[]> Next = new()
    {
        ["New"] = ["Investigating", "NeedsDiscussion", "Fixing"],
        ["Investigating"] = ["NeedsDiscussion", "Fixing"],
        ["NeedsDiscussion"] = ["Investigating", "Fixing"],
        ["Fixing"] = ["Investigating", "NeedsDiscussion", "ReadyForRetest"],
        ["ReadyForRetest"] = ["Fixing", "NeedsDiscussion", "Closed"],
        ["Closed"] = ["Reopened"],
        ["Reopened"] = ["Investigating", "NeedsDiscussion", "Fixing"]
    };

    internal record ReportInput(Guid OperationId, string? Title, string? Area, string? Severity,
        string? Steps, string? Expected, string? Actual, string? EvidenceRef, string? CaseRef);
    internal record TriageInput(Guid Version, string? Status, string? Severity, string? RootCause,
        string? Impact, string? Progress, string? NextDecision, string? FixRef, string? Verification, string? Note);

    internal static void MapBugReports(this WebApplication app)
    {
        var group = app.MapGroup("/api/bug-reports").RequireAuthorization();
        group.AddEndpointFilter(async (context, next) =>
            context.HttpContext.RequestServices.GetRequiredService<BugReportFeatures>().Available
                ? await next(context)
                : Results.Json(new { error = "Chưa bật chức năng báo lỗi. Quản trị cần nâng cấp SQLite ngoại tuyến." }, statusCode: 503));
        group.MapGet("", List);
        group.MapGet("/{id:int}", Detail);
        group.MapPost("", Create).RequireRateLimiting("bug-report-submit");
        group.MapPut("/{id:int}/triage", Triage)
            .RequireAuthorization(policy => policy.RequireRole(Roles.Admin));
    }

    private static IQueryable<BugReport> Scope(AppDb db, ClaimsPrincipal current) => current.IsInRole(Roles.Admin)
        ? db.BugReports : db.BugReports.Where(x => x.ReporterId == UserId(current));

    private static async Task<IResult> List(AppDb db, ClaimsPrincipal current, int? page, string? status, string? severity, string? area)
    {
        const int size = 30;
        var n = Math.Clamp(page ?? 1, 1, 10000);
        var q = Scope(db, current).AsNoTracking();
        if (!string.IsNullOrWhiteSpace(status)) { Choice(status, Statuses); q = q.Where(x => x.Status == status); }
        if (!string.IsNullOrWhiteSpace(severity)) { Choice(severity, Severities); q = q.Where(x => x.Severity == severity); }
        if (!string.IsNullOrWhiteSpace(area)) { Choice(area, Areas); q = q.Where(x => x.Area == area); }
        var total = await q.CountAsync();
        var rows = await q.OrderByDescending(x => x.UpdatedAt).ThenByDescending(x => x.Id)
            .Skip((n - 1) * size).Take(size)
            .Select(x => new { x.Id, x.Title, x.Area, x.Severity, x.Status, x.CaseRef, x.UpdatedAt }).ToListAsync();
        return Results.Ok(new { page = n, size, total, rows });
    }

    private static object Receipt(BugReport x) => new
    {
        x.Id, x.Title, x.Area, x.Severity, x.Steps, x.Expected, x.Actual, x.EvidenceRef, x.CaseRef,
        x.Status, x.CreatedAt, x.UpdatedAt
    };

    private static async Task<IResult> Detail(int id, AppDb db, ClaimsPrincipal current)
    {
        var x = await Scope(db, current).AsNoTracking().FirstOrDefaultAsync(r => r.Id == id);
        if (x == null) return Results.NotFound();
        var report = Receipt(x);
        if (!current.IsInRole(Roles.Admin)) return Results.Ok(new { report });
        var history = await db.BugReportEvents.AsNoTracking().Where(h => h.BugReportId == id)
            .OrderByDescending(h => h.Id).Take(50).ToListAsync();
        var ids = history.Select(h => h.ActorId).Append(x.ReporterId).Distinct().ToArray();
        var names = await db.Users.AsNoTracking().Where(u => ids.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.DisplayName);
        return Results.Ok(new
        {
            report, x.Version, reporter = names.GetValueOrDefault(x.ReporterId, "Tài khoản cũ"),
            x.RootCause, x.Impact, x.Progress, x.NextDecision, x.FixRef, x.Verification,
            nextStatuses = Next[x.Status].Prepend(x.Status),
            history = history.Select(h => new
            {
                actor = names.GetValueOrDefault(h.ActorId, "Tài khoản cũ"),
                h.PreviousStatus, h.Status, h.Severity, h.Note, h.Progress, h.FixRef, h.CreatedAt
            })
        });
    }

    private static async Task<IResult> Create(ReportInput input, AppDb db, ClaimsPrincipal current)
    {
        Need(input.OperationId != Guid.Empty, "Thiếu mã gửi báo lỗi.");
        var now = DateTime.UtcNow;
        var x = new BugReport
        {
            ReporterId = UserId(current), OperationId = input.OperationId, Title = Clean(input.Title, 140, true),
            Area = Choice(input.Area, Areas), Severity = Choice(input.Severity, Severities),
            Steps = Clean(input.Steps, 1200, true), Expected = Clean(input.Expected, 800, true),
            Actual = Clean(input.Actual, 800, true), EvidenceRef = Reference(input.EvidenceRef, 80),
            CaseRef = Reference(input.CaseRef, 60), CreatedAt = now, UpdatedAt = now
        };
        x.InitialSeverity = x.Severity;
        // Immediate writer transaction serializes retries and keeps receipt, event and audit together.
        await using var tx = await db.Database.BeginTransactionAsync();
        var old = await db.BugReports.AsNoTracking()
            .FirstOrDefaultAsync(r => r.ReporterId == x.ReporterId && r.OperationId == x.OperationId);
        if (old != null)
        {
            if (old.Title != x.Title || old.Area != x.Area || old.InitialSeverity != x.Severity || old.Steps != x.Steps ||
                old.Expected != x.Expected || old.Actual != x.Actual || old.EvidenceRef != x.EvidenceRef || old.CaseRef != x.CaseRef)
                throw new ConflictException("Mã gửi đã có nội dung khác. Mở biểu mẫu mới để gửi.");
            return Results.Ok(new { old.Id, old.Version, old.Status });
        }
        db.BugReports.Add(x);
        await db.SaveChangesAsync();
        AddEvent(db, x, x.ReporterId, "", "Gửi báo lỗi.", "Create");
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Created($"/api/bug-reports/{x.Id}", new { x.Id, x.Version, x.Status });
    }

    private static async Task<IResult> Triage(int id, TriageInput input, AppDb db, ClaimsPrincipal current)
    {
        var x = await db.BugReports.FirstOrDefaultAsync(r => r.Id == id);
        if (x == null) return Results.NotFound();
        Version(x.Version, input.Version);
        var previous = x.Status;
        var target = Choice(input.Status, Statuses);
        Need((target == previous && previous != "Closed") || Next[previous].Contains(target, StringComparer.Ordinal),
            "Không chuyển được trạng thái này. Đóng lỗi sau khi kiểm thử lại hoặc mở lại lỗi đã đóng.");
        x.Severity = Choice(input.Severity, Severities);
        x.RootCause = Clean(input.RootCause, 1200);
        x.Impact = Clean(input.Impact, 1200);
        x.Progress = Clean(input.Progress, 1200);
        x.NextDecision = Clean(input.NextDecision, 1200);
        x.FixRef = Reference(input.FixRef, 80);
        // Reopening or returning to fix invalidates the old verification.
        x.Verification = target is "Closed" or "ReadyForRetest" ? Clean(input.Verification, 1200) : "";
        if (target == "NeedsDiscussion")
            Need(x.NextDecision.Length > 0, "Ghi rõ câu hỏi hoặc phương án cần bàn.");
        if (target is "ReadyForRetest" or "Closed")
            Need(x.RootCause.Length > 0 && x.Impact.Length > 0 && x.FixRef.Length > 0,
                "Cần nguyên nhân gốc, ảnh hưởng và mã bản sửa trước khi yêu cầu kiểm thử lại.");
        if (target == "Closed")
            Need(x.Verification.Length > 0, "Ghi kết quả kiểm thử lại trước khi đóng.");
        var note = Clean(input.Note, 800, true);
        x.Status = target;
        x.UpdatedAt = DateTime.UtcNow;
        x.Version = Guid.NewGuid();
        AddEvent(db, x, UserId(current), previous, note, "Triage");
        await db.SaveChangesAsync();
        return Results.Ok(new { x.Id, x.Version, x.Status });
    }

    private static void AddEvent(AppDb db, BugReport x, string actor, string previous, string note, string action)
    {
        db.BugReportEvents.Add(new BugReportEvent
        {
            BugReportId = x.Id, ActorId = actor, PreviousStatus = previous, Status = x.Status,
            Severity = x.Severity, Note = note, Progress = x.Progress, FixRef = x.FixRef, CreatedAt = x.UpdatedAt
        });
        Audit(db, actor, action, "BugReport", x.Id);
    }

    private static string Clean(string? input, int max, bool required = false)
    {
        var value = required ? Required(input, max) : Text(input, max);
        Need(!value.Any(c => char.IsControl(c) && c is not ('\n' or '\r' or '\t')) && !SensitiveText().IsMatch(value),
            "Không nhập SĐT, CCCD, email, URL hoặc thông tin xác thực. Thay bằng mã test hoặc mô tả đã che.");
        return value;
    }

    private static string Reference(string? input, int max)
    {
        var value = Text(input, max);
        Need(value.Length == 0 || ReferencePattern().IsMatch(value),
            "Dùng mã tham chiếu nội bộ như QA-001, LOG:ABC123 hoặc GIT:abcd123, không dán link hoặc dữ liệu khách.");
        return value;
    }

    // Heuristic privacy guard, not a guarantee of anonymization. No uploads, browser dumps, or automatic capture.
    [GeneratedRegex(@"(?i)https?\s*:|www\.|data:|[^\s@]+@[^\s@]+\.[^\s@]+|(?<!\w)(?:\d[(). +\-]*){9,}|(?:bearer\s+\S+|(?:password|mật\s*khẩu|(?:api[-_ ]?)?key|secret|cookie|token)\s*[:=]\s*\S+)", RegexOptions.CultureInvariant)]
    private static partial Regex SensitiveText();

    [GeneratedRegex(@"\A(?:QA|TEST|LOG|TRACE|GIT|BUG|RUN)[-:][A-Za-z0-9]+(?:[._:\-][A-Za-z0-9]+)*\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex ReferencePattern();
}
