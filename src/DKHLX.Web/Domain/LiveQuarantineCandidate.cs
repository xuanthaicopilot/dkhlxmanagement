namespace DKHLX.Web.Domain;

// Candidate only: deliberately not a Lead, no workflow, no automation, no financial links.
public class LiveQuarantineCandidate
{
    public int Id { get; set; }
    public int ContactId { get; set; }
    public string ExternalUserId { get; set; } = "";
    public long FirstInteractionId { get; set; }
    public DateTime CreatedAt { get; set; }
    public string Service { get; set; } = "";
    public int Score { get; set; }
}
