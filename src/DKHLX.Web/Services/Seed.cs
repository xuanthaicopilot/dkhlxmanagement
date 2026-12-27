using System.Text.Json;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
namespace DKHLX.Web.Services;
public static class Seed
{
    public static async Task Initialize(IServiceProvider services, IConfiguration cfg)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        var file = db.Database.GetDbConnection().DataSource;
        if (!File.Exists(file))
        {
            await db.Database.EnsureCreatedAsync();
            db.Schema.Add(new SchemaInfo());
            db.V3Services.AddRange(V3Migration.Services);
            db.V3SchemaHistory.Add(V3Migration.Stamp(SchemaInfo.CurrentVersion));
            await db.SaveChangesAsync();
        }
        var version = await db.Schema.Where(x => x.Id == 1).Select(x => x.Version).SingleAsync();
        if (version is not (SchemaInfo.LegacyVersion or SchemaInfo.CurrentVersion))
            throw new InvalidOperationException("Unsupported SQLite schema. Stop writers and apply the offline upgrades for the applicable source schema.");
        var features = scope.ServiceProvider.GetRequiredService<V3Features>();
        // Additive companion storage; this does not change the existing V3 schema or its verification stamp.
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS "EnrollmentServiceAddons" (
                "EnrollmentId" INTEGER NOT NULL,
                "Service" TEXT NOT NULL,
                CONSTRAINT "PK_EnrollmentServiceAddons" PRIMARY KEY ("EnrollmentId", "Service"),
                CONSTRAINT "FK_EnrollmentServiceAddons_Enrollments_EnrollmentId" FOREIGN KEY ("EnrollmentId") REFERENCES "Enrollments" ("Id") ON DELETE CASCADE
            );
            """);
        // Additive only; no historical records are relinked or merged.
        await db.Database.OpenConnectionAsync();
        try {
            await using var transaction = await db.Database.BeginTransactionAsync();
            foreach (var table in new[] { "SocialIdentities", "LiveInteractions" }) {
                await using var probe = db.Database.GetDbConnection().CreateCommand();
                probe.Transaction = Microsoft.EntityFrameworkCore.Storage.DbContextTransactionExtensions.GetDbTransaction(transaction);
                probe.CommandText = $"PRAGMA table_info({table})";
                bool exists = false;
                await using (var rows = await probe.ExecuteReaderAsync())
                    while (await rows.ReadAsync()) if (rows.GetString(1) == "AvatarUrl") exists = true;
                if (!exists) {
                    if(table=="SocialIdentities") await db.Database.ExecuteSqlRawAsync("ALTER TABLE SocialIdentities ADD COLUMN AvatarUrl TEXT NOT NULL DEFAULT ''");
                    else await db.Database.ExecuteSqlRawAsync("ALTER TABLE LiveInteractions ADD COLUMN AvatarUrl TEXT NOT NULL DEFAULT ''");
                }
            }
            await transaction.CommitAsync();
        } finally { await db.Database.CloseConnectionAsync(); }
        // Additive quarantine companion storage; existing Lead rows are untouched.
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS "LiveQuarantineCandidates" (
                "Id" INTEGER NOT NULL CONSTRAINT "PK_LiveQuarantineCandidates" PRIMARY KEY AUTOINCREMENT,
                "ContactId" INTEGER NOT NULL,
                "ExternalUserId" TEXT NOT NULL,
                "FirstInteractionId" INTEGER NOT NULL,
                "CreatedAt" TEXT NOT NULL,
                "Service" TEXT NOT NULL,
                "Score" INTEGER NOT NULL,
                CONSTRAINT "FK_LiveQuarantineCandidates_Contacts_ContactId" FOREIGN KEY ("ContactId") REFERENCES "Contacts" ("Id") ON DELETE RESTRICT,
                CONSTRAINT "FK_LiveQuarantineCandidates_LiveInteractions_FirstInteractionId" FOREIGN KEY ("FirstInteractionId") REFERENCES "LiveInteractions" ("Id") ON DELETE RESTRICT
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_LiveQuarantineCandidates_ExternalUserId" ON "LiveQuarantineCandidates" ("ExternalUserId");
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_LiveQuarantineCandidates_ContactId" ON "LiveQuarantineCandidates" ("ContactId");
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_LiveQuarantineCandidates_FirstInteractionId" ON "LiveQuarantineCandidates" ("FirstInteractionId");
            """);
        await LicenseLookupSchema.Ensure(db);
        features.StudentFinance = StudentFinanceSchema.Available(file);
        var bugReports = scope.ServiceProvider.GetRequiredService<BugReportFeatures>();
        try { bugReports.Available = BugReportSchema.Available(file); }
        catch (InvalidOperationException)
        {
            scope.ServiceProvider.GetRequiredService<ILogger<BugReportFeatures>>()
                .LogWarning("Bug reporting disabled: unexpected bug-report tables. Review offline.");
        }
        features.Available = version == SchemaInfo.CurrentVersion;
        if (features.Available)
            V3Migration.VerifyShape(file);
        else if (cfg.GetValue<bool>("V3:Enabled"))
            throw new InvalidOperationException("Enabled V3 requires the explicit offline migrate-v3 command.");
        var rm = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole>>();
        var um = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
        foreach (var r in Roles.All) if (!await rm.RoleExistsAsync(r)) Check(await rm.CreateAsync(new IdentityRole(r)));
        var admins = await um.GetUsersInRoleAsync(Roles.Admin);
        if (!admins.Any(x => !x.Disabled))
        {
            var name = cfg["Bootstrap:Username"] ?? "admin";
            var password = cfg["Bootstrap:Password"];
            if (string.IsNullOrWhiteSpace(password)) throw new BootstrapPasswordRequiredException();
            var u = await um.FindByNameAsync(name);
            if (u != null) throw new InvalidOperationException("Bootstrap username already exists; recover administrator offline.");
            u = new AppUser { UserName = name, DisplayName = "Quản trị viên" };
            Check(await um.CreateAsync(u, password)); Check(await um.AddToRoleAsync(u, Roles.Admin));
        }
        var configuredTemplates = (await db.Templates.Select(t => t.Service).ToListAsync()).ToHashSet();
        var newServices = new[] { Rules.ReplacementService, Rules.LicenseLookupService, Rules.LicenseCorrectionService, Rules.LicenseRenewalService };
        {
            foreach (var service in configuredTemplates.Count == 0 ? Rules.ServiceCodes : newServices.Where(s => !configuredTemplates.Contains(s)))
            {
                string[] labels = service switch
                {
                    "A1" => ["Kiểm tra hồ sơ", "Ghi danh", "Xếp lớp", "Hoàn thành đào tạo", "Theo dõi sát hạch", "Theo dõi kết quả"],
                    "A" => ["Ghi danh", "Kiểm tra hồ sơ", "Xếp lịch", "Ôn lý thuyết", "Luyện thực hành", "Sát hạch", "Theo dõi nhận GPLX"],
                    "Cấp đổi GPLX" or Rules.ReplacementService => ["Kiểm tra hồ sơ", "Ghi danh", "Theo dõi kết quả"],
                    Rules.LicenseLookupService => ["Tiếp nhận yêu cầu", "Xác minh thông tin tra cứu", "Tra cứu hồ sơ", "Đối chiếu và thông báo kết quả"],
                    Rules.LicenseCorrectionService => ["Tiếp nhận yêu cầu", "Đối chiếu thông tin cần cập nhật", "Theo dõi cập nhật thông tin", "Xác nhận kết quả"],
                    Rules.LicenseRenewalService => ["Tiếp nhận yêu cầu", "Kiểm tra thông tin và hồ sơ", "Theo dõi nộp hồ sơ", "Theo dõi kết quả", "Bàn giao kết quả"],
                    "Bổ túc tay lái" => ["Xác nhận nhu cầu", "Xếp lịch", "Thực hành", "Hoàn thành"],
                    _ => ["Ghi danh", "Kiểm tra hồ sơ", "Bàn giao", "Xếp lớp", "Theo dõi đào tạo", "Hoàn thành đào tạo", "Theo dõi sát hạch", "Theo dõi kết quả"]
                };
                db.Templates.Add(new JourneyTemplate { Name = "Mẫu " + service, Service = service, Steps = labels.Select((s,i) => new TemplateStep { Title = s, Position = i + 1 }).ToList() });
            }
        }
        if (features.Available)
        {
            var configured = await db.V3Services.AsNoTracking().ToListAsync();
            var existingChecklists = (await db.V3DocumentTemplates.Select(t => t.ServiceCode).Distinct().ToListAsync()).ToHashSet();
            foreach (var definition in V3Migration.ServiceAdditions)
            {
                var service = configured.SingleOrDefault(s => s.LegacyCode == definition.LegacyCode);
                if (service == null && !configured.Any(s => s.Code == definition.Code))
                {
                    service = definition;
                    db.V3Services.Add(service);
                }
                if (service is { Active: true } && !existingChecklists.Contains(service.Code))
                    db.V3DocumentTemplates.Add(new V3DocumentTemplate
                    {
                        ServiceCode = service.Code, Revision = 1, EffectiveAt = DateTime.UtcNow,
                        PolicyRef = "DKHLX:CHECKLIST", PublishedBy = "system", PublishedAt = DateTime.UtcNow,
                        Checklist = JsonSerializer.Serialize(Rules.InitialServiceDocuments(service.LegacyCode))
                    });
            }
        }
        if (db.ChangeTracker.HasChanges()) await db.SaveChangesAsync();
    }
    public static void Check(IdentityResult result) { if (!result.Succeeded) throw new RuleException(string.Join("; ", result.Errors.Select(x => x.Description))); }
}

internal sealed class BootstrapPasswordRequiredException()
    : InvalidOperationException("Set Bootstrap__Password (12+ characters, unique) to create the first administrator.")
{
    public const int StartupExitCode = 23;
}
