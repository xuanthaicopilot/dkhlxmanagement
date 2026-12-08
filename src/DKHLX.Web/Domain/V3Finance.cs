using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Domain;

[Index(nameof(ServiceCode), nameof(PartnerId), nameof(SiteId), nameof(StartsOn))]
public sealed class V3Price
{
    public int Id { get; set; }
    public string ServiceCode { get; set; } = "";
    public int? PartnerId { get; set; }
    public int? SiteId { get; set; }
    public int Revision { get; set; }
    public long Tuition { get; set; }
    public long Referral { get; set; }
    public long? BaseCost { get; set; }
    public string TermsRef { get; set; } = "";
    public DateOnly StartsOn { get; set; }
    public DateOnly? EndsBefore { get; set; }
    public string ActorId { get; set; } = "";
    public DateTime PublishedAt { get; set; } = DateTime.UtcNow;
}

public sealed class V3EnrollmentTerms
{
    public int EnrollmentId { get; set; }
    public int? PriceId { get; set; }
    public int? AgreementId { get; set; }
    public long Tuition { get; set; }
    public long Referral { get; set; }
    public long? BaseCost { get; set; }
    public string Source { get; set; } = "";
    public string? ReasonRef { get; set; }
    public DateTime CapturedAt { get; set; } = DateTime.UtcNow;
}

[Index(nameof(OperationId), IsUnique = true)]
[Index(nameof(EnrollmentId), nameof(Id))]
public sealed class V3ReceivableChange
{
    public int Id { get; set; }
    public int EnrollmentId { get; set; }
    public long Amount { get; set; }
    public string ReasonRef { get; set; } = "";
    public string ActorId { get; set; } = "";
    public Guid OperationId { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

[Index(nameof(PartnerId), nameof(From), nameof(To))]
public sealed class V3Settlement
{
    public int Id { get; set; }
    public int PartnerId { get; set; }
    public DateOnly From { get; set; }
    public DateOnly To { get; set; }
    public string State { get; set; } = "Draft";
    public string PreparedBy { get; set; } = "";
    public string? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public DateTime? ClosedAt { get; set; }
    public Guid Version { get; set; } = Guid.NewGuid();
}

[Index(nameof(PaymentId), IsUnique = true)]
public sealed class V3SettlementLine
{
    public int Id { get; set; }
    public int SettlementId { get; set; }
    public int PaymentId { get; set; }
    public long SignedAmount { get; set; }
    public string Kind { get; set; } = "";
    public string Recipient { get; set; } = "";
}
