namespace DKHLX.Web.Domain;

public class AssignmentChange
{
    public int Id { get; set; }
    public string Scope { get; set; } = "";
    public int RecordId { get; set; }
    public string? PreviousOwnerId { get; set; }
    public string OwnerId { get; set; } = "";
    public string? ActorId { get; set; }
    public string Reason { get; set; } = "";
    public DateTime At { get; set; }
    public bool LegacyBaseline { get; set; }
}

public class ActivityChange
{
    public int Id { get; set; }
    public int ActivityId { get; set; }
    public string Action { get; set; } = "";
    public string ActorId { get; set; } = "";
    public DateTime At { get; set; }
    public DateTime? PreviousDueAt { get; set; }
    public DateTime? DueAt { get; set; }
    public string? PreviousOwnerId { get; set; }
    public string? OwnerId { get; set; }
    public string Reason { get; set; } = "";
}

public class AttributionEvent
{
    public int Id { get; set; }
    public string Kind { get; set; } = "";
    public int? LeadId { get; set; }
    public int? EnrollmentId { get; set; }
    public int? ActivityId { get; set; }
    public int? AssignmentId { get; set; }
    public string Source { get; set; } = "";
    public string ReferralSource { get; set; } = "";
    public string? OwnerId { get; set; }
    public string PerformerId { get; set; } = "";
    public string ConfirmedBy { get; set; } = "";
    public string? CreditedTo { get; set; }
    public DateTime OccurredAt { get; set; }
    public DateTime RecordedAt { get; set; }
}
