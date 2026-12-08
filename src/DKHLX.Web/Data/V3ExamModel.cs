using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Data;

public partial class AppDb
{
    public DbSet<V3ExamPolicy> V3ExamPolicies => Set<V3ExamPolicy>();
    public DbSet<V3ExamRegistration> V3ExamRegistrations => Set<V3ExamRegistration>();
    public DbSet<V3ExamResult> V3ExamResults => Set<V3ExamResult>();
    public DbSet<V3LicenseEvent> V3LicenseEvents => Set<V3LicenseEvent>();

    private static void ConfigureV3Exams(ModelBuilder model)
    {
        model.Entity<V3ExamPolicy>().HasKey(x => x.RoundId);
        model.Entity<V3ExamPolicy>().HasOne<ExamRound>().WithOne().HasForeignKey<V3ExamPolicy>(x => x.RoundId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3ExamPolicy>().HasOne<V3PartnerSite>().WithMany().HasForeignKey(x => x.SiteId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3ExamRegistration>().HasKey(x => x.AttemptId);
        model.Entity<V3ExamRegistration>().HasOne<ExamAttempt>().WithOne().HasForeignKey<V3ExamRegistration>(x => x.AttemptId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3ExamRegistration>().HasOne<ExamAttempt>().WithMany().HasForeignKey(x => x.PriorAttemptId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3ExamResult>().HasOne<ExamAttempt>().WithMany().HasForeignKey(x => x.AttemptId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3ExamResult>().HasOne<V3ExamResult>().WithOne().HasForeignKey<V3ExamResult>(x => x.SupersedesId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3LicenseEvent>().HasOne<Enrollment>().WithMany().HasForeignKey(x => x.EnrollmentId).OnDelete(DeleteBehavior.Restrict);
    }
}
