namespace DKHLX.Web.Domain;

// Separate from the immutable price catalog, enrollment snapshot and cash ledger.
// No row means no breakdown has been confirmed (not a zero-cost agreement).
public sealed class EnrollmentDeal
{
    public int EnrollmentId { get; set; }
    public string Procedure { get; set; } = "";
    public string LicenseClass { get; set; } = "";
    public string FromClass { get; set; } = "";
    public string Medical { get; set; } = "";
    public long MedicalFee { get; set; }
    public long LookupFee { get; set; }
    public long CorrectionFee { get; set; }
    public long QuotedPrice { get; set; }
    public long? ServiceCost { get; set; }
    public long? MedicalCost { get; set; }
    public long? LookupCost { get; set; }
    public long? CorrectionCost { get; set; }
    public string RevenueBasis { get; set; } = "";
    public long Total => checked(QuotedPrice + MedicalFee + LookupFee + CorrectionFee);
    public long? Cost => checked(ServiceCost + MedicalCost + LookupCost + CorrectionCost);

    public string Label(string service) => service switch
    {
        Services.Rules.ReplacementService when Procedure == "Lost" && !string.IsNullOrWhiteSpace(LicenseClass) =>
            $"{service} · {LicenseClass}",
        Services.Rules.ReplacementService or Services.Rules.LicenseLookupService => service,
        _ => LegacyLabel(service)
    };

    private string LegacyLabel(string service) => Procedure switch
    {
        "Lost" => $"Cấp mất GPLX · {LicenseClass}",
        "Exchange" => $"Cấp đổi GPLX · {LicenseClass}",
        "Upgrade" => $"Nâng hạng · {FromClass} → {LicenseClass}",
        _ => service
    };
}
