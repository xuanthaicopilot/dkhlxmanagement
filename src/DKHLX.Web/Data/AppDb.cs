using DKHLX.Web.Domain;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Data;
public class AppDb(DbContextOptions<AppDb> options) : IdentityDbContext<AppUser>(options)
{
    public DbSet<Contact> Contacts => Set<Contact>();
    public DbSet<Lead> Leads => Set<Lead>();
    public DbSet<Partner> Partners => Set<Partner>();
    public DbSet<Course> Courses => Set<Course>();
    public DbSet<CourseSession> Sessions => Set<CourseSession>();
    public DbSet<JourneyTemplate> Templates => Set<JourneyTemplate>();
    public DbSet<TemplateStep> TemplateSteps => Set<TemplateStep>();
    public DbSet<Enrollment> Enrollments => Set<Enrollment>();
    public DbSet<StudentStep> StudentSteps => Set<StudentStep>();
    public DbSet<Activity> Activities => Set<Activity>();
    public DbSet<AssignmentChange> AssignmentChanges => Set<AssignmentChange>();
    public DbSet<ActivityChange> ActivityChanges => Set<ActivityChange>();
    public DbSet<AttributionEvent> AttributionEvents => Set<AttributionEvent>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<DocumentCheck> Documents => Set<DocumentCheck>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<SchemaInfo> Schema => Set<SchemaInfo>();
    public DbSet<IntegrationClient> IntegrationClients => Set<IntegrationClient>();
    public DbSet<LiveChannel> LiveChannels => Set<LiveChannel>();
    public DbSet<LiveSetting> LiveSettings => Set<LiveSetting>();
    public DbSet<LiveSession> LiveSessions => Set<LiveSession>();
    public DbSet<LiveGap> LiveGaps => Set<LiveGap>();
    public DbSet<LiveInteraction> LiveInteractions => Set<LiveInteraction>();
    public DbSet<SocialIdentity> SocialIdentities => Set<SocialIdentity>();
    public DbSet<ContactPermission> ContactPermissions => Set<ContactPermission>();
    public DbSet<Conversation> Conversations => Set<Conversation>();
    public DbSet<CustomerMessage> Messages => Set<CustomerMessage>();
    public DbSet<CareChange> CareHistory => Set<CareChange>();
    public DbSet<FollowUpRule> FollowUpRules => Set<FollowUpRule>();
    public DbSet<FollowUpExecution> FollowUpExecutions => Set<FollowUpExecution>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        base.OnModelCreating(b);
        b.Entity<LiveGap>().HasOne<LiveSession>().WithMany().HasForeignKey(x=>x.LiveSessionId);
        b.Entity<CareChange>().HasOne<Contact>().WithMany().HasForeignKey(x=>x.ContactId);
        b.Entity<CareChange>().HasOne<Lead>().WithMany().HasForeignKey(x=>x.LeadId);
        b.Entity<LiveSession>().HasOne<LiveChannel>().WithMany().HasForeignKey(x => x.LiveChannelId);
        b.Entity<IntegrationClient>().HasOne<LiveChannel>().WithMany().HasForeignKey(x => x.LiveChannelId);
        b.Entity<LiveInteraction>().HasOne<IntegrationClient>().WithMany().HasForeignKey(x => x.ClientId);
        b.Entity<LiveInteraction>().HasOne<LiveSession>().WithMany().HasForeignKey(x => x.LiveSessionId);
        b.Entity<LiveInteraction>().HasOne<Contact>().WithMany().HasForeignKey(x => x.ContactId);
        b.Entity<LiveInteraction>().HasOne<Lead>().WithMany().HasForeignKey(x => x.LeadId);
        b.Entity<LiveInteraction>().HasOne<SocialIdentity>().WithMany().HasForeignKey(x => x.SocialIdentityId);
        b.Entity<SocialIdentity>().HasOne<Contact>().WithMany().HasForeignKey(x => x.ContactId);
        b.Entity<ContactPermission>().HasOne<Contact>().WithMany().HasForeignKey(x => x.ContactId);
        b.Entity<Conversation>().HasOne<LiveChannel>().WithMany().HasForeignKey(x => x.LiveChannelId);
        b.Entity<Conversation>().HasOne<Contact>().WithMany().HasForeignKey(x => x.ContactId);
        b.Entity<Conversation>().HasOne<Lead>().WithMany().HasForeignKey(x => x.LeadId);
        b.Entity<CustomerMessage>().HasOne<Conversation>().WithMany().HasForeignKey(x => x.ConversationId);
        b.Entity<FollowUpExecution>().HasOne<FollowUpRule>().WithMany().HasForeignKey(x => x.RuleId);
        b.Entity<FollowUpExecution>().HasOne<Lead>().WithMany().HasForeignKey(x => x.LeadId);
        b.Entity<Contact>().HasIndex(x => x.Phone);
        b.Entity<Lead>().HasIndex(x => x.ExternalId).IsUnique();
        b.Entity<Lead>().HasIndex(x => new { x.OwnerId, x.Status });
        b.Entity<Lead>().Property(x => x.Version).IsConcurrencyToken();
        b.Entity<Enrollment>().HasIndex(x => x.LeadId).IsUnique();
        b.Entity<Enrollment>().HasIndex(x => new { x.OwnerId, x.Status });
        b.Entity<Enrollment>().HasIndex(x => x.CourseId);
        b.Entity<Enrollment>().Property(x => x.Version).IsConcurrencyToken();
        b.Entity<Enrollment>().HasOne<Lead>().WithOne().HasForeignKey<Enrollment>(x => x.LeadId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<StudentStep>().Property(x => x.Version).IsConcurrencyToken();
        b.Entity<Activity>().Property(x => x.Version).IsConcurrencyToken();
        b.Entity<Activity>().HasIndex(x => new { x.OwnerId, x.Done, x.DueAt });
        b.Entity<Activity>().HasIndex(x => x.SourceKey);
        b.Entity<AssignmentChange>().HasIndex(x => new { x.Scope, x.RecordId });
        b.Entity<ActivityChange>().HasIndex(x => x.ActivityId);
        b.Entity<AttributionEvent>().HasIndex(x => x.EnrollmentId);
        b.Entity<Payment>().HasIndex(x => x.OperationId).IsUnique();
        b.Entity<Payment>().ToTable(t => t.HasCheckConstraint("CK_Payment_Amount", "Amount > 0"));
        b.Entity<Course>().ToTable(t => t.HasCheckConstraint("CK_Course_Capacity", "Capacity > 0"));
        b.Entity<Enrollment>().ToTable(t => t.HasCheckConstraint("CK_Enrollment_Fees", "TuitionAgreed >= 0 AND ReferralAgreed >= 0"));
        b.Entity<TemplateStep>().HasIndex(x => new { x.JourneyTemplateId, x.Position }).IsUnique();
        b.Entity<StudentStep>().HasIndex(x => new { x.EnrollmentId, x.Position }).IsUnique();
        b.Entity<JourneyTemplate>().HasIndex(x => x.PreviousId).IsUnique();
        b.Entity<AuditLog>().HasIndex(x => x.At);
        // Deliberately no delete API; preserve references and financial history.
    }
}
