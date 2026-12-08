using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Data;

public partial class AppDb
{
    public DbSet<ServiceDefinition> V3Services => Set<ServiceDefinition>();
    public DbSet<V3SchemaHistory> V3SchemaHistory => Set<V3SchemaHistory>();
    public DbSet<V3Audit> V3Audit => Set<V3Audit>();
    public DbSet<V3DocumentTemplate> V3DocumentTemplates => Set<V3DocumentTemplate>();
    public DbSet<V3DocumentStatus> V3DocumentStates => Set<V3DocumentStatus>();
    public DbSet<V3PartnerRole> V3PartnerRoles => Set<V3PartnerRole>();
    public DbSet<V3PartnerSite> V3PartnerSites => Set<V3PartnerSite>();
    public DbSet<V3Agreement> V3Agreements => Set<V3Agreement>();
    public DbSet<V3Handover> V3Handovers => Set<V3Handover>();
    public DbSet<V3CoursePolicy> V3CoursePolicies => Set<V3CoursePolicy>();
    public DbSet<V3CourseWait> V3CourseWaitlist => Set<V3CourseWait>();
    public DbSet<V3CourseMove> V3CourseMoves => Set<V3CourseMove>();
    public DbSet<V3Progress> V3Progress => Set<V3Progress>();
    public DbSet<V3Journey> V3Journeys => Set<V3Journey>();
    public DbSet<V3StepChange> V3StepChanges => Set<V3StepChange>();

    private static void ConfigureV3(ModelBuilder model)
    {
        ConfigureV3Finance(model);
        ConfigureV3Exams(model);
        var services = model.Entity<ServiceDefinition>();
        services.HasKey(x => x.Code);
        services.HasIndex(x => x.LegacyCode).IsUnique();
        model.Entity<V3Audit>().HasIndex(x => new { x.Scope, x.RecordId, x.At });
        var templates = model.Entity<V3DocumentTemplate>();
        templates.HasOne<ServiceDefinition>().WithMany().HasForeignKey(x => x.ServiceCode).OnDelete(DeleteBehavior.Restrict);
        templates.HasIndex(x => new { x.ServiceCode, x.Revision }).IsUnique();
        templates.HasIndex(x => new { x.ServiceCode, x.EffectiveAt }).IsUnique();
        var documents = model.Entity<V3DocumentStatus>();
        documents.HasKey(x => x.DocumentId);
        documents.HasOne<DocumentCheck>().WithOne().HasForeignKey<V3DocumentStatus>(x => x.DocumentId).OnDelete(DeleteBehavior.Restrict);
        documents.HasOne<V3DocumentTemplate>().WithMany().HasForeignKey(x => x.TemplateId).OnDelete(DeleteBehavior.Restrict);
        documents.Property(x => x.Version).IsConcurrencyToken();
        model.Entity<V3PartnerRole>().HasOne<Partner>().WithMany().HasForeignKey(x => x.PartnerId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3PartnerSite>().HasOne<Partner>().WithMany().HasForeignKey(x => x.PartnerId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3PartnerSite>().Property(x => x.Version).IsConcurrencyToken();
        model.Entity<V3Agreement>().HasOne<Partner>().WithMany().HasForeignKey(x => x.PartnerId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3Agreement>().HasOne<ServiceDefinition>().WithMany().HasForeignKey(x => x.ServiceCode).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3Agreement>().HasOne<V3PartnerSite>().WithMany().HasForeignKey(x => x.SiteId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3Handover>().HasOne<Enrollment>().WithMany().HasForeignKey(x => x.EnrollmentId).OnDelete(DeleteBehavior.Restrict);
        var courses = model.Entity<V3CoursePolicy>();
        courses.HasKey(x => x.CourseId);
        courses.HasOne<Course>().WithOne().HasForeignKey<V3CoursePolicy>(x => x.CourseId).OnDelete(DeleteBehavior.Restrict);
        courses.HasOne<V3PartnerSite>().WithMany().HasForeignKey(x => x.SiteId).OnDelete(DeleteBehavior.Restrict);
        courses.Property(x => x.Version).IsConcurrencyToken();
        model.Entity<V3CourseWait>().HasOne<Course>().WithMany().HasForeignKey(x => x.CourseId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3CourseWait>().HasOne<Enrollment>().WithMany().HasForeignKey(x => x.EnrollmentId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3CourseWait>().Property(x => x.Version).IsConcurrencyToken();
        model.Entity<V3CourseMove>().HasOne<Enrollment>().WithMany().HasForeignKey(x => x.EnrollmentId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3CourseMove>().HasOne<Course>().WithMany().HasForeignKey(x => x.CourseId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3Progress>().HasOne<Enrollment>().WithMany().HasForeignKey(x => x.EnrollmentId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3Progress>().HasOne<StudentStep>().WithMany().HasForeignKey(x => x.StepId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3Progress>().HasOne<V3Progress>().WithOne().HasForeignKey<V3Progress>(x => x.SupersedesId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3Journey>().HasKey(x => x.TemplateId);
        model.Entity<V3Journey>().HasOne<JourneyTemplate>().WithOne().HasForeignKey<V3Journey>(x => x.TemplateId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3Journey>().Property(x => x.Version).IsConcurrencyToken();
        model.Entity<V3StepChange>().HasOne<Enrollment>().WithMany().HasForeignKey(x => x.EnrollmentId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3StepChange>().HasOne<StudentStep>().WithMany().HasForeignKey(x => x.StepId).OnDelete(DeleteBehavior.Restrict);
    }
}
