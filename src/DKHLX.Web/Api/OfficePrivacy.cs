using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private static readonly string[] ConsentChannels = ["InPerson","Website","Phone","Zalo","Email","Paper","Other"];

    private static string MaskPhone(string value, bool full) =>
        full || value.Length == 0 ? value : value.Length > 3 ? "•••••••" + value[^3..] : "•••";

    private static void SetContactConsent(Contact contact, bool consent, string? channel, DateTimeOffset? time, string? evidence)
    {
        if (!consent)
        {
            contact.ConsentAt = null;
            contact.ConsentChannel = "";
            contact.ConsentEvidence = "";
            return;
        }
        Need(time != null && time.Value.Year >= 2000 && time.Value.UtcDateTime <= Now,
            "Nhập thời điểm đồng ý hợp lệ, không ở tương lai.");
        contact.ConsentAt=time!.Value.UtcDateTime;
        contact.ConsentChannel=Choice(channel,ConsentChannels);
        contact.ConsentEvidence=Required(evidence,500);
    }

    private static async Task CheckIdentity(AppDb db, Contact contact, string? cccd, IConfiguration cfg, ClaimsPrincipal user)
    {
        if (string.IsNullOrWhiteSpace(cccd)) return;
        Need(IsAdmin(user),"Chỉ quản trị được kiểm tra CCCD.");
        var fingerprint=Fingerprint(cccd,cfg);
        Need(!await db.Contacts.AnyAsync(c=>c.Id!=contact.Id && c.IdentityFingerprint==fingerprint),
            "CCCD đã có trong hồ sơ khác. Kiểm tra hồ sơ hiện có trước khi tạo hoặc sửa.");
        contact.IdentityFingerprint=fingerprint;
    }

    private record IdentityCheck(string? Cccd);

    private static string Fingerprint(string? cccd,IConfiguration cfg)
    {
        var value=Text(cccd,12);
        Need(value.Length==12 && value.All(char.IsAsciiDigit),"CCCD phải có đúng 12 chữ số.");
        var key=IdentityKey(cfg);
        Need(key!=null,"Kiểm tra CCCD chưa được cấu hình.");
        return Convert.ToHexString(HMACSHA256.HashData(key!,Encoding.ASCII.GetBytes(value)));
    }

    private static async Task<IResult> FindIdentity(IdentityCheck input,AppDb db,IConfiguration cfg)
    {
        var fingerprint=Fingerprint(input.Cccd,cfg);
        var match=await db.Contacts.Where(c=>c.IdentityFingerprint==fingerprint)
            .Select(c=>new{c.Id,c.Name,c.Area}).SingleOrDefaultAsync();
        return Results.Ok(new{match});
    }

    private static byte[]? IdentityKey(IConfiguration cfg)
    {
        var encoded=cfg["Privacy:CccdKey"];
        if (string.IsNullOrWhiteSpace(encoded)) return null;
        Span<byte> decoded=stackalloc byte[32];
        return Convert.TryFromBase64String(encoded,decoded,out var length) && length==decoded.Length ? decoded.ToArray() : null;
    }
}
