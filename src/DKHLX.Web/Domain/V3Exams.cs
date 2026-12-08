using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Domain;

public sealed class V3ExamPolicy
{
    public int RoundId { get; set; }
    public int? SiteId { get; set; }
    public int? Capacity { get; set; }
    public string State { get; set; } = "Planned";
    public string SourceRef { get; set; } = "";
    public string PolicyRef { get; set; } = "";
    public string Components { get; set; } = "";
}

[Index(nameof(OperationId), IsUnique = true)]
public sealed class V3ExamRegistration
{
    public int AttemptId { get; set; }
    public int? PriorAttemptId { get; set; }
    public Guid OperationId { get; set; }
    public string ActorId { get; set; } = "";
}

[Index(nameof(AttemptId), nameof(Id))]
[Index(nameof(SupersedesId), IsUnique = true)]
public sealed class V3ExamResult
{
    public int Id { get; set; }
    public int AttemptId { get; set; }
    public int? SupersedesId { get; set; }
    public string Outcome { get; set; } = "";
    public string Components { get; set; } = "";
    public string? EvidenceRef { get; set; }
    public string ActorId { get; set; } = "";
    public DateTime At { get; set; } = DateTime.UtcNow;
}

[Index(nameof(EnrollmentId), nameof(Id))]
public sealed class V3LicenseEvent
{
    public int Id { get; set; }
    public int EnrollmentId { get; set; }
    public string State { get; set; } = "";
    public string EvidenceRef { get; set; } = "";
    public string ActorId { get; set; } = "";
    public DateTime At { get; set; } = DateTime.UtcNow;
}
