using System.Net.Http.Headers;
using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private record NoticeDraft(string? Scope, int RecordId, string? Channel, string? Template, string? Detail);
    private record NoticePermission(string? Channel, bool Granted, string? Evidence);
    private static readonly string[] NoticeChannels = ["Zalo OA", "SMS", "Email"];
    private static readonly Dictionary<string, string> NoticeTemplates = new()
    {
        ["FollowUp"] = "DKHLX xin nhắc lịch tư vấn",
        ["Tuition"] = "DKHLX xin nhắc lịch đóng học phí theo thỏa thuận",
        ["Lesson"] = "DKHLX xin nhắc lịch học",
        ["Exam"] = "DKHLX xin nhắc lịch thi"
    };

    private static void MapCustomerNotices(RouteGroupBuilder staff)
    {
        var message = staff.MapGroup("/notices");
        message.MapGet("/{scope}/{id:int}", async (string scope,int id,AppDb db,ClaimsPrincipal u,IConfiguration cfg,IWebHostEnvironment env) =>
        {
            var contact=await NoticeContact(db,u,scope,id);
            if(!contact.HasValue)return Results.NotFound();
            var rows=db.CustomerNotices.Where(x=>scope=="Lead"?x.LeadId==id:x.EnrollmentId==id);
            return Results.Ok(new { enabled=RelayEndpoint(cfg,env)!=null, templates=NoticeTemplates, channels=NoticeChannels,
                permissions=await db.ContactPermissions.Where(x=>x.ContactId==contact&&x.Purpose=="Consultation"&&NoticeChannels.Contains(x.Channel))
                    .Select(x=>new{x.Channel,x.State,x.ChangedAt}).ToListAsync(),
                rows=await rows.OrderByDescending(x=>x.CreatedAt).Take(200).ToListAsync() });
        });
        message.MapPut("/{scope}/{id:int}/permission",async(string scope,int id,NoticePermission input,AppDb db,ClaimsPrincipal u,IConfiguration cfg)=>
        {
            await using var tx=await db.Database.BeginTransactionAsync();
            var contact=await NoticeContact(db,u,scope,id);
            if(!contact.HasValue)return Results.NotFound();
            var channel=Choice(input.Channel,NoticeChannels);
            var evidence=Required(input.Evidence,500);
            var state=input.Granted?"Granted":"Withdrawn";
            var linkedId=scope=="Enrollment"?await db.Enrollments.Where(x=>x.Id==id).Select(x=>x.LeadId).SingleAsync():id;
            var lead=linkedId.HasValue?await db.Leads.FindAsync(linkedId.Value):null;
            if(lead!=null)
                await CustomerCare.Permission(db,lead,channel,"Consultation",state,evidence,Actor(u),cfg);
            else
            {
                var row=await db.ContactPermissions.SingleOrDefaultAsync(x=>x.ContactId==contact&&x.Channel==channel&&x.Purpose=="Consultation");
                if(row==null)db.ContactPermissions.Add(row=new ContactPermission{ContactId=contact.Value,Channel=channel,Purpose="Consultation"});
                row.State=state;row.Evidence=evidence;row.ChangedAt=Now;
                if (!input.Granted) await CustomerCare.CancelWithdrawn(db,contact.Value,channel);
            }
            if(!input.Granted)
            {
                var queued=await db.CustomerNotices.Where(x=>x.ContactId==contact&&x.Channel==channel&&x.State=="Draft").ToListAsync();
                foreach(var row in queued){row.State="Cancelled";row.Result="Đã rút quyền tư vấn.";}
            }
            Audit(db,Actor(u),input.Granted?"GrantNotice":"WithdrawNotice",scope,id);
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        });
        message.MapPost("", async (NoticeDraft input,AppDb db,ClaimsPrincipal u) =>
        {
            var scope=Choice(input.Scope,["Lead","Enrollment"]);
            var channel=Choice(input.Channel,NoticeChannels);
            var kind=Choice(input.Template,NoticeTemplates.Keys.ToArray());
            var contact=await NoticeContact(db,u,scope,input.RecordId);
            if(!contact.HasValue)return Results.NotFound();
            Need(await NoticeDestination(db,contact.Value,channel)!=null,"Chưa có quyền tư vấn hoặc địa chỉ nhận hợp lệ trên kênh đã chọn.");
            var detail=Required(input.Detail,600);
            var notice=new CustomerNotice {Id=Guid.NewGuid(),ContactId=contact.Value,Channel=channel,
                LeadId=scope=="Lead"?input.RecordId:null,EnrollmentId=scope=="Enrollment"?input.RecordId:null,
                Template=kind,Content=NoticeTemplates[kind]+". "+detail,Actor=Actor(u)};
            db.CustomerNotices.Add(notice);Audit(db,Actor(u),"Draft","CustomerNotice",notice.Id);
            await db.SaveChangesAsync();return Results.Ok(new{notice.Id});
        });
        message.MapPost("/{id:guid}/send", SendNotice).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
    }

    private static Task<int?> NoticeContact(AppDb db,ClaimsPrincipal u,string scope,int id) => scope switch
    {
        "Lead" when IsAdmin(u)||u.IsInRole(Roles.Advisor) => Leads(db,u).Where(x=>x.Id==id).Select(x=>(int?)x.ContactId).SingleOrDefaultAsync(),
        "Enrollment" => Enrollments(db,u).Where(x=>x.Id==id).Select(x=>(int?)x.ContactId).SingleOrDefaultAsync(),
        _ => Task.FromResult<int?>(null)
    };

    private static async Task<string?> NoticeDestination(AppDb db,int contact,string channel)
    {
        if(!await db.ContactPermissions.AnyAsync(x=>x.ContactId==contact&&x.Channel==channel&&x.Purpose=="Consultation"&&x.State=="Granted"))
            return null;
        if(channel=="Zalo OA")
        {
            var candidates=await db.Conversations.Where(x=>x.ContactId==contact&&x.Provider==channel&&!x.Paused&&x.VerificationEvidence!="")
                .Select(x=>x.ExternalId).Distinct().Take(2).ToListAsync();
            return candidates.Count==1?candidates[0]:null;
        }
        var row=await db.Contacts.FindAsync(contact);
        var address=channel=="SMS"?row?.Phone:row?.Email;
        return string.IsNullOrWhiteSpace(address)?null:address;
    }

    private static Uri? RelayEndpoint(IConfiguration cfg,IWebHostEnvironment env)
    {
        if(env.IsDevelopment()||!cfg.GetValue<bool>("Notices:Enabled")||cfg["Notices:RelayToken"] is not {Length:>=32})
            return null;
        return Uri.TryCreate(cfg["Notices:RelayUrl"],UriKind.Absolute,out var uri) &&
            uri.Scheme==Uri.UriSchemeHttps && uri.UserInfo.Length==0 ? uri:null;
    }

    private static async Task<IResult> SendNotice(Guid id,AppDb db,ClaimsPrincipal user,IConfiguration cfg,
        IWebHostEnvironment env,IHttpClientFactory clients)
    {
        var endpoint=RelayEndpoint(cfg,env);
        if(endpoint==null)return Results.Json(new{error="Cổng gửi tin chưa được bật."},statusCode:503);
        string destination;
        CustomerNotice item;
        await using(var tx=await db.Database.BeginTransactionAsync())
        {
            var row=await db.CustomerNotices.SingleOrDefaultAsync(x=>x.Id==id);
            if(row==null)return Results.NotFound();
            item=row;
            Need(item.State=="Draft","Bản nháp đã được xử lý. Đối chiếu nhà cung cấp trước khi gửi lại.");
            destination=await NoticeDestination(db,item.ContactId,item.Channel)
                ?? throw new RuleException("Quyền tư vấn đã thay đổi hoặc chưa có địa chỉ nhận.");
            item.State="Submitting";
            item.Result="Yêu cầu đang chuyển tới cổng gửi";
            Audit(db,Actor(user),"SubmitNotice","CustomerNotice",id);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
        }
        try
        {
            // Recheck after reserving the dispatch, so a queued draft cannot outlive permission.
            if(await NoticeDestination(db,item.ContactId,item.Channel)!=destination)
                throw new RuleException("Quyền tư vấn hoặc địa chỉ nhận vừa thay đổi.");
            using var request=new HttpRequestMessage(HttpMethod.Post,endpoint);
            request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",cfg["Notices:RelayToken"]);
            request.Headers.Add("Idempotency-Key",id.ToString("N"));
            request.Content=JsonContent.Create(new { id, item.Channel, recipient=destination, item.Template, text=item.Content });
            using var response=await clients.CreateClient("customer-notices").SendAsync(request,HttpCompletionOption.ResponseHeadersRead);
            item.State=response.IsSuccessStatusCode?"Submitted":"NeedsReview";
            item.Result=response.IsSuccessStatusCode?"Cổng gửi đã nhận. Chờ trạng thái từ nhà cung cấp.":$"Cổng gửi trả HTTP {(int)response.StatusCode}";
        }
        catch(RuleException ex)
        {
            item.State="Cancelled";item.Result=ex.Message;
        }
        catch(Exception ex) when(ex is HttpRequestException or OperationCanceledException)
        {
            item.State="NeedsReview";item.Result="Chưa rõ kết quả. Đối chiếu nhà cung cấp theo mã tin.";
        }
        await db.SaveChangesAsync();
        return Results.Ok(new{item.State,item.Result});
    }
}
