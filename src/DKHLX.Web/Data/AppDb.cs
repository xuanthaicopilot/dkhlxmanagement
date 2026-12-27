using DKHLX.Web.Domain;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Data;
public partial class AppDb(DbContextOptions<AppDb> options) : IdentityDbContext<AppUser>(options)
{
    public DbSet<BugReport> BugReports => Set<BugReport>();
    public DbSet<BugReportEvent> BugReportEvents => Set<BugReportEvent>();
    public DbSet<EnrollmentServiceAddon> EnrollmentServiceAddons => Set<EnrollmentServiceAddon>();
    public DbSet<EnrollmentDeal> EnrollmentDeals => Set<EnrollmentDeal>();
    public DbSet<Contact> Contacts => Set<Contact>();
    public DbSet<Lead> Leads => Set<Lead>();
    public DbSet<LiveQuarantineCandidate> LiveQuarantineCandidates => Set<LiveQuarantineCandidate>();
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
    internal IQueryable<LiveInteraction> LiveComments => LiveInteractions.Where(x => x.Kind == "Comment");
    public DbSet<SocialIdentity> SocialIdentities => Set<SocialIdentity>();
    public DbSet<ContactPermission> ContactPermissions => Set<ContactPermission>();
    public DbSet<Conversation> Conversations => Set<Conversation>();
    public DbSet<CustomerMessage> Messages => Set<CustomerMessage>();
    public DbSet<CareChange> CareHistory => Set<CareChange>();
    public DbSet<FollowUpRule> FollowUpRules => Set<FollowUpRule>();
    public DbSet<FollowUpExecution> FollowUpExecutions => Set<FollowUpExecution>();
    public DbSet<Instructor> Instructors => Set<Instructor>();
    public DbSet<Attendance> Attendance => Set<Attendance>();
    public DbSet<ExamRound> ExamRounds => Set<ExamRound>();
    public DbSet<ExamAttempt> ExamAttempts => Set<ExamAttempt>();
    public DbSet<LicenseDelivery> Licenses => Set<LicenseDelivery>();
    public DbSet<TuitionInstallment> TuitionInstallments => Set<TuitionInstallment>();
    public DbSet<ServicePrice> ServicePrices => Set<ServicePrice>();
    public DbSet<AdvisorPrice> AdvisorPrices => Set<AdvisorPrice>();
    public DbSet<LiveSessionCost> LiveSessionCosts => Set<LiveSessionCost>();
    public DbSet<OfficeAutomationRun> OfficeAutomationRuns => Set<OfficeAutomationRun>();
    public DbSet<CustomerNotice> CustomerNotices => Set<CustomerNotice>();

    internal const string ArchiveAction = "RecordArchive";
    internal const string RestoreAction = "RecordRestore";

    // Keep archival state in the existing audit journal: no schema change and no destructive cascades.
    protected override void OnModelCreating(ModelBuilder b)
    {
        base.OnModelCreating(b);
        ConfigureLicenseLookup(b);
        var serviceAddons = b.Entity<EnrollmentServiceAddon>();
        serviceAddons.HasKey(x => new { x.EnrollmentId, x.Service });
        serviceAddons.HasOne<Enrollment>().WithMany().HasForeignKey(x => x.EnrollmentId).OnDelete(DeleteBehavior.Cascade);
        b.HasDbFunction(() => SqliteSearch.Fold(null)).HasName(SqliteSearch.FunctionName);
        b.Entity<BugReport>().HasIndex(x => new { x.ReporterId, x.OperationId }).IsUnique();
        b.Entity<BugReport>().HasIndex(x => new { x.ReporterId, x.UpdatedAt, x.Id });
        b.Entity<BugReport>().HasIndex(x => new { x.Status, x.UpdatedAt, x.Id });
        b.Entity<BugReport>().HasIndex(x => new { x.UpdatedAt, x.Id });
        b.Entity<BugReport>().Property(x => x.Version).IsConcurrencyToken();
        b.Entity<BugReportEvent>().HasOne<BugReport>().WithMany().HasForeignKey(x => x.BugReportId)
            .OnDelete(DeleteBehavior.Restrict);
        b.Entity<BugReportEvent>().HasIndex(x => new { x.BugReportId, x.Id });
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
        b.Entity<Contact>().HasIndex(x => x.IdentityFingerprint).IsUnique();
        b.Entity<LiveQuarantineCandidate>().HasIndex(x=>x.ExternalUserId).IsUnique();
        b.Entity<LiveQuarantineCandidate>().HasIndex(x=>x.ContactId).IsUnique();
        b.Entity<LiveQuarantineCandidate>().HasIndex(x=>x.FirstInteractionId).IsUnique();
        b.Entity<LiveQuarantineCandidate>().HasOne<Contact>().WithMany().HasForeignKey(x=>x.ContactId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<LiveQuarantineCandidate>().HasOne<LiveInteraction>().WithMany().HasForeignKey(x=>x.FirstInteractionId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<Lead>().HasIndex(x => x.ExternalId).IsUnique();
        b.Entity<Lead>().HasIndex(x => new { x.OwnerId, x.Status });
        b.Entity<Lead>().Property(x => x.Version).IsConcurrencyToken();
        b.Entity<Lead>().HasQueryFilter(x => AuditLogs
            .Where(a => a.Entity == "Lead" && a.RecordId == x.Id.ToString()
                && (a.Action == ArchiveAction || a.Action == RestoreAction))
            .OrderByDescending(a => a.Id).Select(a => a.Action).FirstOrDefault() != ArchiveAction);
        b.Entity<Enrollment>().HasQueryFilter(x => AuditLogs
            .Where(a => a.Entity == "Enrollment" && a.RecordId == x.Id.ToString()
                && (a.Action == ArchiveAction || a.Action == RestoreAction))
            .OrderByDescending(a => a.Id).Select(a => a.Action).FirstOrDefault() != ArchiveAction);
        b.Entity<Activity>().HasQueryFilter(x =>
            AuditLogs.Where(a => a.Entity == "Activity" && a.RecordId == x.Id.ToString()
                && (a.Action == ArchiveAction || a.Action == RestoreAction))
                .OrderByDescending(a => a.Id).Select(a => a.Action).FirstOrDefault() != ArchiveAction
            && (x.LeadId == null || Leads.Any(l => l.Id == x.LeadId))
            && (x.EnrollmentId == null || Enrollments.Any(e => e.Id == x.EnrollmentId)));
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
        b.Entity<AuditLog>().HasIndex(x => new { x.Entity, x.RecordId, x.Id });
        b.Entity<Attendance>().HasKey(x => new { x.SessionId, x.EnrollmentId });
        b.Entity<ExamRound>().Property(x => x.Version).IsConcurrencyToken();
        b.Entity<ExamAttempt>().Property(x => x.Version).IsConcurrencyToken();
        b.Entity<ExamAttempt>().HasIndex(x => new { x.EnrollmentId, x.RoundId }).IsUnique();
        b.Entity<ExamAttempt>().HasIndex(x => new { x.EnrollmentId, x.AttemptNo }).IsUnique();
        b.Entity<LicenseDelivery>().HasKey(x => x.EnrollmentId);
        b.Entity<LicenseDelivery>().Property(x => x.EnrollmentId).ValueGeneratedNever();
        b.Entity<LicenseDelivery>().HasOne(x => x.Enrollment).WithOne().HasForeignKey<LicenseDelivery>(x => x.EnrollmentId)
            .OnDelete(DeleteBehavior.Restrict);
        b.Entity<LicenseDelivery>().HasIndex(x => x.LicenseNumber).IsUnique();
        b.Entity<LicenseDelivery>().Property(x => x.Version).IsConcurrencyToken();
        b.Entity<TuitionInstallment>().HasIndex(x => new { x.EnrollmentId, x.Number }).IsUnique();
        b.Entity<ServicePrice>().HasKey(x => x.Service);
        b.Entity<AdvisorPrice>().HasKey(x => new { x.Service, x.AdvisorId });
        b.Entity<LiveSessionCost>().HasKey(x => x.LiveSessionId);
        b.Entity<OfficeAutomationRun>().HasIndex(x => x.Key).IsUnique();
        b.Entity<CustomerNotice>().HasIndex(x => new { x.ContactId, x.CreatedAt });
        b.Entity<EnrollmentDeal>().HasKey(x => x.EnrollmentId);
        b.Entity<EnrollmentDeal>().HasOne<Enrollment>().WithOne().HasForeignKey<EnrollmentDeal>(x => x.EnrollmentId)
            .OnDelete(DeleteBehavior.Restrict);
        ConfigureV3(b);
        // Deliberately no delete API; preserve references and financial history.
    }
}
