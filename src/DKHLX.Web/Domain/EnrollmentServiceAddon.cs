namespace DKHLX.Web.Domain;

// One explicitly selected ancillary service per booking and kind. Billing stays on the parent.
public sealed class EnrollmentServiceAddon
{
    public int EnrollmentId { get; set; }
    public string Service { get; set; } = "";
}
