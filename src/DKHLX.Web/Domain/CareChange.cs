using Microsoft.EntityFrameworkCore;
namespace DKHLX.Web.Domain;

[Index(nameof(ContactId),nameof(At))]
public class CareChange
{
    public long Id { get; set; }
    public int ContactId { get; set; }
    public int LeadId { get; set; }
    public string Kind { get; set; } = "";
    public string Detail { get; set; } = "";
    public string Actor { get; set; } = "";
    public DateTime At { get; set; } = DateTime.UtcNow;
}
