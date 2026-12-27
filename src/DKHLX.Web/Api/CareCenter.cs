using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal record BindThread(int LeadId,int ChannelId,string Provider,string ExternalId,string Evidence);
internal record DraftInput(string Content,string IdempotencyKey);
internal record PermissionInput(string Channel,string Purpose,string State,string Evidence);
internal record RuleInput(string Name,string Trigger,string Condition,string Mode,bool Enabled,int Revision);
internal record GradeInput(string Grade,int Score,Guid Version);
internal record PhoneInput(string Phone,string Evidence);
internal static class CareCenter
{
    private static IQueryable<Conversation> Visible(AppDb db,ClaimsPrincipal u) =>
        db.Conversations.Where(c=>Leads(db,u).Any(l=>l.Id==c.LeadId));

    internal static void MapCare(this WebApplication app)
    {
        var staff=app.MapGroup("/api").RequireAuthorization(p=>p.RequireRole(Roles.Admin,Roles.Advisor));
        var admin=app.MapGroup("/api").RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        staff.MapGet("/leads/{id:int}/interactions",async(int id,AppDb db,ClaimsPrincipal u,int? page,string? source,DateTime? from,DateTime? to)=>{
            var lead=await Leads(db,u).SingleOrDefaultAsync(l=>l.Id==id);
            return lead==null?Results.NotFound():await Timeline(db,u,lead.ContactId,id,page,source,from,to);
        });
        staff.MapGet("/contacts/{id:int}/interactions",async(int id,AppDb db,ClaimsPrincipal u,int? page,string? source,DateTime? from,DateTime? to)=>{
            if(!u.IsInRole(Roles.Admin) && !await Leads(db,u).AnyAsync(l=>l.ContactId==id))return Results.NotFound();
            if(!await db.Contacts.AnyAsync(c=>c.Id==id))return Results.NotFound();
            return await Timeline(db,u,id,null,page,source,from,to);
        });
        staff.MapGet("/leads/{id:int}/care",async(int id,AppDb db,ClaimsPrincipal u)=>{
            var l=await Leads(db,u).Include(x=>x.Contact).SingleOrDefaultAsync(x=>x.Id==id);if(l==null)return Results.NotFound();
            var ev=db.LiveInteractions.Where(x=>x.LeadId==id);
            var profile=await (from e in ev join s in db.SocialIdentities on e.SocialIdentityId equals s.Id orderby e.OccurredAt descending select new{s.Username,s.DisplayName,s.AvatarUrl}).FirstOrDefaultAsync();
            return Results.Ok(new{l.Score,l.Grade,l.ManualGrade,l.LastInteractionAt,profile,sessions=await ev.Select(x=>x.LiveSessionId).Distinct().CountAsync(),
                comments=await ev.CountAsync(x=>x.Kind=="Comment"),permissions=await db.ContactPermissions.Where(x=>x.ContactId==l.ContactId).Select(x=>new{x.Channel,x.Purpose,x.State,x.ChangedAt}).ToListAsync(),
                conversations=await Visible(db,u).Where(c=>c.LeadId==id).Select(c=>new{c.Id,c.Provider,c.Paused}).ToListAsync()});
        });
        staff.MapPut("/leads/{id:int}/grade",async(int id,GradeInput input,AppDb db,ClaimsPrincipal u)=>{
            var lead=await Leads(db,u).SingleOrDefaultAsync(l=>l.Id==id);if(lead==null)return Results.NotFound();Version(lead.Version,input.Version);
            Need(lead.Status is not ("Converted" or "Lost") && input.Score is >=0 and <=100,"Lead hoặc điểm không hợp lệ.");
            lead.Grade=Choice(input.Grade,["Unqualified","Cold","Warm","Hot","ReadyToRegister","NotInterested"]);lead.Score=input.Score;lead.ManualGrade=true;lead.Version=Guid.NewGuid();
            db.CareHistory.Add(new(){LeadId=id,ContactId=lead.ContactId,Kind="LeadScoreChanged",Detail=lead.Grade+" · "+lead.Score,Actor=UserId(u)});
            await db.SaveChangesAsync();return Results.Ok();
        });
        staff.MapPost("/leads/{id:int}/permission",async(int id,PermissionInput input,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var lead=await Leads(db,u).SingleOrDefaultAsync(l=>l.Id==id);if(lead==null)return Results.NotFound();
            await CustomerCare.Permission(db,lead,Choice(input.Channel,CustomerCare.Providers),Choice(input.Purpose,["Consultation","Marketing"]),
                Choice(input.State,["Granted","Withdrawn"]),input.Evidence,UserId(u),app.Configuration);
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        });
        admin.MapPost("/conversations",async(BindThread input,AppDb db,ClaimsPrincipal u)=>{
            var lead=await db.Leads.FindAsync(input.LeadId);if(lead==null || !await db.LiveChannels.AnyAsync(c=>c.Id==input.ChannelId))return Results.NotFound();
            var conv=new Conversation{LeadId=lead.Id,ContactId=lead.ContactId,Provider=Choice(input.Provider,CustomerCare.Providers),ExternalId=Required(input.ExternalId,160),
                VerificationEvidence=Required(input.Evidence,500),LiveChannelId=input.ChannelId,LastMessageAt=DateTime.UtcNow};
            db.Conversations.Add(conv);Audit(db,UserId(u),"VerifyThread","Lead",lead.Id);await db.SaveChangesAsync();return Results.Ok(new{conv.Id});
        });
        staff.MapGet("/conversations",async(AppDb db,ClaimsPrincipal u,int? leadId,string? provider,string? state,string? q,int? page)=>{
            var rows=from c in Visible(db,u) join contact in db.Contacts on c.ContactId equals contact.Id
                where (leadId==null || c.LeadId==leadId) && (provider==null || c.Provider==provider) &&
                    (state==null || state=="Unread" && c.Unread || state=="Paused" && c.Paused) &&
                    (q==null || contact.Name.Contains(q)) orderby c.LastMessageAt descending,c.Id descending
                select new {c.Id,c.LeadId,c.Provider,c.Paused,c.Unread,c.LastMessageAt,contact.Name};
            return await rows.Skip((Math.Clamp(page??1,1,100000)-1)*50).Take(50).ToListAsync();
        });
        staff.MapGet("/conversations/{id:int}/messages",async(int id,AppDb db,ClaimsPrincipal u,int? page)=>{
            var c=await Visible(db,u).SingleOrDefaultAsync(x=>x.Id==id);if(c==null)return Results.NotFound();
            return Results.Ok(new{c.Id,c.LeadId,c.Provider,c.Paused,c.Unread,rows=await db.Messages.Where(m=>m.ConversationId==id).OrderByDescending(m=>m.At).ThenByDescending(m=>m.Id)
                .Skip((Math.Clamp(page??1,1,100000)-1)*50).Take(50).Select(m=>new{m.Id,m.Content,m.At,m.Direction,m.State,m.PhoneReview,m.Sender}).ToListAsync()});
        });
        staff.MapPost("/conversations/{id:int}/state/{action}",async(int id,string action,AppDb db,ClaimsPrincipal u)=>{
            var c=await Visible(db,u).SingleOrDefaultAsync(x=>x.Id==id);if(c==null)return Results.NotFound();
            if(action=="read")c.Unread=false;else if(action=="takeover")c.Paused=true;else return Results.BadRequest();
            Audit(db,UserId(u),action,"Conversation",id);await db.SaveChangesAsync();return Results.Ok();
        });
        staff.MapPost("/conversations/{id:int}/messages/draft",async(int id,DraftInput input,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var c=await Visible(db,u).SingleOrDefaultAsync(x=>x.Id==id);if(c==null)return Results.NotFound();
            var key="draft/"+Required(input.IdempotencyKey,120);var content=Required(input.Content,3000);
            var old=await db.Messages.SingleOrDefaultAsync(x=>x.ConversationId==id && x.ExternalId==key);
            if(old!=null)return old.Content==content && old.Direction=="Outbound"?Results.Ok(new{old.Id,old.State}):Results.Conflict();
            if(await db.ContactPermissions.AnyAsync(x=>x.ContactId==c.ContactId && x.Channel==c.Provider && x.Purpose=="Consultation" && x.State=="Withdrawn"))return Results.StatusCode(403);
            var msg=new CustomerMessage{ConversationId=id,ExternalId=key,Content=content,Direction="Outbound",Sender=UserId(u),State="AwaitingApproval",At=DateTime.UtcNow};
            db.Messages.Add(msg);Audit(db,UserId(u),"Draft","Conversation",id);await db.SaveChangesAsync();await tx.CommitAsync();
            return Results.Ok(new{msg.Id,msg.State});
        });
        staff.MapPost("/conversations/{id:int}/messages/{msg:long}/approve",async(int id,long msg,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();var c=await Visible(db,u).SingleOrDefaultAsync(x=>x.Id==id);if(c==null)return Results.NotFound();
            var m=await db.Messages.SingleOrDefaultAsync(x=>x.Id==msg && x.ConversationId==id);if(m==null)return Results.NotFound();
            Need(m.Direction=="Outbound" && m.State=="AwaitingApproval","Tin chưa sẵn sàng để duyệt.");
            Need(await db.ContactPermissions.AnyAsync(x=>x.ContactId==c.ContactId && x.Channel==c.Provider && x.Purpose=="Consultation" && x.State=="Granted"),"Chưa có quyền tư vấn qua kênh này.");
            m.State="Approved";Audit(db,UserId(u),"ApproveDraft","Message",msg);await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        });
        staff.MapPost("/conversations/{id:int}/messages/send",async(int id,AppDb db,ClaimsPrincipal u)=>
            await Visible(db,u).AnyAsync(c=>c.Id==id)?Results.Json(new{error="Kênh gửi đang tắt. Chưa xác minh quyền nền tảng và chi phí."},statusCode:503):Results.NotFound());
        staff.MapPost("/conversations/{id:int}/messages/{msg:long}/phone",async(int id,long msg,PhoneInput input,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var c=await Visible(db,u).SingleOrDefaultAsync(x=>x.Id==id);if(c==null)return Results.NotFound();
            var m=await db.Messages.SingleOrDefaultAsync(x=>x.ConversationId==id && x.Id==msg && x.Direction=="Inbound");if(m==null)return Results.NotFound();
            Need(m.PhoneReview is "Review" or "SelfReported","Tin nhắn không chờ xác minh.");
            var phone=Phone(input.Phone);var evidence=Required(input.Evidence,500);
            var contact=await db.Contacts.SingleAsync(x=>x.Id==c.ContactId);
            Need((contact.Phone=="" || contact.Phone==phone) && !await db.Contacts.AnyAsync(x=>x.Id!=c.ContactId && x.Phone==phone),"Số xung đột, cần xác minh riêng.");
            contact.Phone=phone;m.PhoneReview="Verified";await CustomerCare.CancelCollectPhone(db,contact.Id);db.CareHistory.Add(new(){ContactId=contact.Id,LeadId=c.LeadId,Kind="PhoneVerified",Detail=evidence,Actor=UserId(u)});
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        });
        admin.MapGet("/automations",async(AppDb db)=>new{rules=await db.FollowUpRules.OrderBy(x=>x.Id).ToListAsync(),runs=await db.FollowUpExecutions.OrderByDescending(x=>x.Id).Take(100).ToListAsync()});
        admin.MapPost("/automations",async(RuleInput input,AppDb db,ClaimsPrincipal u)=>{
            var rule=new FollowUpRule();SetRule(rule,input);db.FollowUpRules.Add(rule);Audit(db,UserId(u),"CreateRule","Automation",rule.Trigger);
            await db.SaveChangesAsync();return Results.Ok(new{rule.Id});
        });
        admin.MapPut("/automations/{id:int}",async(int id,RuleInput input,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();var rule=await db.FollowUpRules.FindAsync(id);if(rule==null)return Results.NotFound();
            if(rule.Revision!=input.Revision)return Results.Conflict();SetRule(rule,input);rule.Revision++;
            Audit(db,UserId(u),"EditRule","Automation",id);await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        });
        admin.MapPost("/automations/executions/{id:long}/approve",async(long id,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();var run=await db.FollowUpExecutions.FindAsync(id);if(run==null)return Results.NotFound();
            var rule=await db.FollowUpRules.SingleAsync(x=>x.Id==run.RuleId);
            Need(rule.Enabled && rule.Revision==run.RuleRevision && run.Result=="AwaitingApproval","Lượt thực thi đã thay đổi.");
            var lead=await db.Leads.Include(x=>x.Contact).SingleAsync(x=>x.Id==run.LeadId);
            Need(lead.Status is not ("Lost" or "Converted") && (rule.Condition!="MissingPhone" || lead.Contact.Phone=="") &&
                (rule.Condition!="HasPhone" || lead.Contact.Phone!="") && (rule.Condition!="Hot" || lead.Grade is "Hot" or "ReadyToRegister"),"Điều kiện đã thay đổi.");
            Need(!await db.ContactPermissions.AnyAsync(p=>p.ContactId==lead.ContactId && p.Purpose=="Consultation" && p.State=="Withdrawn") &&
                (rule.Condition!="Hot" || await CustomerCare.CanClose(db,lead,app.Configuration)), "Quyền hoặc phạm vi phục vụ không còn phù hợp.");
            await CustomerCare.CreateTask(db,lead,rule);run.Result="TaskCreated";Audit(db,UserId(u),"ApproveTask","Execution",id);
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        });
    }
    private static void SetRule(FollowUpRule r,RuleInput i)
    {
        r.Name=Required(i.Name,120);r.Trigger=Choice(i.Trigger,CustomerCare.Triggers);r.Condition=Choice(i.Condition,CustomerCare.Conditions);
        r.Mode=Choice(i.Mode,["DryRun","Manual","ApprovalRequired","Automatic"]);r.Enabled=i.Enabled;r.Action="CreateTask";
    }

    // Only explicit Lead lifecycle actions are projected from the audit log. Never expose audit payloads.
    private sealed class LeadStatusAudit
    {
        public long Id { get; set; }
        public string RecordId { get; set; } = "";
        public DateTime At { get; set; }
        public string ActorId { get; set; } = "";
        public string? PreviousStatus { get; set; }
        public string? CurrentStatus { get; set; }
    }

    private static async Task<IResult> Timeline(AppDb db,ClaimsPrincipal u,int contact,int? lead,int? page,string? source,DateTime? from,DateTime? to)
    {
        var allowed=Leads(db,u).Where(l=>l.ContactId==contact && (lead==null || l.Id==lead)).Select(l=>l.Id);
        var all=u.IsInRole(Roles.Admin) && lead==null;
        var events=db.LiveInteractions.Where(e=>e.ContactId==contact && (all || e.LeadId!=null && allowed.Contains(e.LeadId.Value) ||
                e.LeadId==null && allowed.Any()))
            .Select(e=>new {At=e.OccurredAt,Source="LIVE",Detail=e.Kind+" · Kênh "+db.LiveSessions.Where(s=>s.Id==e.LiveSessionId).Select(s=>s.LiveChannelId).FirstOrDefault()+" · Phiên "+e.LiveSessionId+" · "+e.Content+(e.Reason==""?"":" · "+e.Reason),Id=e.Id});
        var history=db.CareHistory.Where(h=>h.ContactId==contact && (all || allowed.Contains(h.LeadId)))
            .Select(h=>new {h.At,Source="Care",Detail=h.Kind+" · "+h.Detail,Id=h.Id});
        var messages=from m in db.Messages join c in db.Conversations on m.ConversationId equals c.Id where allowed.Contains(c.LeadId)
            select new {m.At,Source="Message",Detail=c.Provider+" · "+m.Direction+" · "+m.State+" · "+m.Content,Id=m.Id};
        var tasks=Workflows.Visible(db,u).Where(a=>a.LeadId.HasValue && allowed.Contains(a.LeadId.Value))
            .Select(a=>new{At=a.CompletedAt??a.CreatedAt,Source="Activity",Detail=a.Kind+" · "+a.Title,Id=(long)a.Id});
        var enroll=Enrollments(db,u).Where(e=>e.ContactId==contact && (all || e.LeadId!=null && allowed.Contains(e.LeadId.Value)))
            .Select(e=>new{At=e.CreatedAt,Source="Enrollment",Detail=e.Service,Id=(long)e.Id});
        var runs=db.FollowUpExecutions.Where(r=>allowed.Contains(r.LeadId)).Select(r=>new{r.At,Source="Automation",Detail=r.Result,Id=r.Id});
        var visibleLeads=Leads(db,u).Where(l=>l.ContactId==contact && (lead==null || l.Id==lead));
        var leadAudit=db.AuditLogs.Where(a=>a.Entity=="Lead" && (a.Action=="Create" || a.Action=="Import"));
        var creation=visibleLeads.Select(l=>new {
            At = l.CreatedAt, Source = "LeadEvent", Detail = "Tạo Lead", Id = (long)l.Id,
            ActorName = (from a in leadAudit join actor in db.Users on a.ActorId equals actor.Id
                where a.RecordId==l.Id.ToString() orderby a.Id select actor.DisplayName).FirstOrDefault()
        });
        var lifecycle=from log in db.AuditLogs
            join l in visibleLeads on log.RecordId equals l.Id.ToString()
            where log.Entity=="Lead" && log.Action=="LeadNoteChanged"
            select new { log.At, Source="LeadEvent", Detail="Cập nhật ghi chú tư vấn", log.Id,
                ActorName=db.Users.Where(a=>a.Id==log.ActorId).Select(a=>a.DisplayName).FirstOrDefault() };
        // CASE keeps legacy or invalid JSON from throwing, and only state codes from LeadStates are returned.
        var audit=db.Database.SqlQueryRaw<LeadStatusAudit>("""
            SELECT "Id","RecordId","At","ActorId",
                CASE WHEN json_valid("Detail") THEN json_extract("Detail",'$.before.Status') END AS "PreviousStatus",
                CASE WHEN json_valid("Detail") THEN json_extract("Detail",'$.after.Status') END AS "CurrentStatus"
            FROM "AuditLogs" WHERE "Entity"='Lead' AND "Action"='Update'
            """);
        var states=from log in audit join l in visibleLeads on log.RecordId equals l.Id.ToString()
            where log.PreviousStatus!=null && log.CurrentStatus!=null && log.PreviousStatus!=log.CurrentStatus
                && LeadStates.Contains(log.PreviousStatus) && LeadStates.Contains(log.CurrentStatus)
            select new { log.At, Source="LeadEvent", Detail=log.PreviousStatus+" → "+log.CurrentStatus, log.Id,
                ActorName=db.Users.Where(a=>a.Id==log.ActorId).Select(a=>a.DisplayName).FirstOrDefault() };
        var q=events.Concat(history).Concat(messages).Concat(tasks).Concat(enroll).Concat(runs)
            .Select(x=>new {x.At,x.Source,x.Detail,x.Id,ActorName=(string?)null})
            .Concat(creation).Concat(lifecycle).Concat(states);
        if(!string.IsNullOrEmpty(source))q=q.Where(x=>x.Source==source);
        if(from!=null)q=q.Where(x=>x.At>=from);if(to!=null)q=q.Where(x=>x.At<=to);
        return Results.Ok(await q.OrderByDescending(x=>x.At).ThenBy(x=>x.Source).ThenByDescending(x=>x.Id).Skip((Math.Clamp(page??1,1,100000)-1)*50).Take(50).ToListAsync());
    }
}
