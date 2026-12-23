using System.Globalization;
using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private static readonly (string Code, string Title, bool Required)[] StandardDocuments =
    [
        ("identity", "CCCD", true), ("health", "Giấy khám sức khỏe", true),
        ("photo", "Ảnh hồ sơ", true), ("license", "Bằng lái hiện có (nếu cần)", false)
    ];

    private static async Task AddStandardDocuments(AppDb db, Enrollment enrollment)
    {
        if (await V3.SchemaAvailable(db) && await db.V3DocumentStates.AnyAsync(s => s.TemplateId != null
            && db.Documents.Any(d => d.Id == s.DocumentId && d.EnrollmentId == enrollment.Id))) return;
        var recordId = enrollment.Id.ToString();
        if (await db.AuditLogs.AnyAsync(x=>x.Entity=="ServiceDocumentChecklist" && x.Action=="Snapshot" && x.RecordId==recordId)
            && await db.Documents.AnyAsync(d=>d.EnrollmentId==enrollment.Id)) return;
        var codes = await db.Documents.Where(x => x.EnrollmentId == enrollment.Id).Select(x => x.Code).ToListAsync();
        var checklist = InitialServiceDocuments(enrollment.Service)?.Select(d => (d.Code, d.Title, d.Required)) ?? StandardDocuments;
        foreach (var (code, title, required) in checklist.Where(x => !codes.Contains(x.Code)))
            db.Documents.Add(new DocumentCheck { EnrollmentId = enrollment.Id, Code = code, Title = title,
                Required = required || code == "license" && enrollment.Service == "Nâng hạng" });
    }

    internal static async Task RequireDocuments(AppDb db, int enrollmentId)
    {
        Need(await db.Documents.AnyAsync(d => d.EnrollmentId == enrollmentId && d.Required),
            "Khởi tạo checklist chuẩn trước khi xếp lớp hoặc đăng ký thi.");
        Need(!await db.Documents.AnyAsync(d => d.EnrollmentId == enrollmentId && d.Required && !d.Complete),
            "Hoàn thiện giấy tờ bắt buộc trước khi xếp lớp hoặc đăng ký thi.");
        if (await V3.SchemaAvailable(db))
        {
            var today = LocalDay;
            Need(!await db.V3DocumentStates.AnyAsync(s => s.ExpiresOn < today
                && db.Documents.Any(d => d.Id == s.DocumentId && d.EnrollmentId == enrollmentId && d.Required)),
                "Giấy tờ bắt buộc đã hết hạn.");
        }
    }

    private record InstructorInput(string? Name, string? Specialty, bool Active);
    private record AttendanceInput(string? State, int Minutes);
    private record ExamRoundInput(string? Title, string? Service, int? PartnerId, DateTime StartsAt, string? Location, Guid Version);
    private record ExamRegistration(int EnrollmentId, long FeeAgreed);
    private record ExamResult(string? Result, string? Notes, Guid Version);
    private record LicenseInput(string? Number, DateOnly IssuedOn, DateTimeOffset? DeliveredAt, string? ReceivedBy, string? Evidence, Guid? Version);
    private record LeaveInput(DateOnly? Until, string? Reason, Guid Version);
    private record AttendanceToken(string? Token);

    private static void MapTraining(RouteGroupBuilder a, RouteGroupBuilder staff)
    {
        var coordination = a.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Coordinator));
        coordination.MapGet("/instructors", async (AppDb db) => await db.Instructors.OrderBy(x => x.Name).ToListAsync());
        coordination.MapPost("/instructors", (InstructorInput i, AppDb db, ClaimsPrincipal user) => SaveInstructor(null, i, db, user));
        coordination.MapPut("/instructors/{id:int}", (int id, InstructorInput i, AppDb db, ClaimsPrincipal user) => SaveInstructor(id, i, db, user));

        coordination.MapGet("/sessions/{id:int}/attendance", GetAttendance);
        coordination.MapPut("/sessions/{id:int}/attendance/{enrollmentId:int}", MarkAttendance);
        coordination.MapPost("/sessions/{id:int}/attendance-code", async (int id, AppDb db, IDataProtectionProvider dp) =>
        {
            var session = await db.Sessions.FindAsync(id);
            if (session == null) return Results.NotFound();
            Need(Now >= session.StartAt.AddMinutes(-15) && Now <= session.EndAt, "Mở điểm danh từ 15 phút trước giờ học đến hết buổi.");
            var ends = session.EndAt < Now.AddMinutes(10) ? session.EndAt : Now.AddMinutes(10);
            var nonce = SignedAttendance(dp).Protect(id.ToString(CultureInfo.InvariantCulture),
                new DateTimeOffset(DateTime.SpecifyKind(ends, DateTimeKind.Utc)));
            return Results.Ok(new { token = nonce, expiresAt = ends });
        });
        a.MapPost("/portal/attendance", async (AttendanceToken input, AppDb db, ClaimsPrincipal user, IDataProtectionProvider dp) =>
        {
            var token = Required(input.Token, 512);
            int sessionId;
            try { sessionId = int.Parse(SignedAttendance(dp).Unprotect(token), CultureInfo.InvariantCulture); }
            catch (System.Security.Cryptography.CryptographicException) { return Results.BadRequest(new { error = "Mã điểm danh hết hạn hoặc không hợp lệ." }); }
            await using var tx = await db.Database.BeginTransactionAsync();
            var session = await db.Sessions.FindAsync(sessionId);
            if (session == null) return Results.NotFound();
            var contact = await db.Users.Where(x => x.Id == Actor(user)).Select(x => x.ContactId).SingleAsync();
            var eligible = await db.Enrollments.Where(x => contact.HasValue && x.ContactId == contact &&
                x.CourseId == session.CourseId && x.Status == "Active").Take(2).ToListAsync();
            Need(eligible.Count == 1, "Không tìm thấy đúng một ghi danh đang học cho buổi này.");
            Need(!eligible[0].LeaveUntil.HasValue || eligible[0].LeaveUntil < LocalDay, "Hồ sơ đang bảo lưu.");
            if (await db.Attendance.FindAsync(sessionId, eligible[0].Id) == null)
            {
                db.Attendance.Add(new Attendance { SessionId = sessionId, EnrollmentId = eligible[0].Id,
                    State = "Present", MarkedAt = Now, Method = "QR", Minutes = 0 });
                Audit(db, Actor(user), "CheckIn", "Attendance", sessionId);
                await db.SaveChangesAsync();
            }
            await tx.CommitAsync();
            return Results.Ok();
        }).RequireAuthorization(p => p.RequireRole(Roles.Student));

        coordination.MapGet("/exam-rounds", async (AppDb db) => await db.ExamRounds.AsNoTracking()
            .OrderByDescending(x => x.StartsAt).Select(x => new { x.Id, x.Title, x.Service, x.PartnerId, x.StartsAt,
                x.Location, x.Version, registrations = db.ExamAttempts.Count(a => a.RoundId == x.Id) }).ToListAsync());
        coordination.MapPost("/exam-rounds", (ExamRoundInput i, AppDb db, ClaimsPrincipal u) => SaveRound(null, i, db, u));
        coordination.MapPut("/exam-rounds/{id:int}", (int id, ExamRoundInput i, AppDb db, ClaimsPrincipal u) => SaveRound(id, i, db, u));
        coordination.MapGet("/exam-rounds/{id:int}/attempts", async (int id, AppDb db, ClaimsPrincipal u) =>
            await ExamList(db.ExamAttempts.Where(x => x.RoundId == id && Enrollments(db, u).Any(e => e.Id == x.EnrollmentId))));
        coordination.MapPost("/exam-rounds/{id:int}/attempts", RegisterExam);
        coordination.MapPut("/exam-attempts/{id:int}", SaveResult);
        staff.MapGet("/enrollments/{id:int}/training", async (int id, AppDb db, ClaimsPrincipal u) =>
        {
            if (!await Enrollments(db, u).AnyAsync(x => x.Id == id)) return Results.NotFound();
            return Results.Ok(new { exams = await ExamList(db.ExamAttempts.Where(x => x.EnrollmentId == id)),
                license = await db.Licenses.FindAsync(id), attendance = await db.Attendance.Where(x => x.EnrollmentId == id)
                    .OrderByDescending(x => x.Session.StartAt).Select(x => new { x.Session.Title, x.Session.Format,
                        x.Session.StartAt, x.State, x.Minutes, x.Method }).ToListAsync() });
        });
        coordination.MapPut("/enrollments/{id:int}/license", SaveLicense);
        staff.MapPut("/enrollments/{id:int}/leave", SaveLeave);
        staff.MapPost("/enrollments/{id:int}/documents/standard", async (int id, AppDb db, ClaimsPrincipal u) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync();
            var e = await Enrollments(db, u).SingleOrDefaultAsync(x => x.Id == id && (x.Status == "Pending" || x.Status == "Active"));
            if (e == null) return Results.NotFound();
            await AddStandardDocuments(db, e);
            await db.SaveChangesAsync();
            await SyncDocuments(db, e, Actor(u));
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok();
        });
    }

    private static ITimeLimitedDataProtector SignedAttendance(IDataProtectionProvider provider) =>
        provider.CreateProtector("dkhlx-attendance-v1").ToTimeLimitedDataProtector();

    private static async Task<IResult> SaveInstructor(int? id, InstructorInput input, AppDb db, ClaimsPrincipal user)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var instructor = id.HasValue ? await db.Instructors.FindAsync(id.Value) : new Instructor();
        if (instructor == null) return Results.NotFound();
        instructor.Name = Required(input.Name);
        instructor.Specialty = Text(input.Specialty);
        instructor.Active = input.Active;
        if (!id.HasValue) db.Instructors.Add(instructor);
        await db.SaveChangesAsync();
        Audit(db, Actor(user), id.HasValue ? "Update" : "Create", "Instructor", instructor.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { instructor.Id });
    }

    private static async Task<IResult> GetAttendance(int id, AppDb db)
    {
        var session = await db.Sessions.FindAsync(id);
        if (session == null) return Results.NotFound();
        var roster = await db.Enrollments.Where(x => x.CourseId == session.CourseId && x.Status != "Cancelled")
            .Select(x => new { x.Id, x.Contact.Name, x.Status, x.LeaveUntil,
                mark = db.Attendance.Where(a => a.SessionId == id && a.EnrollmentId == x.Id)
                    .Select(a => new { a.State, a.Minutes, a.Method, a.MarkedAt }).FirstOrDefault() }).ToListAsync();
        return Results.Ok(new { session.Id, session.Title, session.StartAt, session.EndAt, roster });
    }

    private static async Task<IResult> MarkAttendance(int id, int enrollmentId, AttendanceInput input, AppDb db, ClaimsPrincipal user)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var session = await db.Sessions.FindAsync(id);
        if (session == null || !await db.Enrollments.AnyAsync(x => x.Id == enrollmentId && x.CourseId == session.CourseId && x.Status != "Cancelled"))
            return Results.NotFound();
        var state = Choice(input.State, ["Present", "Absent", "Excused"]);
        Need(input.Minutes >= 0 && input.Minutes <= (session.EndAt - session.StartAt).TotalMinutes &&
            (state == "Present" || input.Minutes == 0), "Số phút không phù hợp với buổi học.");
        var item = await db.Attendance.FindAsync(id, enrollmentId);
        if (item == null) db.Attendance.Add(item = new Attendance { SessionId = id, EnrollmentId = enrollmentId });
        AuditChange(db, user, "Attendance", $"{id}/{enrollmentId}", new { item.State, item.Minutes }, new { State = state, input.Minutes });
        item.State = state;
        item.Minutes = input.Minutes;
        item.MarkedAt = Now;
        item.Method = "Staff";
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok();
    }

    private static async Task<IResult> SaveRound(int? id, ExamRoundInput input, AppDb db, ClaimsPrincipal user)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var round = id.HasValue ? await db.ExamRounds.FindAsync(id.Value) : new ExamRound();
        if (round == null) return Results.NotFound();
        if (id.HasValue && await V3.SchemaAvailable(db) && await db.V3ExamPolicies.AnyAsync(x => x.RoundId == id)) return Results.Conflict(new { error = "Quản lý đợt sát hạch này trong V3." });
        var service = Choice(input.Service, ServiceCodes);
        var startsAt = Utc(input.StartsAt);
        Need(startsAt.Year >= 2000, "Nhập lịch thi hợp lệ.");
        if (id.HasValue)
        {
            Version(round.Version, input.Version);
            var attempts = db.ExamAttempts.Where(x => x.RoundId == id.Value);
            if (await attempts.AnyAsync())
                Need(service == round.Service && input.PartnerId == round.PartnerId, "Đợt thi đã có thí sinh.");
            if (await attempts.AnyAsync(x => x.Result != "Registered"))
                Need(startsAt == round.StartsAt, "Đợt thi đã ghi kết quả, giữ nguyên thời điểm.");
        }
        if (input.PartnerId.HasValue)
            Need(await db.Partners.AnyAsync(x => x.Id == input.PartnerId && x.Active), "Đối tác không hoạt động.");
        round.Title = Required(input.Title);
        round.Service = service;
        round.PartnerId = input.PartnerId;
        round.StartsAt = startsAt;
        round.Location = Text(input.Location, 300);
        round.Version = Guid.NewGuid();
        if (!id.HasValue) db.ExamRounds.Add(round);
        await db.SaveChangesAsync();
        Audit(db, Actor(user), id.HasValue ? "Update" : "Create", "ExamRound", round.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { round.Id });
    }

    private static async Task<object> ExamList(IQueryable<ExamAttempt> query) => await query.OrderByDescending(x => x.Round.StartsAt)
        .Select(x => new { x.Id, x.EnrollmentId, name = x.Enrollment.Contact.Name, x.RoundId, round = x.Round.Title,
            x.Round.StartsAt, x.Round.Location, x.AttemptNo, x.Result, x.FeeAgreed, x.ResultAt, x.Notes, x.Version }).ToListAsync();

    private static async Task<IResult> RegisterExam(int id, ExamRegistration input, AppDb db, ClaimsPrincipal user)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var round = await db.ExamRounds.FindAsync(id);
        var enrollment = await Enrollments(db, user).SingleOrDefaultAsync(x => x.Id == input.EnrollmentId);
        if (round == null || enrollment == null) return Results.NotFound();
        if (await V3.SchemaAvailable(db) && await db.V3ExamPolicies.AnyAsync(x => x.RoundId == id)) return Results.Conflict(new { error = "Đăng ký đợt sát hạch này trong V3." });
        Need(enrollment.Status is "Pending" or "Active", "Hồ sơ đã đóng.");
        Need(enrollment.LeaveUntil == null || enrollment.LeaveUntil < DateOnly.FromDateTime(round.StartsAt.AddHours(7)), "Hồ sơ bảo lưu đến ngày thi.");
        Need(round.StartsAt >= Now, "Đợt thi đã bắt đầu.");
        Need(enrollment.Service == round.Service && (round.PartnerId == null || enrollment.PartnerId == round.PartnerId), "Đợt thi không phù hợp hồ sơ.");
        await RequireDocuments(db, enrollment.Id);
        var history = db.ExamAttempts.Where(x => x.EnrollmentId == enrollment.Id);
        Need(!await history.AnyAsync(x => x.RoundId == id || x.Result == "Registered" || x.Result == "Passed"),
            "Hồ sơ đã đăng ký, đang chờ kết quả hoặc đã đạt.");
        var attempt = (await history.MaxAsync(x => (int?)x.AttemptNo) ?? 0) + 1;
        Need(input.FeeAgreed == 0 || attempt > 1, "Phí thi lại chỉ áp dụng từ lượt thứ hai.");
        var row = new ExamAttempt { EnrollmentId = enrollment.Id, RoundId = id, AttemptNo = attempt, FeeAgreed = Money(input.FeeAgreed) };
        db.ExamAttempts.Add(row);
        await db.SaveChangesAsync();
        Audit(db, Actor(user), "RegisterExam", "ExamAttempt", row.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { row.Id, row.AttemptNo });
    }

    private static async Task<IResult> SaveResult(int id, ExamResult input, AppDb db, ClaimsPrincipal user)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var row = await db.ExamAttempts.Include(x => x.Round).SingleOrDefaultAsync(x => x.Id == id &&
            Enrollments(db, user).Any(e => e.Id == x.EnrollmentId && (e.Status == "Active" || e.Status == "Pending")));
        if (row == null) return Results.NotFound();
        if (await V3.SchemaAvailable(db) && await db.V3ExamRegistrations.AnyAsync(x => x.AttemptId == id))
            return Results.Conflict(new { error = "Ghi kết quả xác minh trong V3." });
        Version(row.Version, input.Version);
        var result = Choice(input.Result, ["Passed", "Failed", "Absent", "Withdrawn"]);
        Need(result == "Withdrawn" || Now >= row.Round.StartsAt, "Chỉ nhập kết quả khi đợt thi đã bắt đầu.");
        if(result=="Passed")await RequireDocuments(db,row.EnrollmentId);
        Need(!await db.ExamAttempts.AnyAsync(x => x.EnrollmentId == row.EnrollmentId && x.AttemptNo > row.AttemptNo),
            "Hồ sơ đã có lượt thi sau.");
        Need(result == "Passed" || !await db.Licenses.AnyAsync(x => x.EnrollmentId == row.EnrollmentId), "Hồ sơ đã có thông tin cấp bằng.");
        AuditChange(db, user, "ExamAttempt", id, new { row.Result }, new { Result = result });
        row.Result = result;
        row.Notes = Text(input.Notes, 1000);
        row.ResultAt = Now;
        row.Version = Guid.NewGuid();
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok();
    }

    private static async Task<IResult> SaveLicense(int id, LicenseInput input, AppDb db, ClaimsPrincipal user)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        if (!await Enrollments(db, user).AnyAsync(x => x.Id == id && x.Status != "Cancelled")) return Results.NotFound();
        if (await V3.SchemaAvailable(db) && await db.ExamAttempts.AnyAsync(x => x.EnrollmentId == id
            && db.V3ExamRegistrations.Any(r => r.AttemptId == x.Id)))
            return Results.Conflict(new { error = "Dùng chức năng theo dõi GPLX bằng mã tham chiếu trong V3." });
        var passAt = await db.ExamAttempts.Where(x => x.EnrollmentId == id && x.Result == "Passed").MaxAsync(x => x.ResultAt);
        Need(passAt.HasValue, "Cần có kết quả đạt trước khi ghi nhận cấp bằng.");
        Need(input.IssuedOn >= DateOnly.FromDateTime(passAt!.Value.AddHours(7)) && input.IssuedOn <= LocalDay, "Ngày cấp bằng không hợp lệ.");
        var number = Required(input.Number, 60).ToUpperInvariant();
        Need(!await db.Licenses.AnyAsync(x => x.EnrollmentId != id && x.LicenseNumber == number), "Số bằng đã được ghi ở hồ sơ khác.");
        var item = await db.Licenses.FindAsync(id);
        if (item == null)
        {
            Need(!input.Version.HasValue, "Tải lại hồ sơ cấp bằng.");
            db.Licenses.Add(item = new LicenseDelivery { EnrollmentId = id });
        }
        else
        {
            Version(item.Version, input.Version ?? Guid.Empty);
            Need(!item.DeliveredAt.HasValue || IsAdmin(user), "Chỉ quản trị được sửa bàn giao đã ký nhận.");
        }
        var delivered = input.DeliveredAt?.UtcDateTime;
        Need(!delivered.HasValue || delivered >= StartOfLocalDay(input.IssuedOn) && delivered <= Now, "Thời điểm bàn giao không hợp lệ.");
        AuditChange(db, user, "LicenseDelivery", id, new { item.IssuedOn, item.DeliveredAt }, new { input.IssuedOn, DeliveredAt = delivered });
        item.IssuedOn = input.IssuedOn;
        item.LicenseNumber = number;
        item.DeliveredAt = delivered;
        item.ReceivedBy = delivered.HasValue ? Required(input.ReceivedBy, 120) : "";
        item.Evidence = delivered.HasValue ? Required(input.Evidence, 500) : "";
        item.Version = Guid.NewGuid();
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok();
    }

    private static async Task<IResult> SaveLeave(int id, LeaveInput input, AppDb db, ClaimsPrincipal user)
    {
        var row = await Enrollments(db, user).SingleOrDefaultAsync(x => x.Id == id && (x.Status == "Pending" || x.Status == "Active"));
        if (row == null) return Results.NotFound();
        Version(row.Version, input.Version);
        Need(input.Until == null || input.Until >= LocalDay, "Hạn bảo lưu phải từ hôm nay.");
        AuditChange(db, user, "EnrollmentLeave", id, new { row.LeaveUntil }, new { LeaveUntil = input.Until });
        row.LeaveUntil = input.Until;
        row.LeaveReason = input.Until.HasValue ? Required(input.Reason, 500) : "";
        row.Version = Guid.NewGuid();
        await db.SaveChangesAsync();
        return Results.Ok();
    }

    private static void AuditChange(AppDb db, ClaimsPrincipal user, string entity, object id, object before, object after) =>
        db.AuditLogs.Add(new AuditLog { ActorId = Actor(user), Entity = entity, Action = "Update",
            RecordId = id.ToString() ?? "", Detail = System.Text.Json.JsonSerializer.Serialize(new { before, after }) });

    internal static async Task SyncDocuments(AppDb db, Enrollment row, string actor)
    {
        var key = $"document-checklist:{row.Id}";
        var task = await db.Activities.FirstOrDefaultAsync(x => x.SourceKey == key && !x.Done);
        var missing = await db.Documents.AnyAsync(x => x.EnrollmentId == row.Id && x.Required && !x.Complete);
        if (missing && task == null)
            db.Activities.Add(new Activity { EnrollmentId = row.Id, OwnerId = row.OwnerId, Kind = "Document",
                Title = "Bổ sung giấy tờ bắt buộc", SourceKey = key, CreatedBy = actor, DueAt = Now.AddDays(2) });
        if (!missing && task != null)
        {
            Workflows.Close(task, actor, "Completed", "Checklist giấy tờ bắt buộc đã hoàn thiện");
            Workflows.History(db, task, "DocumentsCompleted", actor, task.DueAt, task.OwnerId, task.Reason);
        }
    }
}
