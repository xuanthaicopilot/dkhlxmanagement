using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;
namespace DKHLX.Web.Services;
internal static partial class LicenseLookupPrivacy
{
    internal static IDataProtector Protector(IDataProtectionProvider p)=>p.CreateProtector("DKHLX.LicenseLookup.v1");
    // Stable secret is encrypted by the existing persisted application keyring; never hash raw IDs without a secret.
    // Caller holds the SQLite write transaction. Fail closed if an established key cannot be decrypted.
    internal static async Task<string> Fingerprint(AppDb db,IDataProtectionProvider p,string value)
    {
        var secret=await db.LicenseLookupSecrets.SingleOrDefaultAsync(x=>x.Id==1);
        var protector=p.CreateProtector("DKHLX.LicenseLookup.FingerprintKey.v1");
        if(secret==null)
        {
            Need(!await db.LicenseLookups.AnyAsync(),"Không tìm thấy khóa tra cứu cũ. Cần khôi phục khóa trước khi tiếp tục.");
            secret=new LicenseLookupSecret{ProtectedKey=protector.Protect(Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)))};
            db.LicenseLookupSecrets.Add(secret);
            await db.SaveChangesAsync();
        }
        var key=Convert.FromBase64String(protector.Unprotect(secret.ProtectedKey));
        try { return Convert.ToHexString(HMACSHA256.HashData(key,Encoding.ASCII.GetBytes(value))); }
        finally { CryptographicOperations.ZeroMemory(key); }
    }
    internal static string Cccd(string? value)
    {
        var v=value?.Trim()??"";
        Need(v.Length==12 && v.All(char.IsAsciiDigit),"Xác nhận CCCD đúng 12 chữ số.");
        return v;
    }
    // Client re-encodes to JPG (no EXIF); server enforces actual JPEG SOF dimensions and length.
    internal static byte[] Image(string? value)
    {
        Need(value is {Length:>0 and <=900000},"Ảnh quá lớn hoặc chưa chọn.");
        byte[] bytes;
        try { bytes=Convert.FromBase64String(value!); }
        catch(FormatException) { throw new RuleException("Dữ liệu ảnh không hợp lệ."); }
        Need(bytes.Length is >8 and <=675000 && bytes[0]==0xff&&bytes[1]==0xd8&&bytes[^2]==0xff&&bytes[^1]==0xd9,"Chỉ nhận ảnh JPG tối đa 675 KB.");
        bool dimensions=false;int i=2;
        while(i+4<bytes.Length && bytes[i]==0xff)
        {
            while(i<bytes.Length && bytes[i]==0xff) i++;
            if(i>=bytes.Length)break;
            var marker=bytes[i++]; if(marker==0xda||marker==0xd9)break;
            if(i+2>bytes.Length)break;
            var len=(bytes[i]<<8)|bytes[i+1];if(len<2||i+len>bytes.Length)break;
            if(marker is >=0xc0 and <=0xcf && marker is not (0xc4 or 0xc8 or 0xcc) && len>=8)
            {
                int h=(bytes[i+3]<<8)|bytes[i+4],w=(bytes[i+5]<<8)|bytes[i+6];
                Need(w>0&&h>0&&w<=2400&&h<=2400&&(long)w*h<=5000000,"Kích thước ảnh không hợp lệ.");
                dimensions=true;break;
            }
            i+=len;
        }
        Need(dimensions,"Không đọc được kích thước JPG.");
        return bytes;
    }
    [GeneratedRegex(@"(?<![0-9])[0-9]{12}(?![0-9])",RegexOptions.CultureInvariant)]
    private static partial Regex IdRegex();
    // Tesseract may insert spaces inside a printed CCCD number after image resampling.
    // Treat only exactly twelve ASCII digits in a whitespace-separated run on one line
    // as a suggestion. No letters, cross-line joining, truncation or substitutions.
    [GeneratedRegex(@"[0-9]+(?:[ \t\u00a0]+[0-9]+)+",RegexOptions.CultureInvariant)]
    private static partial Regex SpacedIdRegex();
    internal static string[] OcrCandidates(string raw)
    {
        var exact=IdRegex().Matches(raw).Select(x=>x.Value).Distinct().Take(5).ToArray();
        if(exact.Length>0)return exact;
        return SpacedIdRegex().Matches(raw).Select(x=>new string(x.Value.Where(char.IsAsciiDigit).ToArray()))
            .Where(x=>x.Length==12).Distinct().Take(5).ToArray();
    }
    // Local OCR, no external provider, no disk plaintext, no logs or raw OCR response.
    internal static async Task<object> Ocr(byte[] image,IConfiguration cfg,CancellationToken ct)
    {
        var path=cfg["LicenseLookup:OcrPath"]??"/usr/bin/tesseract";
        if(!File.Exists(path)) return new { available=false, candidates=Array.Empty<string>() };
        var start=new ProcessStartInfo(path) { UseShellExecute=false, RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,CreateNoWindow=true };
        foreach(var arg in new[]{"stdin","stdout","-l","vie+eng","--psm","6"})start.ArgumentList.Add(arg);
        using var p=Process.Start(start)??throw new RuleException("Không thể mở OCR.");
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        try {
            var output=p.StandardOutput.ReadToEndAsync(timeout.Token);
            var err=p.StandardError.ReadToEndAsync(timeout.Token);
            await p.StandardInput.BaseStream.WriteAsync(image,timeout.Token);
            p.StandardInput.Close();
            await p.WaitForExitAsync(timeout.Token);
            var raw=await output;await err;
            var suggestedName="";
            if(p.ExitCode==0){
                var lines=raw.Split('\n',StringSplitOptions.TrimEntries|StringSplitOptions.RemoveEmptyEntries);
                for(var i=0;i<lines.Length;i++){
                    var line=lines[i];
                    var label=Regex.Match(line,@"(?i)(?:h[oọ].{0,12}t[eê]n|full\s*name)\s*[:/]*\s*(.*)$");
                    if(!label.Success)continue;
                    var value=label.Groups[1].Value.Trim();
                    if(value.Length<3 && i+1<lines.Length)value=lines[i+1].Trim();
                    if(value.Length is >=3 and <=80 && value.All(c=>char.IsLetter(c)||char.IsWhiteSpace(c)||c=='-'))suggestedName=value;
                    break;
                }
            }
            return new {available=true,candidates=p.ExitCode==0 ? OcrCandidates(raw):Array.Empty<string>(),suggestedName};
        } catch(OperationCanceledException) { if(!p.HasExited)p.Kill(true);return new {available=true,candidates=Array.Empty<string>()}; }
        finally { if(!p.HasExited)p.Kill(true); }
    }
}
