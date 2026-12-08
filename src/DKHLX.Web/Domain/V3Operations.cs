using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Domain;

[Index(nameof(PartnerId), nameof(Role), IsUnique = true)]
public sealed class V3PartnerRole
{
    public int Id { get; set; }
    public int PartnerId { get; set; }
    public string Role { get; set; } = "";
}

[Index(nameof(PartnerId), nameof(Code), IsUnique = true)]
public sealed class V3PartnerSite
{
    public int Id { get; set; }
    public int PartnerId { get; set; }
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string Address { get; set; } = "";
    public bool Active { get; set; } = true;
    public Guid Version { get; set; } = Guid.NewGuid();
}

[Index(nameof(PartnerId), nameof(ServiceCode), nameof(Revision), IsUnique = true)]
public sealed class V3Agreement
{
    public int Id { get; set; }
    public int PartnerId { get; set; }
    public string ServiceCode { get; set; } = "";
    public int? SiteId { get; set; }
    public int Revision { get; set; }
    public DateOnly StartsOn { get; set; }
    public DateOnly? EndsBefore { get; set; }
    public string TermsRef { get; set; } = "";
    public string ActorId { get; set; } = "";
    public DateTime PublishedAt { get; set; } = DateTime.UtcNow;
}

[Index(nameof(EnrollmentId), nameof(Id))]
public sealed class V3Handover
{
    public long Id { get; set; }
    public int EnrollmentId { get; set; }
    public int? PreviousPartnerId { get; set; }
    public int? PartnerId { get; set; }
    public string State { get; set; } = "";
    public string ActorId { get; set; } = "";
    public DateTime At { get; set; } = DateTime.UtcNow;
}

public sealed class V3CoursePolicy
{
    public int CourseId { get; set; }
    public int? SiteId { get; set; }
    public string Code { get; set; } = "";
    public string State { get; set; } = "Open";
    public DateTime? OpensAt { get; set; }
    public DateTime? ClosesAt { get; set; }
    public Guid Version { get; set; } = Guid.NewGuid();
}

[Index(nameof(CourseId), nameof(EnrollmentId), IsUnique = true)]
public sealed class V3CourseWait
{
    public int Id { get; set; }
    public int CourseId { get; set; }
    public int EnrollmentId { get; set; }
    public string State { get; set; } = "Waiting";
    public string ActorId { get; set; } = "";
    public DateTime At { get; set; } = DateTime.UtcNow;
    public Guid Version { get; set; } = Guid.NewGuid();
}

[Index(nameof(EnrollmentId), nameof(Id))]
public sealed class V3CourseMove
{
    public long Id { get; set; }
    public int EnrollmentId { get; set; }
    public int? PreviousCourseId { get; set; }
    public int CourseId { get; set; }
    public string ReasonCode { get; set; } = "";
    public string ActorId { get; set; } = "";
    public DateTime At { get; set; } = DateTime.UtcNow;
}

[Index(nameof(EnrollmentId), nameof(Id))]
[Index(nameof(OperationId), IsUnique = true)]
[Index(nameof(SupersedesId), IsUnique = true)]
public sealed class V3Progress
{
    public int Id { get; set; }
    public int EnrollmentId { get; set; }
    public int? StepId { get; set; }
    public int? SupersedesId { get; set; }
    public string Category { get; set; } = "";
    public string Source { get; set; } = "";
    public string Verification { get; set; } = "";
    public int? Minutes { get; set; }
    public string? EvidenceRef { get; set; }
    public DateTime OccurredAt { get; set; }
    public DateTime RecordedAt { get; set; } = DateTime.UtcNow;
    public string ActorId { get; set; } = "";
    public Guid OperationId { get; set; }
}
