namespace DKHLX.Web.Domain;

public sealed class BugReport
{
    public int Id { get; set; }
    public string ReporterId { get; set; } = "";
    public Guid OperationId { get; set; }
    public string Title { get; set; } = "";
    public string Area { get; set; } = "";
    public string Severity { get; set; } = "";
    public string InitialSeverity { get; set; } = "";
    public string Steps { get; set; } = "";
    public string Expected { get; set; } = "";
    public string Actual { get; set; } = "";
    public string EvidenceRef { get; set; } = "";
    public string CaseRef { get; set; } = "";
    public string Status { get; set; } = "New";
    public string RootCause { get; set; } = "";
    public string Impact { get; set; } = "";
    public string Progress { get; set; } = "";
    public string NextDecision { get; set; } = "";
    public string FixRef { get; set; } = "";
    public string Verification { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public Guid Version { get; set; } = Guid.NewGuid();
}

public sealed class BugReportEvent
{
    public int Id { get; set; }
    public int BugReportId { get; set; }
    public string ActorId { get; set; } = "";
    public string PreviousStatus { get; set; } = "";
    public string Status { get; set; } = "";
    public string Severity { get; set; } = "";
    public string Note { get; set; } = "";
    public string Progress { get; set; } = "";
    public string FixRef { get; set; } = "";
    public DateTime CreatedAt { get; set; }
}
