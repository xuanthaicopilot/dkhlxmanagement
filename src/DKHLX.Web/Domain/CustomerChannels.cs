using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Domain;

[Index(nameof(ChannelExternalId), IsUnique = true)]
public class LiveChannel
{
    public int Id { get; set; }
    public string ChannelExternalId { get; set; } = "";
    public string Username { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public bool Enabled { get; set; }
    public DateTime? LastReceivedAt { get; set; }
    public DateTime? ArchivedAt { get; set; }
}

[Index(nameof(LiveChannelId), nameof(ExternalRoomId), IsUnique = true)]
public class LiveSession
{
    public int Id { get; set; }
    public int LiveChannelId { get; set; }
    public string ExternalRoomId { get; set; } = "";
    public DateTime StartedAt { get; set; }
    public DateTime? EndedAt { get; set; }
}

[Index(nameof(Provider), nameof(IdScope), nameof(ExternalUserId), IsUnique = true)]
public class SocialIdentity
{
    public int Id { get; set; }
    public int ContactId { get; set; }
    public string Provider { get; set; } = "";
    public string IdScope { get; set; } = "";
    public string ExternalUserId { get; set; } = "";
    public string Username { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string AvatarUrl { get; set; } = "";
    public string VerificationEvidence { get; set; } = "";
    public DateTime FirstSeenAt { get; set; }
    public DateTime LastSeenAt { get; set; }
}

public class IntegrationClient
{
    public string Id { get; set; } = "";
    public int LiveChannelId { get; set; }
    public string Name { get; set; } = "";
    public string Scopes { get; set; } = "";
    public string KeyHash { get; set; } = "";
    public bool Enabled { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime ExpiresAt { get; set; }
    public DateTime? LastUsedAt { get; set; }
}

// This durable event is also the original interaction. Processing adds links and analysis.
[Index(nameof(LiveSessionId), nameof(SourceEventId), IsUnique = true)]
[Index(nameof(State), nameof(NextAttemptAt), nameof(Id))]
[Index(nameof(LeadId), nameof(OccurredAt))]
[Index(nameof(ContactId), nameof(OccurredAt))]
public class LiveInteraction
{
    public long Id { get; set; }
    public int LiveSessionId { get; set; }
    public string ClientId { get; set; } = "";
    public string SourceEventId { get; set; } = "";
    public string ExternalUserId { get; set; } = "";
    public string Username { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string AvatarUrl { get; set; } = "";
    public string Kind { get; set; } = "";
    public string Content { get; set; } = "";
    public DateTime OccurredAt { get; set; }
    public DateTime ReceivedAt { get; set; } = DateTime.UtcNow;
    public int? ContactId { get; set; }
    public int? LeadId { get; set; }
    public int? SocialIdentityId { get; set; }
    public string State { get; set; } = "Pending";
    public int Attempts { get; set; }
    public DateTime NextAttemptAt { get; set; } = DateTime.UtcNow;
    public string ErrorCode { get; set; } = "";
    public string Reason { get; set; } = "";
    public bool CreatedContact { get; set; }
    public bool CreatedLead { get; set; }
    public bool Answered { get; set; }
}

[Index(nameof(ContactId), nameof(Channel), nameof(Purpose), IsUnique = true)]
public class ContactPermission
{
    public int Id { get; set; }
    public int ContactId { get; set; }
    public string Channel { get; set; } = "";
    public string Purpose { get; set; } = "";
    public string State { get; set; } = "";
    public string Evidence { get; set; } = "";
    public DateTime ChangedAt { get; set; }
}

[Index(nameof(LiveChannelId), nameof(Provider), nameof(ExternalId), IsUnique = true)]
public class Conversation
{
    public int Id { get; set; }
    public int ContactId { get; set; }
    public int LeadId { get; set; }
    public int LiveChannelId { get; set; }
    public string Provider { get; set; } = "";
    public string ExternalId { get; set; } = "";
    public string VerificationEvidence { get; set; } = "";
    public bool Paused { get; set; }
    public DateTime LastMessageAt { get; set; }
    public bool Unread { get; set; }
}

[Index(nameof(ConversationId), nameof(ExternalId), IsUnique = true)]
public class CustomerMessage
{
    public long Id { get; set; }
    public int ConversationId { get; set; }
    public string ExternalId { get; set; } = "";
    public string Direction { get; set; } = "";
    public string Content { get; set; } = "";
    public string State { get; set; } = "";
    public string Sender { get; set; } = "";
    public DateTime At { get; set; }
    public string PhoneReview { get; set; } = "";
}

[Index(nameof(Trigger), nameof(Enabled))]
public class FollowUpRule
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Trigger { get; set; } = "";
    public string Condition { get; set; } = "";
    public string Action { get; set; } = "";
    public string Mode { get; set; } = "";
    public bool Enabled { get; set; }
    public int Revision { get; set; } = 1;
}

[Index(nameof(RuleId), nameof(EventKey), IsUnique = true)]
public class FollowUpExecution
{
    public long Id { get; set; }
    public int RuleId { get; set; }
    public int LeadId { get; set; }
    public string EventKey { get; set; } = "";
    public int RuleRevision { get; set; }
    public string Result { get; set; } = "";
    public DateTime At { get; set; } = DateTime.UtcNow;
}
