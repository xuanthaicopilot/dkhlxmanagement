using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Data;

public partial class AppDb
{
    public DbSet<V3Price> V3Prices => Set<V3Price>();
    public DbSet<V3EnrollmentTerms> V3Terms => Set<V3EnrollmentTerms>();
    public DbSet<V3ReceivableChange> V3ReceivableChanges => Set<V3ReceivableChange>();
    public DbSet<V3Settlement> V3Settlements => Set<V3Settlement>();
    public DbSet<V3SettlementLine> V3SettlementLines => Set<V3SettlementLine>();

    private static void ConfigureV3Finance(ModelBuilder model)
    {
        model.Entity<V3Price>().HasOne<ServiceDefinition>().WithMany().HasForeignKey(x => x.ServiceCode).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3Price>().HasOne<Partner>().WithMany().HasForeignKey(x => x.PartnerId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3Price>().HasOne<V3PartnerSite>().WithMany().HasForeignKey(x => x.SiteId).OnDelete(DeleteBehavior.Restrict);
        var terms = model.Entity<V3EnrollmentTerms>();
        terms.HasKey(x => x.EnrollmentId);
        terms.HasOne<Enrollment>().WithOne().HasForeignKey<V3EnrollmentTerms>(x => x.EnrollmentId).OnDelete(DeleteBehavior.Restrict);
        terms.HasOne<V3Price>().WithMany().HasForeignKey(x => x.PriceId).OnDelete(DeleteBehavior.Restrict);
        terms.HasOne<V3Agreement>().WithMany().HasForeignKey(x => x.AgreementId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3ReceivableChange>().HasOne<Enrollment>().WithMany().HasForeignKey(x => x.EnrollmentId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3Settlement>().HasOne<Partner>().WithMany().HasForeignKey(x => x.PartnerId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3Settlement>().Property(x => x.Version).IsConcurrencyToken();
        model.Entity<V3SettlementLine>().HasOne<Payment>().WithOne().HasForeignKey<V3SettlementLine>(x => x.PaymentId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<V3SettlementLine>().HasOne<V3Settlement>().WithMany().HasForeignKey(x => x.SettlementId).OnDelete(DeleteBehavior.Restrict);
    }
}
