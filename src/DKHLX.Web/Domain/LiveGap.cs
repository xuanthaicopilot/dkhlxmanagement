using Microsoft.EntityFrameworkCore;
namespace DKHLX.Web.Domain;

[Index(nameof(LiveSessionId),nameof(ExternalId),IsUnique=true)]
public class LiveGap
{
    public long Id { get; set; }
    public int LiveSessionId { get; set; }
    public string ExternalId { get; set; } = "";
    public DateTime StartedAt { get; set; }
    public DateTime EndedAt { get; set; }
}
