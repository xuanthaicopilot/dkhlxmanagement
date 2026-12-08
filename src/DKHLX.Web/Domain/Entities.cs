using Microsoft.AspNetCore.Identity;

namespace DKHLX.Web.Domain;

public static class Roles
{
    public const string Admin = "Admin", Advisor = "Advisor", Coordinator = "Coordinator", Finance = "Finance", Student = "Student", Partner = "Partner";
    public static readonly string[] All = [Admin, Advisor, Coordinator, Finance, Student, Partner];
}
public class AppUser : IdentityUser
{
    public string DisplayName { get; set; } = "";
    public int? ContactId { get; set; }
    public int? PartnerId { get; set; }
    public bool Disabled { get; set; }
}
public class Contact
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Phone { get; set; } = "";
    public string Email { get; set; } = "";
    public string Area { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? LastInteractionAt { get; set; }
    public DateTime? ConsentAt { get; set; }
    public string ConsentEvidence { get; set; } = "";
    public string ConsentChannel { get; set; } = "";
    [System.Text.Json.Serialization.JsonIgnore]
    public string? IdentityFingerprint { get; set; }
}
public class Lead
{
    public int Id { get; set; }
    public int ContactId { get; set; }
    public Contact Contact { get; set; } = null!;
    public string Service { get; set; } = "";
    public string Source { get; set; } = "";
    public string Campaign { get; set; } = "";
    public string LostReason { get; set; } = "";
    public int Score { get; set; }
    public string Grade { get; set; } = "Unqualified";
    public bool ManualGrade { get; set; }
    public DateTime? LastInteractionAt { get; set; }
    public string ReferralSource { get; set; } = "";
    public string Status { get; set; } = "New";
    public string Notes { get; set; } = "";
    public string OwnerId { get; set; } = "";
    public DateTime? FollowUpAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public string? ExternalId { get; set; }
    public Guid Version { get; set; } = Guid.NewGuid();
}
public class Partner
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Phone { get; set; } = "";
    public string Address { get; set; } = "";
    public string Notes { get; set; } = "";
    public bool Active { get; set; } = true;
}
public class Course
{
    public int Id { get; set; }
    public int PartnerId { get; set; }
    public Partner Partner { get; set; } = null!;
    public string Name { get; set; } = "";
    public string Service { get; set; } = "";
    public DateTime StartAt { get; set; }
    public DateTime? EndAt { get; set; }
    public int Capacity { get; set; }
    public bool Active { get; set; } = true;
}
public class CourseSession
{
    public int Id { get; set; }
    public int CourseId { get; set; }
    public Course Course { get; set; } = null!;
    public string Title { get; set; } = "";
    public string Location { get; set; } = "";
    public DateTime StartAt { get; set; }
    public DateTime EndAt { get; set; }
    public int? InstructorId { get; set; }
    public Instructor? Instructor { get; set; }
    public string Format { get; set; } = "Theory";
}
public class JourneyTemplate
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Service { get; set; } = "";
    public int Version { get; set; } = 1;
    public bool Active { get; set; } = true;
    public int? PreviousId { get; set; }
    public List<TemplateStep> Steps { get; set; } = [];
}
public class TemplateStep
{
    public int Id { get; set; }
    public int JourneyTemplateId { get; set; }
    public string Title { get; set; } = "";
    public int Position { get; set; }
    public int? DueDays { get; set; }
}
public class Enrollment
{
    public int Id { get; set; }
    public int ContactId { get; set; }
    public Contact Contact { get; set; } = null!;
    public int? LeadId { get; set; }
    public int? PartnerId { get; set; }
    public Partner? Partner { get; set; }
    public int? CourseId { get; set; }
    public int? RequestedCourseId { get; set; }
    public Course? Course { get; set; }
    public int JourneyTemplateId { get; set; }
    public JourneyTemplate JourneyTemplate { get; set; } = null!;
    public string Service { get; set; } = "";
    public string OwnerId { get; set; } = "";
    public string Status { get; set; } = "Pending";
    public string HandoverStatus { get; set; } = "NotSent";
    public string HandoverEvidence { get; set; } = "";
    public DateTime? HandoverAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public long TuitionAgreed { get; set; }
    public long? BaseCostAgreed { get; set; }
    public DateOnly? TuitionDueOn { get; set; }
    public DateOnly? LeaveUntil { get; set; }
    public string LeaveReason { get; set; } = "";
    public long ReferralAgreed { get; set; }
    public Guid Version { get; set; } = Guid.NewGuid();
    public List<StudentStep> Steps { get; set; } = [];
}
public class StudentStep
{
    public int Id { get; set; }
    public int EnrollmentId { get; set; }
    public Enrollment Enrollment { get; set; } = null!;
    public string Title { get; set; } = "";
    public int Position { get; set; }
    public string Status { get; set; } = "Pending";
    public DateTime? DueAt { get; set; }
    public DateTime? CompletedAt { get; set; }
    public string Notes { get; set; } = "";
    public Guid Version { get; set; } = Guid.NewGuid();
}
public class Activity
{
    public int Id { get; set; }
    public int? LeadId { get; set; }
    public Lead? Lead { get; set; }
    public int? EnrollmentId { get; set; }
    public Enrollment? Enrollment { get; set; }
    public string OwnerId { get; set; } = "";
    public string Title { get; set; } = "";
    public string Kind { get; set; } = "FollowUp";
    public string Notes { get; set; } = "";
    public DateTime? DueAt { get; set; }
    public bool Done { get; set; }
    public string State { get; set; } = "Open";
    public string? CreatedBy { get; set; }
    public string? PerformedBy { get; set; }
    public string? ClosedBy { get; set; }
    public DateTime? OriginalDueAt { get; set; }
    public DateTime? ActualAt { get; set; }
    public DateTime? ReviewAt { get; set; }
    public string Reason { get; set; } = "";
    public string NextStep { get; set; } = "";
    public string? Outcome { get; set; }
    public string? SourceKey { get; set; }
    public int? PreviousActivityId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? CompletedAt { get; set; }
    public Guid Version { get; set; } = Guid.NewGuid();
}
public class Payment
{
    public int Id { get; set; }
    public int EnrollmentId { get; set; }
    public Enrollment Enrollment { get; set; } = null!;
    public string Kind { get; set; } = "TuitionReceipt";
    public string Recipient { get; set; } = "DKHLX";
    public string Method { get; set; } = "Unclassified";
    public int? ExamAttemptId { get; set; }
    public long Amount { get; set; }
    public string Reference { get; set; } = "";
    public string Notes { get; set; } = "";
    public DateTime PaidAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public string CreatedBy { get; set; } = "";
    public string OperationId { get; set; } = "";
}
public class DocumentCheck
{
    public int Id { get; set; }
    public int EnrollmentId { get; set; }
    public Enrollment Enrollment { get; set; } = null!;
    public string Title { get; set; } = "";
    public string Code { get; set; } = "";
    public bool Required { get; set; }
    public bool Complete { get; set; }
    public DateTime? CompletedAt { get; set; }
}
public class AuditLog
{
    public long Id { get; set; }
    public string ActorId { get; set; } = "";
    public string Action { get; set; } = "";
    public string Entity { get; set; } = "";
    public string RecordId { get; set; } = "";
    public string Detail { get; set; } = "";
    public DateTime At { get; set; } = DateTime.UtcNow;
}
public class SchemaInfo
{
    public int Id { get; set; } = 1;
    public const int LegacyVersion = 7, CurrentVersion = 8;
    public int Version { get; set; } = CurrentVersion;
}
