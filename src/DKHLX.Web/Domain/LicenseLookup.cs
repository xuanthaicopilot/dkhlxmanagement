namespace DKHLX.Web.Domain;

// A lookup is an internal service request, not a student enrollment or ledger transaction.
public sealed class LicenseLookup
{
    public int Id { get; set; }
    public int ContactId { get; set; }
    public string Fingerprint { get; set; } = "";
    public string Last4 { get; set; } = "";
    public string Scope { get; set; } = "";
    public string State { get; set; } = "Draft";
    public int Attempt { get; set; } = 1;
    public int? PreviousId { get; set; }
    public string ProtectedRetryReason { get; set; } = "";
    public string CreatedBy { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public Guid Version { get; set; }
    public int? BatchId { get; set; }
    public DateTime? SentAt { get; set; }
    public DateTime? ResultAt { get; set; }
    public string ResultKind { get; set; } = "";
    public string ProtectedResult { get; set; } = "";
    public long? CustomerFee { get; set; }
    public long? PartnerFee { get; set; }
    public long CustomerReceived { get; set; }
    public long CustomerRefunded { get; set; }
    public long PartnerPaid { get; set; }
    public bool RefundIfNotFound { get; set; }
}
public sealed class LicenseLookupBatch
{
    public int Id { get; set; }
    public Guid OperationId { get; set; }
    public string Partner { get; set; } = "";
    public string CreatedBy { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime? SentAt { get; set; }
    public DateTime? CancelledAt { get; set; }
    public int MemberCount { get; set; }
    public string MemberIds { get; set; } = "";
}
public sealed class LicenseLookupDocument
{
    public int Id { get; set; }
    public int LookupId { get; set; }
    public string Kind { get; set; } = "";
    public byte[] ProtectedBytes { get; set; } = [];
    public string CreatedBy { get; set; } = "";
    public DateTime CreatedAt { get; set; }
}
public sealed class LicenseLookupSecret
{
    public int Id { get; set; } = 1;
    public string ProtectedKey { get; set; } = "";
}
