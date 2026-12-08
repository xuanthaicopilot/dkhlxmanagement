using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using static DKHLX.Web.Services.Rules;
namespace DKHLX.Web.Api;
public static class Integrations
{
    public static void MapIntegrations(this WebApplication app)
    {
        app.MapPost("/api/intake/leads",async(IntakeInput i,AppDb db,HttpContext ctx,IConfiguration config,UserManager<AppUser> um)=>{
            var token=config["Intake:Token"];if(string.IsNullOrEmpty(token)||token.Length<32)return Results.StatusCode(503);var provided=ctx.Request.Headers.Authorization.ToString();if(!CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes("Bearer "+token)),SHA256.HashData(Encoding.UTF8.GetBytes(provided))))return Results.Unauthorized();
            var owner=await um.FindByNameAsync(config["Intake:OwnerUsername"]??"admin");if(owner==null||owner.Disabled||!(await um.IsInRoleAsync(owner,Roles.Admin)||await um.IsInRoleAsync(owner,Roles.Advisor)))return Results.StatusCode(503);
            var external=Required(i.ExternalId,150);var name=Required(i.Name);var phone=Phone(i.Phone);var service=Choice(i.Service,ServiceCodes);var evidence=Required(i.ConsentEvidence,500);Need(i.Consent,"Cần xác nhận thông báo và đồng ý phù hợp.");await using var tx=await db.Database.BeginTransactionAsync();var existing=await db.Leads.Include(l=>l.Contact).SingleOrDefaultAsync(l=>l.ExternalId==external);if(existing!=null){Need(existing.Contact.Phone==phone&&existing.Contact.Name==name&&existing.Service==service,"Mã gửi đã được dùng.");return Results.Ok(new{accepted=true,duplicate=true});}
            // Public intake never overwrites existing contact consent or merges a shared phone automatically.
            var matches=await db.Contacts.Where(c=>c.Phone==phone).Take(2).ToListAsync();
            if(matches.Count>1 || (matches.Count==1 && matches[0].Name!=name))
                return Results.Conflict(new {error="Số điện thoại cần được đối chiếu với hồ sơ hiện có."});
            var c=matches.SingleOrDefault()??new Contact{Name=name,Phone=phone,Email=Email(i.Email),Area=Text(i.Area),
                ConsentAt=DateTime.UtcNow,ConsentChannel="Website",ConsentEvidence=evidence};
            if(c.Id==0)db.Contacts.Add(c);
            var l=new Lead{Contact=c,Service=service,Source=Required(i.Source,80),Campaign=Text(i.Campaign,200),OwnerId=owner.Id,ExternalId=external};db.Leads.Add(l);await db.SaveChangesAsync();Audit(db,"website-intake","Create","Lead",l.Id);await Workflows.RecordLead(db,l,"website-intake","Tiếp nhận từ website");await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{accepted=true});
        }).AllowAnonymous().RequireRateLimiting("intake");
        var c=app.MapGroup("/api/calendar").RequireAuthorization(p=>p.RequireRole(Roles.Admin,Roles.Advisor,Roles.Coordinator));
        c.MapGet("/export.ics",async(AppDb db,ClaimsPrincipal u)=>{
            var list=await Events(db,u);var b=new StringBuilder("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//DKHLX//Student Manager//VI\r\nCALSCALE:GREGORIAN\r\n");foreach(var e in list){b.Append("BEGIN:VEVENT\r\nUID:").Append(e.Key).Append("@dkhlx\r\nDTSTAMP:").Append(DateTime.UtcNow.ToString("yyyyMMdd'T'HHmmss'Z'")).Append("\r\nDTSTART:").Append(e.Start.ToString("yyyyMMdd'T'HHmmss'Z'")).Append("\r\nDTEND:").Append(e.End.ToString("yyyyMMdd'T'HHmmss'Z'")).Append("\r\nSUMMARY:").Append(e.Summary).Append("\r\nEND:VEVENT\r\n");}b.Append("END:VCALENDAR\r\n");Audit(db,UserId(u),"ExportCalendar","Calendar",list.Count);await db.SaveChangesAsync();return Results.File(Encoding.UTF8.GetBytes(b.ToString()),"text/calendar; charset=utf-8","dkhlx-calendar.ics");
        });
        c.MapGet("/status",(IConfiguration config)=>Results.Ok(new{configured=CalendarPublisher.Configured(config)}));
        c.MapPost("/publish",async(AppDb db,ClaimsPrincipal u,CalendarPublisher publisher,CancellationToken ct)=>{var events=await Events(db,u);Need(events.Count<=100,"Tối đa 100 sự kiện đang chờ; dùng ICS hoặc thu hẹp dữ liệu trước.");var result=await publisher.Publish(events,ct);Audit(db,UserId(u),"PublishCalendar","Calendar",result.Published);await db.SaveChangesAsync(ct);return Results.Ok(result);}).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
    }
    private static async Task<List<CalendarEvent>> Events(AppDb db,ClaimsPrincipal u){var now=DateTime.UtcNow.AddDays(-7);var tasks=await Workflows.Visible(db,u).Where(x=>!x.Done&&x.State==Workflows.Open&&x.DueAt>=now).OrderBy(x=>x.DueAt).Take(300).ToListAsync();var sessions=await db.Sessions.Where(s=>s.StartAt>=now&&(u.IsInRole(Roles.Admin)||db.Enrollments.Any(e=>e.CourseId==s.CourseId&&e.OwnerId==UserId(u)&&(e.Status=="Pending"||e.Status=="Active")))).OrderBy(s=>s.StartAt).Take(300).ToListAsync();return tasks.Select(x=>new CalendarEvent("task-"+x.Id,"DKHLX - Công việc #"+x.Id,Utc(x.DueAt!.Value),Utc(x.DueAt.Value).AddMinutes(30))).Concat(sessions.Select(x=>new CalendarEvent("session-"+x.Id,"DKHLX - Lịch đào tạo #"+x.Id,Utc(x.StartAt),Utc(x.EndAt)))).ToList();}
}
