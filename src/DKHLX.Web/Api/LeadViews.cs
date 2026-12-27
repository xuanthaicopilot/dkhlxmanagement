using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal record LeadSelection(int Id,Guid Version);
internal record TaskBatch(LeadSelection[] Items,string Title,string IdempotencyKey);

internal static class LeadViews
{
    internal static IQueryable<Lead> Filter(IQueryable<Lead> q, AppDb db, IQueryCollection f)
    {
        string Value(string k)=>f[k].ToString().Trim();
        var query=Value("q");var status=Value("status");
        if (query != "")
        {
            var key = SqliteSearch.Fold(query);
            var phoneKey = SqliteSearch.PhoneOrNull(query) ?? query;
            var handle = query.TrimStart('@').ToLowerInvariant();
            q = q.Where(x => (key != "" && (SqliteSearch.Fold(x.Contact.Name).Contains(key) ||
                SqliteSearch.Fold(x.Service).Contains(key))) || x.Contact.Phone.Contains(phoneKey) ||
                db.SocialIdentities.Any(i=>i.ContactId==x.ContactId && (i.Username.ToLower()==handle || i.ExternalUserId==query)) ||
                db.LiveInteractions.Any(e=>e.ContactId==x.ContactId && e.Username.ToLower()==handle));
        }
        if(status=="Caring")q=q.Where(x=>x.Status!="Converted" && x.Status!="Lost");
        else if(status!="")q=q.Where(x=>x.Status==status);
        var phone=Value("phone");var permission=Value("permission");var channel=Value("provider");var source=Value("source");
        var area=Value("area");var grade=Value("grade");var service=Value("service");var owner=Value("owner");
        if(phone=="yes")q=q.Where(x=>x.Contact.Phone!="");
        if(phone=="no")q=q.Where(x=>x.Contact.Phone=="");
        if(phone=="review")q=q.Where(l=>db.Conversations.Any(c=>c.LeadId==l.Id && db.Messages.Any(m=>m.ConversationId==c.Id && (m.PhoneReview=="Review" || m.PhoneReview=="SelfReported"))));
        var permissions=db.ContactPermissions.Where(p=>p.Purpose=="Consultation" && (channel=="" || p.Channel==channel));
        if(permission=="Unknown")q=q.Where(l=>!permissions.Any(p=>p.ContactId==l.ContactId));
        else if(permission!="")q=q.Where(l=>permissions.Any(p=>p.ContactId==l.ContactId && p.State==permission));
        if(source!="")q=q.Where(l=>l.Source==source);if(service!="")q=q.Where(l=>l.Service==service);
        if(owner!="")q=q.Where(l=>l.OwnerId==owner);if(area!="")q=q.Where(l=>l.Contact.Area.Contains(area));if(grade!="")q=q.Where(l=>l.Grade==grade);
        if(int.TryParse(Value("session"),out var room))q=q.Where(l=>db.LiveInteractions.Any(x=>x.LiveSessionId==room && x.LeadId==l.Id));
        if(Value("returning")=="yes")q=q.Where(l=>db.LiveInteractions.Where(x=>x.ContactId==l.ContactId).Select(x=>x.LiveSessionId).Distinct().Count()>1);
        if(DateTimeOffset.TryParse(Value("from"),out var start))q=q.Where(l=>l.CreatedAt>=start.UtcDateTime);
        if(DateTimeOffset.TryParse(Value("to"),out var end))q=q.Where(l=>l.CreatedAt<=end.UtcDateTime);
        var consulted=Value("consulted");
        if(consulted!="")q=q.Where(l=>db.Activities.Any(a=>a.LeadId==l.Id && a.Done && (a.Kind=="Call" || a.Kind=="Appointment" || a.Kind=="FollowUp"))==(consulted=="yes"));
        var messaging=Value("messaging");
        var messages=from m in db.Messages join c in db.Conversations on m.ConversationId equals c.Id select new{c.LeadId,m.Direction,m.State,m.At};
        var sent=messages.Where(x=>x.Direction=="Outbound" && x.State=="Delivered");
        if(messaging=="sent")q=q.Where(l=>sent.Any(x=>x.LeadId==l.Id));
        if(messaging=="none")q=q.Where(l=>!sent.Any(x=>x.LeadId==l.Id));
        if(messaging=="replied")q=q.Where(l=>messages.Any(x=>x.LeadId==l.Id && x.Direction=="Inbound"));
        if(messaging=="waiting")q=q.Where(l=>sent.Any(s=>s.LeadId==l.Id && !messages.Any(m=>m.LeadId==l.Id && m.Direction=="Inbound" && m.At>=s.At)));
        if(Value("enrolled")=="yes")q=q.Where(l=>db.Enrollments.Any(e=>e.LeadId==l.Id));
        if(Value("due")=="yes")
        {
            var cutoff=DateTime.UtcNow;
            q=q.Where(l=>l.Status!="Converted"&&l.Status!="Lost"&&l.FollowUpAt!=null&&l.FollowUpAt<=cutoff);
        }
        if(Value("consent")=="missing")q=q.Where(l=>l.Contact.ConsentAt==null&&
            !permissions.Any(p=>p.ContactId==l.ContactId && p.State=="Granted"));
        if(Value("link")=="unconfirmed")q=q.Where(l=>l.Source=="TikTok"&&
            !db.SocialIdentities.Any(x=>x.ContactId==l.ContactId&&x.Provider=="TikTokLIVE"&&x.VerificationEvidence!=""));
        if(Value("sla")=="overdue")
        {
            var now=DateTime.UtcNow;var limit=now.AddDays(-3);
            q=q.Where(l=>l.Status!="Converted"&&l.Status!="Lost"&&
                (l.FollowUpAt!=null?l.FollowUpAt<now:(l.LastInteractionAt??l.CreatedAt)<limit));
        }
        return q;
    }
    internal static void MapLeadViews(this WebApplication app)
    {
        app.MapPost("/api/leads/bulk-tasks",async(TaskBatch input,ClaimsPrincipal user,AppDb db)=>{
            Need(input.Items is {Length:>0 and <=100} && input.Items.Select(x=>x.Id).Distinct().Count()==input.Items.Length,"Chọn 1–100 Lead khác nhau.");
            var key=Required(input.IdempotencyKey,100);var title=Required(input.Title,160);
            await using var tx=await db.Database.BeginTransactionAsync();
            foreach(var row in input.Items) {
                var l=await Leads(db,user).SingleOrDefaultAsync(x=>x.Id==row.Id);if(l==null)return Results.NotFound();
                var source="bulk/"+UserId(user)+"/"+key+"/"+l.Id;
                var existing=await db.Activities.SingleOrDefaultAsync(a=>a.SourceKey==source);
                if(existing!=null){if(existing.Title!=title)return Results.Conflict();continue;}
                Version(l.Version,row.Version);Need(l.Status is not ("Lost" or "Converted"),"Chỉ tạo việc cho Lead mở.");
                db.Activities.Add(new Activity{LeadId=l.Id,OwnerId=l.OwnerId,CreatedBy=UserId(user),Title=title,Kind="FollowUp",SourceKey=source});
            }
            Audit(db,UserId(user),"BulkTasks","Lead",input.Items.Length);await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin,Roles.Advisor));
    }
}
