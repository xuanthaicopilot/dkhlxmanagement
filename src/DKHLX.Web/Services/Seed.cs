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
        await db.Database.EnsureCreatedAsync();
        if (!await db.Schema.AnyAsync()) { db.Schema.Add(new SchemaInfo()); await db.SaveChangesAsync(); }
        if (await db.Schema.SingleAsync() is not { Version: SchemaInfo.CurrentVersion }) throw new InvalidOperationException("Unsupported database schema. Stop writers. Apply migrate-operations, migrate-live, migrate-live-channels and migrate-office starting from the applicable schema. Use distinct new backup files.");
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
        if (!await db.Templates.AnyAsync())
        {
            foreach (var service in Rules.ServiceCodes)
            {
                string[] labels = service switch
                {
                    "A1" or "A" => ["Ghi danh", "Kiểm tra hồ sơ", "Xếp lịch", "Ôn lý thuyết", "Luyện thực hành", "Sát hạch", "Theo dõi nhận GPLX"],
                    "Cấp đổi GPLX" => ["Tiếp nhận", "Kiểm tra hồ sơ", "Theo dõi nộp hồ sơ", "Theo dõi kết quả"],
                    "Bổ túc tay lái" => ["Xác nhận nhu cầu", "Xếp lịch", "Thực hành", "Hoàn thành"],
                    _ => ["Ghi danh", "Kiểm tra hồ sơ", "Bàn giao", "Xếp lớp", "Theo dõi đào tạo", "Hoàn thành đào tạo", "Theo dõi sát hạch", "Theo dõi kết quả"]
                };
                db.Templates.Add(new JourneyTemplate { Name = "Mẫu " + service, Service = service, Steps = labels.Select((s,i) => new TemplateStep { Title = s, Position = i + 1 }).ToList() });
            }
            await db.SaveChangesAsync();
        }
    }
    public static void Check(IdentityResult result) { if (!result.Succeeded) throw new RuleException(string.Join("; ", result.Errors.Select(x => x.Description))); }
}

internal sealed class BootstrapPasswordRequiredException()
    : InvalidOperationException("Set Bootstrap__Password (12+ characters, unique) to create the first administrator.")
{
    public const int StartupExitCode = 23;
}
