using System.Text.RegularExpressions;
using DKHLX.Web.Api;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Services;

internal static class CustomerCare
{
    internal static readonly string[] Providers = ["TikTok","Zalo OA","Website","SMS","Email","Điện thoại"];
    internal static readonly string[] Triggers = ["LeadCreated","LiveCommentReceived","PhoneNumberCaptured","MessageReceived","ConsentGranted","ConsentWithdrawn"];
    internal static readonly string[] Conditions = ["Always","MissingPhone","HasPhone","Hot"];
    internal static async Task Trigger(AppDb db, Lead lead, string trigger, string key)
    {
        if (trigger is not "ConsentWithdrawn" && await db.ContactPermissions.AnyAsync(p=>p.ContactId==lead.ContactId && p.Purpose=="Consultation" && p.State=="Withdrawn")) return;
        var rules = await db.FollowUpRules.Where(x => x.Enabled && x.Trigger == trigger).ToListAsync();
        foreach (var rule in rules) {
            if (await db.FollowUpExecutions.AnyAsync(x=>x.RuleId==rule.Id && x.EventKey==key)) continue;
            var phone = await db.Contacts.Where(x=>x.Id==lead.ContactId).Select(x=>x.Phone).SingleAsync();
            var matches = rule.Condition switch { "Always"=>true,"MissingPhone"=>phone.Length==0,"HasPhone"=>phone.Length>0,"Hot"=>lead.Grade is "Hot" or "ReadyToRegister", _=>false };
            if (!matches) continue;
            var run = new FollowUpExecution { RuleId=rule.Id, LeadId=lead.Id, RuleRevision=rule.Revision, EventKey=key, Result="DryRun" };
            if (rule.Mode == "ApprovalRequired") run.Result="AwaitingApproval";
            if (rule.Mode is "Automatic" or "Manual") {
                await CreateTask(db,lead,rule);
                run.Result="TaskCreated";
            }
            db.FollowUpExecutions.Add(run);
        }
    }
    internal static async Task CreateTask(AppDb db, Lead lead, FollowUpRule rule)
    {
        string source = $"followup/{rule.Id}/{lead.Id}";
        if (await db.Activities.AnyAsync(x=>x.SourceKey==source && !x.Done)) return;
        db.Activities.Add(new Activity { LeadId=lead.Id, OwnerId=lead.OwnerId, Kind="FollowUp",
            Title=rule.Name, DueAt=DateTime.UtcNow.Date.AddDays(1), SourceKey=source,
            Notes="Kiểm tra quyền liên hệ và lịch sử trước khi tư vấn." });
    }

    internal static async Task<IResult> Receive(InboundMessage input, HttpContext http, AppDb db, IConfiguration cfg, IHostEnvironment env)
    {
        LiveIntake.CheckOrigin(input.Origin,cfg,env);
        var channel = LiveIntake.Client(http).LiveChannelId;
        var provider = Choice(input.Provider,Providers);
        var external = Required(input.ExternalConversationId,160);
        var id = Required(input.ExternalMessageId,160);
        var time = LiveIntake.EventTime(input.OccurredAt);
        Need(!string.IsNullOrWhiteSpace(input.Content) && input.Content.Length <= 3000,"Tin nhắn không hợp lệ.");
        await using var tx = await db.Database.BeginTransactionAsync();
        var conv = await db.Conversations.SingleOrDefaultAsync(x=>x.LiveChannelId==channel && x.ExternalId==external && x.Provider==provider);
        if (conv==null) return Results.NotFound();
        var previous=await db.Messages.SingleOrDefaultAsync(x=>x.ConversationId==conv.Id && x.ExternalId==id);
        if (previous!=null) return previous.Direction=="Inbound" && previous.Content==input.Content && previous.At==time
            ? Results.Ok(new { duplicate=true }) : Results.Conflict();
        var msg = new CustomerMessage { ConversationId=conv.Id, ExternalId=id, Direction="Inbound", Content=input.Content, State="Received", Sender="Customer", At=time };
        db.Messages.Add(msg);
        if (time>conv.LastMessageAt) conv.LastMessageAt=time;
        conv.Unread=true;
        var lead=await db.Leads.Include(x=>x.Contact).SingleAsync(x=>x.Id==conv.LeadId);
        if(lead.Contact.LastInteractionAt==null || lead.Contact.LastInteractionAt<time)lead.Contact.LastInteractionAt=time;
        var capture=await Capture(db,lead.Contact,msg);
        await db.SaveChangesAsync();
        var eventKey="message/"+msg.Id;
        if (capture) await CancelCollectPhone(db,lead.ContactId);
        if (capture && !conv.Paused && lead.Status is not ("Lost" or "Converted")) await Trigger(db,lead,"PhoneNumberCaptured",eventKey+"/phone");
        if (!conv.Paused && lead.Status is not ("Lost" or "Converted")) await Trigger(db,lead,"MessageReceived",eventKey);
        if (Regex.IsMatch(LeadClassifier.Fold(input.Content.Trim()),@"^(stop|dung lien he|tu choi lien he|khong lien he(?: nua)?)[.!]?$")) {
            await Permission(db,lead,provider,"Consultation","Withdrawn","Tin nhắn đến #"+msg.Id,"intake");
        }
        await db.SaveChangesAsync(); await tx.CommitAsync();
        return Results.Ok(new { msg.Id, msg.PhoneReview });
    }

    private static async Task<bool> Capture(AppDb db, Contact contact, CustomerMessage msg)
    {
        var matches=Regex.Matches(msg.Content,@"(?<![\d+])(?:\+84|0)(?:[ .()-]*\d){8,11}(?!\d)");
        if (matches.Count==0) return false;
        msg.PhoneReview="Review";
        if (matches.Count!=1) return false;
        var n=Regex.Replace(matches[0].Value,@"[ .()-]","");
        n=n.StartsWith("+84") ? "0"+n[3..] : n;
        if (!Regex.IsMatch(n,@"^0[35789]\d{8}$")) return false;
        var own=LeadClassifier.Fold(msg.Content[..matches[0].Index]).Trim();
        if (!Regex.IsMatch(own,@"^(?:sdt|so dien thoai|so) (?:cua )?(?:minh|toi|em)(?: la)?\s*[:=]?$") ||
            msg.Content[(matches[0].Index+matches[0].Length)..].Trim().TrimEnd('.','!').Length>0) return false;
        if (contact.Phone.Length>0 && contact.Phone!=n || await db.Contacts.AnyAsync(x=>x.Id!=contact.Id && x.Phone==n)) return false;
        if (contact.Phone==n) { msg.PhoneReview="Existing"; return false; }
        contact.Phone=n; msg.PhoneReview="SelfReported";
        Audit(db,"messaging-intake","PhoneSelfReported","Message",msg.ConversationId);
        return true;
    }

    internal static async Task CancelCollectPhone(AppDb db,int contactId)
    {
        var leads=db.Leads.Where(l=>l.ContactId==contactId).Select(l=>l.Id);
        var rules=db.FollowUpRules.Where(r=>r.Condition=="MissingPhone").Select(r=>r.Id);
        await db.FollowUpExecutions.Where(r=>leads.Contains(r.LeadId) && rules.Contains(r.RuleId) && r.Result=="AwaitingApproval")
            .ExecuteUpdateAsync(s=>s.SetProperty(r=>r.Result,"Cancelled"));
        foreach(var rule in await rules.ToListAsync()) {
            var prefix="followup/"+rule+"/";
            var version=Guid.NewGuid();
            await db.Activities.Where(a=>a.LeadId.HasValue && leads.Contains(a.LeadId.Value) && !a.Done && a.SourceKey!=null && a.SourceKey.StartsWith(prefix))
                .ExecuteUpdateAsync(s=>s.SetProperty(a=>a.Done,true).SetProperty(a=>a.State,"Cancelled").SetProperty(a=>a.Version,version));
        }
    }

    internal static async Task Permission(AppDb db, Lead lead, string channel, string purpose, string state, string evidence, string actor)
    {
        var row = await db.ContactPermissions.SingleOrDefaultAsync(x=>x.ContactId==lead.ContactId && x.Channel==channel && x.Purpose==purpose);
        if (row==null) { row=new ContactPermission {ContactId=lead.ContactId,Channel=channel,Purpose=purpose}; db.ContactPermissions.Add(row); }
        row.State=state; row.ChangedAt=DateTime.UtcNow; row.Evidence=Required(evidence,500);
        if (state=="Withdrawn" && purpose=="Consultation") {
            var threads=db.Conversations.Where(x=>x.ContactId==lead.ContactId && x.Provider==channel);
            await db.Messages.Where(x=>threads.Any(c=>c.Id==x.ConversationId) && (x.State=="AwaitingApproval" || x.State=="Approved" || x.State=="Draft"))
                .ExecuteUpdateAsync(s=>s.SetProperty(x=>x.State,"Cancelled"));
            var related=db.Leads.Where(l=>l.ContactId==lead.ContactId).Select(l=>l.Id);
            var revision = Guid.NewGuid();
            await db.Activities.Where(a => a.LeadId != null && related.Contains(a.LeadId.Value) &&
                !a.Done && a.State == "Open" && a.SourceKey != null && a.SourceKey.StartsWith("lead-intelligence/"))
                .ExecuteUpdateAsync(s => s.SetProperty(a => a.State, "Cancelled")
                    .SetProperty(a => a.Done, true).SetProperty(a => a.Version, revision));
            await db.FollowUpExecutions.Where(r=>related.Contains(r.LeadId) && r.Result=="AwaitingApproval").ExecuteUpdateAsync(s=>s.SetProperty(x=>x.Result,"Cancelled"));
            await threads.ExecuteUpdateAsync(s=>s.SetProperty(x=>x.Paused,true));
        }
        Audit(db,actor,purpose+"/"+channel+"/"+state,"Contact",lead.ContactId);
        db.CareHistory.Add(new CareChange { ContactId=lead.ContactId, LeadId=lead.Id, Kind="Permission"+state, Detail=channel+" · "+purpose+" · "+row.Evidence, Actor=actor });
        await Trigger(db,lead,state=="Granted"?"ConsentGranted":"ConsentWithdrawn",Guid.NewGuid().ToString("N"));
    }
}
