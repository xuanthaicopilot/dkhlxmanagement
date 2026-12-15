using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private sealed record UpdateAccountInput(string? DisplayName, string? Role, int? ContactId, int? PartnerId, string? Version);

    private static async Task<bool> IsCurrentAccountAdmin(UserManager<AppUser> users, ClaimsPrincipal principal)
    {
        var actor = await users.FindByIdAsync(Actor(principal));
        return actor is { Disabled: false } && await users.IsInRoleAsync(actor, Roles.Admin);
    }

    private static async Task ValidateAccountLinks(AppDb db, string role, int? contactId, int? partnerId)
    {
        Need(role != Roles.Student || contactId.HasValue && await db.Contacts.AnyAsync(c => c.Id == contactId),
            "Học viên phải liên kết hồ sơ cá nhân.");
        Need(role != Roles.Partner || partnerId.HasValue && await db.Partners.AnyAsync(p => p.Id == partnerId && p.Active),
            "Đối tác phải liên kết đơn vị đang hoạt động.");
    }

    private static async Task<IResult> CreateAccount(UserInput input, AppDb db, UserManager<AppUser> users, ClaimsPrincipal principal)
    {
        var username = Required(input.Username, 100);
        await using var tx = await db.Database.BeginTransactionAsync();
        if (!await IsCurrentAccountAdmin(users, principal)) return Results.Forbid();
        var existing = await users.FindByNameAsync(username);
        if (existing != null)
            return Results.Conflict(new { error = existing.Disabled
                ? "Tên đăng nhập đã có trên tài khoản vô hiệu hóa. Tìm tài khoản đó, chỉnh quyền nếu cần rồi chọn Kích hoạt lại."
                : "Tên đăng nhập đã tồn tại. Chọn Chỉnh sửa trên tài khoản hiện có." });
        var role = Choice(input.Role, Roles.All);
        await ValidateAccountLinks(db, role, input.ContactId, input.PartnerId);
        var account = new AppUser
        {
            UserName = username, DisplayName = Required(input.DisplayName),
            ContactId = role == Roles.Student ? input.ContactId : null,
            PartnerId = role == Roles.Partner ? input.PartnerId : null,
            LockoutEnabled = true
        };
        Seed.Check(await users.CreateAsync(account, Required(input.Password, 200)));
        Seed.Check(await users.AddToRoleAsync(account, role));
        Audit(db, Actor(principal), "Create", "User", account.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { account.Id });
    }

    private static async Task<IResult> UpdateAccount(string id, UpdateAccountInput input, AppDb db,
        UserManager<AppUser> users, ClaimsPrincipal principal)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        if (!await IsCurrentAccountAdmin(users, principal)) return Results.Forbid();
        var account = await users.FindByIdAsync(id);
        if (account == null) return Results.NotFound();
        if (string.IsNullOrWhiteSpace(input.Version) || input.Version != account.ConcurrencyStamp)
            return Results.Conflict(new { error = "Tài khoản đã thay đổi. Hãy đóng cửa sổ, tải lại danh sách rồi thử lại." });

        var role = Choice(input.Role, Roles.All);
        var oldRoles = await users.GetRolesAsync(account);
        var roleChanged = oldRoles.Count != 1 || oldRoles[0] != role;
        Need(account.Id != Actor(principal) || !roleChanged, "Không thể tự đổi quyền tài khoản đang dùng.");
        await ValidateAccountLinks(db, role, input.ContactId, input.PartnerId);
        var before = new { roles = oldRoles.ToArray(), account.ContactId, account.PartnerId };
        var name = Required(input.DisplayName);
        var contactId = role == Roles.Student ? input.ContactId : null;
        var partnerId = role == Roles.Partner ? input.PartnerId : null;
        var accessChanged = roleChanged || account.ContactId != contactId || account.PartnerId != partnerId;
        var displayNameChanged = name != account.DisplayName;
        if (!accessChanged && !displayNameChanged) return Results.Ok();

        if (roleChanged)
        {
            var obsolete = oldRoles.Where(r => r != role).ToArray();
            if (obsolete.Length > 0) Seed.Check(await users.RemoveFromRolesAsync(account, obsolete));
            if (!oldRoles.Contains(role)) Seed.Check(await users.AddToRoleAsync(account, role));
        }
        account.DisplayName = name;
        account.ContactId = contactId;
        account.PartnerId = partnerId;
        if (accessChanged) Seed.Check(await users.UpdateSecurityStampAsync(account));
        else Seed.Check(await users.UpdateAsync(account));

        AuditChange(db, principal, "User", account.Id, before,
            new { roles = new[] { role }, account.ContactId, account.PartnerId, displayNameChanged });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok();
    }

    private static async Task<IResult> ResetAccountPassword(string id, UserPassword input, AppDb db,
        UserManager<AppUser> users, ClaimsPrincipal principal)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        if (!await IsCurrentAccountAdmin(users, principal)) return Results.Forbid();
        var account = await users.FindByIdAsync(id);
        if (account == null) return Results.NotFound();
        Need(account.Id != Actor(principal), "Dùng đổi mật khẩu cá nhân.");
        var token = await users.GeneratePasswordResetTokenAsync(account);
        Seed.Check(await users.ResetPasswordAsync(account, token, Required(input.Password, 200)));
        Audit(db, Actor(principal), "ResetPassword", "User", id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok();
    }

    private static async Task<IResult> SetAccountDisabled(string id, bool disabled, AppDb db,
        UserManager<AppUser> users, ClaimsPrincipal principal)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        if (!await IsCurrentAccountAdmin(users, principal)) return Results.Forbid();
        var account = await users.FindByIdAsync(id);
        if (account == null) return Results.NotFound();
        Need(!disabled || account.Id != Actor(principal), "Không thể tự vô hiệu hóa tài khoản đang dùng.");
        if (account.Disabled == disabled) return Results.Ok();
        if (!disabled)
        {
            var roles = await users.GetRolesAsync(account);
            Need(roles.Count == 1 && Roles.All.Contains(roles[0]), "Cần lưu một vai trò hợp lệ trước khi kích hoạt lại.");
            await ValidateAccountLinks(db, roles[0], account.ContactId, account.PartnerId);
        }
        account.Disabled = disabled;
        Seed.Check(await users.UpdateSecurityStampAsync(account));
        Audit(db, Actor(principal), disabled ? "Disable" : "Enable", "User", account.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok();
    }
}
