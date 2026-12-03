using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
namespace DKHLX.Web.Services;
public record CalendarEvent(string Key,string Summary,DateTime Start,DateTime End);
public record CalendarResult(int Published,int Failed,string Message);
public class CalendarPublisher(HttpClient http,IConfiguration cfg)
{
    public static bool Configured(IConfiguration c)=>new[]{"GoogleCalendar:ClientId","GoogleCalendar:ClientSecret","GoogleCalendar:RefreshToken","GoogleCalendar:CalendarId","GoogleCalendar:InstanceId"}.All(k=>!string.IsNullOrWhiteSpace(c[k]));
    public async Task<CalendarResult> Publish(List<CalendarEvent> events,CancellationToken ct)
    {
        if(!Configured(cfg))throw new RuleException("Chưa cấu hình OAuth Google Calendar. Có thể tải ICS.");
        using var tokenResp=await http.PostAsync("https://oauth2.googleapis.com/token",new FormUrlEncodedContent(new Dictionary<string,string>{{"client_id",cfg["GoogleCalendar:ClientId"]!},{"client_secret",cfg["GoogleCalendar:ClientSecret"]!},{"refresh_token",cfg["GoogleCalendar:RefreshToken"]!},{"grant_type","refresh_token"}}),ct);
        if(!tokenResp.IsSuccessStatusCode)throw new RuleException("Google OAuth từ chối xác thực. Kiểm tra cấu hình.");using var json=JsonDocument.Parse(await tokenResp.Content.ReadAsStringAsync(ct));var token=json.RootElement.GetProperty("access_token").GetString();var root="https://www.googleapis.com/calendar/v3/calendars/"+Uri.EscapeDataString(cfg["GoogleCalendar:CalendarId"]!)+"/events";int ok=0,failed=0;
        foreach(var e in events){try{var id=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(cfg["GoogleCalendar:InstanceId"]+":"+e.Key))).ToLowerInvariant();var body=new{id,summary=e.Summary,start=new{dateTime=e.Start.ToString("O"),timeZone="Asia/Ho_Chi_Minh"},end=new{dateTime=e.End.ToString("O"),timeZone="Asia/Ho_Chi_Minh"}};using var put=new HttpRequestMessage(HttpMethod.Put,root+"/"+id){Content=JsonContent.Create(body)};put.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);using var response=await http.SendAsync(put,ct);if(response.StatusCode==HttpStatusCode.NotFound){using var post=new HttpRequestMessage(HttpMethod.Post,root){Content=JsonContent.Create(body)};post.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);using var created=await http.SendAsync(post,ct);if(created.IsSuccessStatusCode)ok++;else failed++;}else if(response.IsSuccessStatusCode)ok++;else failed++;}catch(HttpRequestException){failed++;}catch(TaskCanceledException) when(!ct.IsCancellationRequested){failed++;}}
        return new CalendarResult(ok,failed,"Đồng bộ một chiều các lịch đang hoạt động; không tự xóa sự kiện cũ. Không gửi tên hoặc số điện thoại.");
    }
}
