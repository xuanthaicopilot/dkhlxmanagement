namespace DKHLX.Web.Domain;

public sealed class ServiceDefinition
{
    public string Code { get; set; } = "";
    public string LegacyCode { get; set; } = "";
    public string Name { get; set; } = "";
    public string Category { get; set; } = "";
    public bool Active { get; set; } = true;
}

public sealed class V3SchemaHistory
{
    public int Id { get; set; } = 1;
    public int FromVersion { get; set; }
    public int ToVersion { get; set; }
    public string ScriptHash { get; set; } = "";
    public string Build { get; set; } = "";
    public DateTime AppliedAt { get; set; }
}

public sealed class V3Audit
{
    public long Id { get; set; }
    public string ActorId { get; set; } = "";
    public string Action { get; set; } = "";
    public string Scope { get; set; } = "";
    public string TraceId { get; set; } = "";
    public int RecordId { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

public sealed class V3DocumentTemplate
{
    public int Id { get; set; }
    public string ServiceCode { get; set; } = "";
    public int Revision { get; set; }
    public DateTime EffectiveAt { get; set; }
    public string PolicyRef { get; set; } = "";
    public string PublishedBy { get; set; } = "";
    public DateTime PublishedAt { get; set; }
    public string Checklist { get; set; } = "";
}

public sealed class V3DocumentStatus
{
    public int DocumentId { get; set; }
    public int? TemplateId { get; set; }
    public string Status { get; set; } = "Missing";
    public DateOnly? ExpiresOn { get; set; }
    public string? EvidenceRef { get; set; }
    public string? Reason { get; set; }
    public DateTime? VerifiedAt { get; set; }
    public string? VerifiedBy { get; set; }
    public Guid Version { get; set; } = Guid.NewGuid();
}
