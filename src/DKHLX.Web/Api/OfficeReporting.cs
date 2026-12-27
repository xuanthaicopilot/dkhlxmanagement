using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private record SessionCostInput(long Amount);

    private static void MapOfficeReporting(RouteGroupBuilder a,RouteGroupBuilder staff)
    {
        var reports=a.MapGroup("").RequireAuthorization(p=>p.RequireRole(Roles.Admin,Roles.Finance));
        reports.MapGet("/reports/funnel",Funnel);
        MapRevenueProfit(reports);
        reports.MapGet("/reports/live-finance",LiveFinance);
        reports.MapPut("/reports/live-finance/{id:int}",async(int id,SessionCostInput input,AppDb db,ClaimsPrincipal u)=>
        {
            await using var tx=await db.Database.BeginTransactionAsync();
            if(!await db.LiveSessions.AnyAsync(x=>x.Id==id))return Results.NotFound();
            var row=await db.LiveSessionCosts.FindAsync(id);
            if(row==null)db.LiveSessionCosts.Add(row=new LiveSessionCost{LiveSessionId=id});
            AuditChange(db,u,"LiveSessionCost",id,new{row.Amount},new{input.Amount});
            row.Amount=Money(input.Amount);
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        });
        staff.MapGet("/search",SearchRecords);
        staff.MapGet("/contacts/{id:int}/overview",async(int id,AppDb db,ClaimsPrincipal u,V3Features features)=>
        {
            var contact=await VisibleContacts(db,u).Where(x=>x.Id==id).Select(x=>new
                {x.Id,x.Name,x.Area,Phone=MaskPhone(x.Phone,IsAdmin(u)),Email=IsAdmin(u)?x.Email:null,x.ConsentAt}).SingleOrDefaultAsync();
            if(contact==null)return Results.NotFound();
            var leads=u.IsInRole(Roles.Coordinator)?[]:await Leads(db,u).Where(x=>x.ContactId==id)
                .Select(x=>new{x.Id,x.Service,x.Source,x.Status,x.FollowUpAt}).ToListAsync();
            var enrollments=await Enrollments(db,u).Where(x=>x.ContactId==id)
                .Select(x=>new{x.Id,x.Service,x.Status,x.CreatedAt}).ToListAsync();
            var labels=await ServiceLabels(db,features,enrollments.Select(x=>x.Id));
            var tiktok=u.IsInRole(Roles.Admin)||u.IsInRole(Roles.Advisor)
                ? await db.SocialIdentities.Where(s=>s.ContactId==id && s.Provider=="TikTokLIVE")
                    .OrderByDescending(s=>s.IdScope=="global/user-id").ThenByDescending(s=>s.LastSeenAt)
                    .Select(s=>new{s.Username,s.DisplayName,s.AvatarUrl,s.ExternalUserId,s.LastSeenAt}).FirstOrDefaultAsync()
                : null;
            var quarantined=IsAdmin(u) && await db.LiveQuarantineCandidates.AnyAsync(c=>c.ContactId==id);
            return Results.Ok(new{contact,tiktok,leads,quarantined,enrollments=enrollments.Select(x=>new{x.Id,
                service=labels.GetValueOrDefault(x.Id)?.Label(x.Service)??x.Service,x.Status,x.CreatedAt})});
        });
    }

    private static async Task<IResult> SearchRecords(string? q, AppDb db,ClaimsPrincipal u,V3Features features)
    {
        var term=Required(q,100);
        Need(term.Length>=2,"Nhập ít nhất 2 ký tự.");
        var code=int.TryParse(term.TrimStart('#'),out var id)?id:0;
        var key=SqliteSearch.Fold(term);
        var phone=term.StartsWith('#')?null:SqliteSearch.PhoneOrNull(term);
        var leads=u.IsInRole(Roles.Coordinator)?[]:await Leads(db,u)
            .Where(x=>(key!=""&&SqliteSearch.Fold(x.Contact.Name).Contains(key))||x.Id==code||
                (phone!=null&&x.Contact.Phone==phone)).OrderByDescending(x=>x.Id).Take(12)
            .Select(x=>new{x.Id,x.Contact.Name,x.Service,x.Status}).ToListAsync();
        var learners=await Enrollments(db,u).Where(x=>(key!=""&&SqliteSearch.Fold(x.Contact.Name).Contains(key))||
                x.Id==code||(phone!=null&&x.Contact.Phone==phone))
            .OrderByDescending(x=>x.Id).Take(12).Select(x=>new{x.Id,x.Contact.Name,x.Service,x.Status}).ToListAsync();
        var classes=await db.Courses.Where(x=>(key!=""&&SqliteSearch.Fold(x.Name).Contains(key))||x.Id==code)
            .OrderByDescending(x=>x.StartAt).Take(12).Select(x=>new{x.Id,x.Name,x.Service}).ToListAsync();
        var labels=await ServiceLabels(db,features,learners.Select(x=>x.Id));
        // Keep legacy payload unchanged; add a distinct-person result with identical row scope.
        var people=await PersonRows(db,u,PersonMatches(db,u,term).OrderByDescending(x=>x.Id).Take(12)).ToListAsync();
        return Results.Ok(new{people,leads,learners=learners.Select(x=>new{x.Id,x.Name,
            service=labels.GetValueOrDefault(x.Id)?.Label(x.Service)??x.Service,x.Status}),classes});
    }

    private record FunnelKey(string Source,string Owner,int? PartnerId);
    private record FunnelBucket(FunnelKey Key,string Partner,int Leads,int Contacts,int Enrolled,int Paying,int Completed,
        long Tuition,long Revenue,long KnownCost,int Unpriced);

    private static async Task<IResult> Funnel(AppDb db, V3Features features, DateOnly? from,DateOnly? to,string? source,string? owner,int? partnerId)
    {
        CheckDays(from,to);
        var end=to??LocalDay;var first=from??(end.Year==2000&&end.DayOfYear<30?new DateOnly(2000,1,1):end.AddDays(-29));
        CheckDays(first,end);
        Need(end.DayNumber-first.DayNumber<=366,"Chọn tối đa 367 ngày mỗi báo cáo.");
        var starts=StartOfLocalDay(first);var ends=StartOfLocalDay(end.AddDays(1));
        var leads=db.Leads.AsNoTracking().Where(x=>x.CreatedAt>=starts&&x.CreatedAt<ends);
        if(!string.IsNullOrWhiteSpace(source))leads=leads.Where(x=>x.Source==source);
        if(!string.IsNullOrWhiteSpace(owner))leads=leads.Where(x=>x.OwnerId==owner);
        var enrollments=db.Enrollments.AsNoTracking().Where(x=>x.CreatedAt<ends);
        var cohort=await (from lead in leads
            join e in enrollments on lead.Id equals e.LeadId into converted
            from e in converted.DefaultIfEmpty()
            where partnerId==null || e!=null && e.PartnerId==partnerId
            select new {lead.ContactId,lead.Source,Owner=lead.OwnerId,PartnerId=e==null?null:e.PartnerId,
                Partner=e==null||e.Partner==null?"":e.Partner.Name,
                EnrollmentId=e==null?(int?)null:e.Id,Status=e==null?"":e.Status,Cost=e==null?null:e.BaseCostAgreed}).ToListAsync();
        var direct=await enrollments.Where(x=>x.LeadId==null&&x.CreatedAt>=starts&&
                (partnerId==null||x.PartnerId==partnerId)&&(owner==null||owner==""||x.OwnerId==owner))
            .Select(x=>new{x.ContactId,Source="Ghi danh trực tiếp",Owner=x.OwnerId,x.PartnerId,Partner=x.Partner==null?"":x.Partner.Name,
                EnrollmentId=(int?)x.Id,x.Status,Cost=x.BaseCostAgreed}).ToListAsync();
        var all=cohort.Select(x=>(Row:x,IsLead:true)).Concat(direct.Where(x=>string.IsNullOrWhiteSpace(source)||x.Source==source)
            .Select(x=>(Row:x,IsLead:false))).ToList();
        var ids=all.Where(x=>x.Row.EnrollmentId.HasValue).Select(x=>x.Row.EnrollmentId!.Value).ToArray();
        var costs=features.StudentFinance?await db.EnrollmentDeals.AsNoTracking().Where(x=>ids.Contains(x.EnrollmentId))
            .ToDictionaryAsync(x=>x.EnrollmentId,x=>x.Cost):new Dictionary<int,long?>();
        var ledger=await db.Payments.AsNoTracking().Where(x=>ids.Contains(x.EnrollmentId)&&x.PaidAt<ends)
            .GroupBy(x=>x.EnrollmentId).Select(g=>new{Id=g.Key,
                Tuition=g.Sum(x=>x.Kind=="TuitionReceipt"?x.Amount:x.Kind=="TuitionRefund"?-x.Amount:0),
                Revenue=g.Sum(x=>x.Kind=="ReferralReceipt"||x.Kind=="ExamReceipt"?x.Amount:
                    x.Kind=="ReferralRefund"||x.Kind=="ExamRefund"?-x.Amount:0)}).ToDictionaryAsync(x=>x.Id);
        var owners=await db.Users.ToDictionaryAsync(x=>x.Id,x=>x.DisplayName);
        var buckets=all.GroupBy(x=>new FunnelKey(x.Row.Source,x.Row.Owner,x.Row.PartnerId)).Select(g=>
        {
            var enrolled=g.Where(x=>x.Row.EnrollmentId.HasValue&&x.Row.Status!="Cancelled").ToList();
            var paid=g.Select(x=>ledger.GetValueOrDefault(x.Row.EnrollmentId??0)).Where(x=>x!=null).ToList();
            return new FunnelBucket(g.Key,g.First().Row.Partner,g.Count(x=>x.IsLead),g.Select(x=>x.Row.ContactId).Distinct().Count(),
                enrolled.Count,enrolled.Count(x=>ledger.GetValueOrDefault(x.Row.EnrollmentId!.Value)?.Tuition>0),
                enrolled.Count(x=>x.Row.Status=="Completed"),paid.Sum(x=>x!.Tuition),paid.Sum(x=>x!.Revenue),
                enrolled.Sum(x=>costs.GetValueOrDefault(x.Row.EnrollmentId!.Value,x.Row.Cost)??0),
                enrolled.Count(x=>!costs.GetValueOrDefault(x.Row.EnrollmentId!.Value,x.Row.Cost).HasValue));
        }).Select(x=>new{x.Key.Source,x.Key.Owner,ownerName=owners.GetValueOrDefault(x.Key.Owner,"Chưa phân công"),
            x.Key.PartnerId,x.Partner,x.Leads,x.Contacts,x.Enrolled,x.Paying,x.Completed,x.Tuition,x.Revenue,x.KnownCost,x.Unpriced})
            .OrderByDescending(x=>x.Enrolled).ThenByDescending(x=>x.Leads).ToList();
        return Results.Ok(new{from=first,to=end,rows=buckets,uniqueContacts=all.Select(x=>x.Row.ContactId).Distinct().Count()});
    }

    private static async Task<IResult> LiveFinance(AppDb db,DateOnly? from,DateOnly? to)
    {
        CheckDays(from,to);
        var end=to??LocalDay;var first=from??(end.Year==2000&&end.DayOfYear<30?new DateOnly(2000,1,1):end.AddDays(-29));
        CheckDays(first,end);
        Need(end.DayNumber-first.DayNumber<=366,"Chọn tối đa 367 ngày mỗi báo cáo.");
        var starts=StartOfLocalDay(first);var ends=StartOfLocalDay(end.AddDays(1));
        var sessions=await (from s in db.LiveSessions.AsNoTracking() join c in db.LiveChannels.AsNoTracking() on s.LiveChannelId equals c.Id
            where s.StartedAt>=starts && s.StartedAt<ends
            orderby s.StartedAt descending
            select new{s.Id,s.StartedAt,s.EndedAt,s.ExternalRoomId,c.Username,
                Cost=db.LiveSessionCosts.Where(x=>x.LiveSessionId==s.Id).Select(x=>(long?)x.Amount).SingleOrDefault()}).ToListAsync();
        var rooms=sessions.Select(x=>x.Id).ToArray();
        var links=db.LiveComments.Where(x=>x.LeadId!=null);
        var attributed=await db.Leads.Select(l=>new {l.Id,
            Session=links.Where(x=>x.LeadId==l.Id).OrderBy(x=>x.OccurredAt).ThenBy(x=>x.Id)
                .Select(x=>(int?)x.LiveSessionId).FirstOrDefault()})
            .Where(x=>x.Session!=null && rooms.Contains(x.Session.Value)).ToListAsync();
        var leadIds=attributed.Select(x=>x.Id).ToArray();
        var learners=await db.Enrollments.Where(x=>x.LeadId!=null&&leadIds.Contains(x.LeadId.Value)&&x.CreatedAt<ends)
            .Select(x=>new{x.Id,x.LeadId,x.Status}).ToDictionaryAsync(x=>x.LeadId!.Value);
        var learnerIds=learners.Values.Select(x=>x.Id).ToArray();
        var payments=(await db.Payments.Where(x=>learnerIds.Contains(x.EnrollmentId)&&x.PaidAt<ends).ToListAsync())
            .ToLookup(x=>x.EnrollmentId);
        var rows=sessions.Select(s=>
        {
            var ids=attributed.Where(x=>x.Session==s.Id).Select(x=>x.Id).ToList();
            var registrations=ids.Where(learners.ContainsKey).Select(x=>learners[x]).ToList();
            var ledger=registrations.SelectMany(x=>payments[x.Id]).ToList();
            var revenue=Net(ledger,"Referral")+Net(ledger,"Exam");
            return new{s.Id,s.StartedAt,s.EndedAt,s.ExternalRoomId,s.Username,s.Cost,Leads=ids.Count,
                Enrolled=registrations.Count(x=>x.Status!="Cancelled"),Tuition=Net(ledger,"Tuition"),
                Revenue=revenue,AfterSessionCost=s.Cost.HasValue?revenue-s.Cost:(long?)null};
        });
        return Results.Ok(new{from=first,to=end,rows});
    }

    private static async Task<IResult> ListAudit(AppDb db,int? page,int? size,string? action,string? entity,
        DateOnly? from,DateOnly? to,string? order)
    {
        CheckDays(from,to);
        var (number,limit)=Paging(page,size);
        var q=db.AuditLogs.AsNoTracking();
        if(!string.IsNullOrWhiteSpace(action))q=q.Where(x=>x.Action==action);
        if(!string.IsNullOrWhiteSpace(entity))q=q.Where(x=>x.Entity==entity);
        if(from.HasValue)q=q.Where(x=>x.At>=StartOfLocalDay(from.Value));
        if(to.HasValue)q=q.Where(x=>x.At<StartOfLocalDay(to.Value.AddDays(1)));
        var sort=order=="oldest"?q.OrderBy(x=>x.Id):q.OrderByDescending(x=>x.Id);
        var total=await q.CountAsync();
        var entries=await (from log in sort.Skip((number-1)*limit).Take(limit)
            join u in db.Users on log.ActorId equals u.Id into users
            from user in users.DefaultIfEmpty()
            select new{log.Id,log.ActorId,actorName=user==null?log.ActorId:user.DisplayName,
                log.Action,log.Entity,log.RecordId,log.Detail,log.At}).ToListAsync();
        return Results.Ok(Page(entries,total,number,limit));
    }
}
