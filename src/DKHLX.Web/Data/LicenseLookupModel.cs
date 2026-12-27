using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;
namespace DKHLX.Web.Data;

public partial class AppDb
{
    public DbSet<LicenseLookup> LicenseLookups => Set<LicenseLookup>();
    public DbSet<LicenseLookupBatch> LicenseLookupBatches => Set<LicenseLookupBatch>();
    public DbSet<LicenseLookupDocument> LicenseLookupDocuments => Set<LicenseLookupDocument>();
    public DbSet<LicenseLookupSecret> LicenseLookupSecrets => Set<LicenseLookupSecret>();
    private static void ConfigureLicenseLookup(ModelBuilder b)
    {
        b.Entity<LicenseLookup>().HasIndex(x=>new{x.Fingerprint,x.Scope,x.Attempt}).IsUnique();
        b.Entity<LicenseLookup>().HasIndex(x=>new{x.ContactId,x.Id});
        b.Entity<LicenseLookup>().HasIndex(x=>new{x.State,x.Id});
        b.Entity<LicenseLookup>().Property(x=>x.Version).IsConcurrencyToken();
        b.Entity<LicenseLookup>().HasOne<Contact>().WithMany().HasForeignKey(x=>x.ContactId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<LicenseLookup>().HasOne<LicenseLookupBatch>().WithMany().HasForeignKey(x=>x.BatchId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<LicenseLookup>().HasOne<LicenseLookup>().WithMany().HasForeignKey(x=>x.PreviousId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<LicenseLookupDocument>().HasOne<LicenseLookup>().WithMany().HasForeignKey(x=>x.LookupId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<LicenseLookupDocument>().HasIndex(x=>new{x.LookupId,x.Kind,x.Id});
        b.Entity<LicenseLookupBatch>().HasIndex(x=>x.OperationId).IsUnique();
    }
}
