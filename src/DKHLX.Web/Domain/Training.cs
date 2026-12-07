namespace DKHLX.Web.Domain;

public class Instructor
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Specialty { get; set; } = "";
    public bool Active { get; set; } = true;
}

public class Attendance
{
    public int SessionId { get; set; }
    public CourseSession Session { get; set; } = null!;
    public int EnrollmentId { get; set; }
    public Enrollment Enrollment { get; set; } = null!;
    public string State { get; set; } = "Present";
    public int Minutes { get; set; }
    public DateTime MarkedAt { get; set; }
    public string Method { get; set; } = "";
}

public class ExamRound
{
    public int Id { get; set; }
    public string Title { get; set; } = "";
    public string Service { get; set; } = "";
    public int? PartnerId { get; set; }
    public Partner? Partner { get; set; }
    public DateTime StartsAt { get; set; }
    public string Location { get; set; } = "";
    public Guid Version { get; set; } = Guid.NewGuid();
}

public class ExamAttempt
{
    public int Id { get; set; }
    public int EnrollmentId { get; set; }
    public Enrollment Enrollment { get; set; } = null!;
    public int RoundId { get; set; }
    public ExamRound Round { get; set; } = null!;
    public int AttemptNo { get; set; }
    public string Result { get; set; } = "Registered";
    public long FeeAgreed { get; set; }
    public DateTime? ResultAt { get; set; }
    public string Notes { get; set; } = "";
    public Guid Version { get; set; } = Guid.NewGuid();
}

public class LicenseDelivery
{
    public int EnrollmentId { get; set; }
    public Enrollment Enrollment { get; set; } = null!;
    public string LicenseNumber { get; set; } = "";
    public DateOnly IssuedOn { get; set; }
    public DateTime? DeliveredAt { get; set; }
    public string ReceivedBy { get; set; } = "";
    public string Evidence { get; set; } = "";
    public Guid Version { get; set; } = Guid.NewGuid();
}

public class TuitionInstallment
{
    public int Id { get; set; }
    public int EnrollmentId { get; set; }
    public Enrollment Enrollment { get; set; } = null!;
    public int Number { get; set; }
    public DateOnly DueOn { get; set; }
    public long Amount { get; set; }
}

public class ServicePrice
{
    public string Service { get; set; } = "";
    public long BaseCost { get; set; }
    public long DefaultQuote { get; set; }
}

public class AdvisorPrice
{
    public string Service { get; set; } = "";
    public string AdvisorId { get; set; } = "";
    public long Quote { get; set; }
}

public class LiveSessionCost
{
    public int LiveSessionId { get; set; }
    public long Amount { get; set; }
}

public class OfficeAutomationRun
{
    public long Id { get; set; }
    public int? EnrollmentId { get; set; }
    public string Trigger { get; set; } = "";
    public string Key { get; set; } = "";
    public string Result { get; set; } = "";
    public DateTime At { get; set; } = DateTime.UtcNow;
}

public class CustomerNotice
{
    public Guid Id { get; set; }
    public int? LeadId { get; set; }
    public int? EnrollmentId { get; set; }
    public int ContactId { get; set; }
    public string Channel { get; set; } = "";
    public string Template { get; set; } = "";
    public string Content { get; set; } = "";
    public string State { get; set; } = "Draft";
    public string Actor { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? DeliveredAt { get; set; }
    public string Result { get; set; } = "";
}
