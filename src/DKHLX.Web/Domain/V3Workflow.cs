using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Domain;

public sealed class V3Journey
{
    public int TemplateId { get; set; }
    public string State { get; set; } = "Draft";
    public string PolicyRef { get; set; } = "";
    public string Definition { get; set; } = "";
    public string? PublishedBy { get; set; }
    public DateTime? EffectiveAt { get; set; }
    public Guid Version { get; set; } = Guid.NewGuid();
}

[Index(nameof(EnrollmentId), nameof(Id))]
public sealed class V3StepChange
{
    public long Id { get; set; }
    public int EnrollmentId { get; set; }
    public int StepId { get; set; }
    public string From { get; set; } = "";
    public string To { get; set; } = "";
    public string ActorId { get; set; } = "";
    public string? EvidenceRef { get; set; }
    public string? ReasonCode { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}
