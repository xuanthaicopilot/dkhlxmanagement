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
    private static readonly string[] Staff = [Roles.Admin, Roles.Advisor, Roles.Coordinator];
    private static bool IsAdmin(ClaimsPrincipal u) => u.IsInRole(Roles.Admin);
    private static bool IsFinance(ClaimsPrincipal u) => IsAdmin(u) || u.IsInRole(Roles.Finance);
    private static string Actor(ClaimsPrincipal u) => UserId(u);
    private static DateTime Now => DateTime.UtcNow;
    private static object Page<T>(List<T> rows, int total, int page, int size) => new { rows, total, page, size };
    internal static (int page, int size) Paging(int? page, int? size) => (Math.Clamp(page ?? 1, 1, 100000), Math.Clamp(size ?? 30, 1, 100));
    public static void MapManagement(this WebApplication app)
    {
        var a = app.MapGroup("/api").RequireAuthorization();
        a.MapGet("/me", async (ClaimsPrincipal u, UserManager<AppUser> um, IConfiguration cfg) => { var x = await um.GetUserAsync(u); return x == null ? Results.Unauthorized() : Results.Ok(new { x.Id, x.DisplayName, x.UserName, role = (await um.GetRolesAsync(x)).FirstOrDefault(), legalKbEnabled = cfg.GetValue<bool>("LEGAL_KB_ENABLED"), careCopilotEnabled = CareCopilot.Enabled(cfg), leadScoringEnabled = cfg.GetValue<bool>("LEAD_SCORING_ENABLED") }); });
        a.MapPost("/me/change-password", async (ChangePassword input, ClaimsPrincipal u, UserManager<AppUser> um, SignInManager<AppUser> signIn) => { var x = await um.GetUserAsync(u); if (x == null) return Results.Unauthorized(); Seed.Check(await um.ChangePasswordAsync(x, input.Current ?? "", input.New ?? "")); await signIn.RefreshSignInAsync(x); return Results.Ok(); });
        a.MapGet("/meta", (IConfiguration cfg, V3Features features) => Results.Ok(new { features.StudentFinance, extraFee = ExtraFee, licenseClasses = LicenseClasses, services = ServiceCodes, leadStates = LeadStates, enrollmentStates = EnrollmentStates, stepStates = StepStates, handoverStates = HandoverStates, paymentKinds = PaymentKinds, consentChannels=ConsentChannels, identityCheckConfigured=IdentityKey(cfg)!=null })).RequireAuthorization(p => p.RequireRole(Staff.Concat([Roles.Finance]).ToArray()));
        var staff = a.MapGroup("").RequireAuthorization(p => p.RequireRole(Staff));
        var leads = a.MapGroup("/leads").RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Advisor));
        leads.MapGet("", async (AppDb db, ClaimsPrincipal u, int? page, int? size, HttpRequest request) => {
            var (p,s) = Paging(page,size); var query = LeadViews.Filter(Leads(db,u),db,request.Query);
            var total = await query.CountAsync();
            var ordered = request.Query["sort"].ToString() switch
            {
                "score"=>query.OrderByDescending(x=>x.Score).ThenByDescending(x=>x.Id),
                "oldest"=>query.OrderBy(x=>x.Id),
                "name"=>query.OrderBy(x=>x.Contact.Name).ThenBy(x=>x.Id),
                "followup"=>query.OrderBy(x=>x.FollowUpAt==null).ThenBy(x=>x.FollowUpAt).ThenBy(x=>x.Id),
                _=>query.OrderByDescending(x=>x.Id)
            };
            var rows = await ordered.Skip((p-1)*s).Take(s).Select(x => new { x.Id, x.ContactId, name=x.Contact.Name,
                phone=MaskPhone(x.Contact.Phone,IsAdmin(u)), x.Service, x.Source, x.Status, x.OwnerId, x.FollowUpAt,
                x.CreatedAt, x.LastInteractionAt, x.Grade, x.Score, x.Version }).ToListAsync();
            return Results.Ok(Page(rows,total,p,s));
        });
        leads.MapGet("/{id:int}", async (int id, AppDb db, ClaimsPrincipal u) => {
            var x = await Leads(db,u).Include(x=>x.Contact).SingleOrDefaultAsync(x=>x.Id==id); if(x==null)return Results.NotFound(); var activities = await Workflows.Visible(db,u).Where(a=>a.LeadId==id).OrderByDescending(a=>a.Id).Select(a=>new {a.Id,a.Title,a.Notes,a.Kind,a.Done,a.DueAt,a.Version,a.State,a.Outcome,a.OwnerId,a.ActualAt,a.CompletedAt,a.NextStep}).ToListAsync(); var nextLinkedFollowUpAt=await Workflows.Visible(db,u).Where(a=>a.LeadId==id && !a.Done && a.DueAt!=null && (a.Kind=="Call" || a.Kind=="Appointment" || a.Kind=="FollowUp")).MinAsync(a=>a.DueAt); var ownerName=await db.Users.Where(a=>a.Id==x.OwnerId).Select(a=>a.DisplayName).SingleOrDefaultAsync(); var canTryArchive=IsAdmin(u) || await CreatedByAdvisor(db,"Lead",id,u); var archive=ArchivePolicy(canTryArchive,IsAdmin(u),canTryArchive?await LeadArchiveBlock(db,x):null); return Results.Ok(new { x.Id,x.ContactId,contact=new{x.Contact.Id,x.Contact.Name,x.Contact.Phone,x.Contact.Email,x.Contact.Area,x.Contact.ConsentAt},x.Service,x.Score,x.Grade,x.Source,x.Campaign,x.ReferralSource,x.Status,x.LostReason,x.Notes,x.OwnerId,ownerName,x.FollowUpAt,nextLinkedFollowUpAt,x.Version,canArchive=archive.CanArchive,archiveBlock=archive.Block,activities });
        });
        leads.MapPost("", async (LeadInput input, AppDb db, ClaimsPrincipal u, IConfiguration cfg) => {
            await using var tx = await db.Database.BeginTransactionAsync();
            // Manual demand on an existing canonical LIVE customer: preserve the original lead and append history.
            if(input.ContactId is int cid && await VisibleContacts(db,u).AnyAsync(c=>c.Id==cid) &&
                await db.SocialIdentities.AnyAsync(s=>s.ContactId==cid && s.Provider=="TikTokLIVE" && s.IdScope=="global/user-id")) {
                var prior = await db.Leads.Where(l=>l.ContactId==cid).OrderBy(l=>l.Status=="Converted" || l.Status=="Lost").ThenBy(l=>l.Id).FirstOrDefaultAsync();
                if(prior!=null) {
                    if(!await Leads(db,u).AnyAsync(l=>l.Id==prior.Id)) return Results.NotFound();
                    var service=Choice(input.Service,ServiceCodes);var source=Required(input.Source,80);
                    Need(string.IsNullOrWhiteSpace(input.OwnerId) || input.OwnerId==prior.OwnerId,"Dùng bàn giao CTV để đổi người phụ trách.");
                    var detail=service+" · "+source;
                    if(!string.IsNullOrWhiteSpace(input.Campaign)) detail+=" · "+Text(input.Campaign,200);
                    if(!string.IsNullOrWhiteSpace(input.ReferralSource)) detail+=" · "+Text(input.ReferralSource,200);
                    if(!string.IsNullOrWhiteSpace(input.Notes)) detail+=" · "+Text(input.Notes,3000);
                    db.CareHistory.Add(new CareChange{ContactId=cid,LeadId=prior.Id,Kind="Nhu cầu bổ sung",Detail=detail,Actor=Actor(u)});
                    if(input.FollowUpAt.HasValue) {
                        Need(prior.Status is not ("Converted" or "Lost"),"Lead đã đóng; dùng công việc để ghi lịch hẹn.");
                        prior.FollowUpAt=Utc(input.FollowUpAt);await Workflows.SyncLeadAppointment(db,prior,Actor(u));
                    }
                    prior.LastInteractionAt=Now;prior.Version=Guid.NewGuid();
                    Audit(db,Actor(u),"AddLiveDemand","Lead",prior.Id);await db.SaveChangesAsync();await tx.CommitAsync();
                    return Results.Ok(new {prior.Id,prior.ContactId,demandAppended=true});
                }
            }
            var lead = await CreateLead(db,input,u,cfg); await db.SaveChangesAsync(); Audit(db,Actor(u),"Create","Lead",lead.Id); if (lead.Notes.Length != 0) Audit(db,Actor(u),"LeadNoteChanged","Lead",lead.Id); await Workflows.RecordLead(db,lead,Actor(u),"Tiếp nhận Lead"); await db.SaveChangesAsync(); await tx.CommitAsync(); return Results.Ok(new {lead.Id,lead.ContactId});
        });
        leads.MapPut("/{id:int}", async (int id, LeadEdit input, AppDb db, ClaimsPrincipal u) => {
            await using var tx = await db.Database.BeginTransactionAsync();
            var x = await Leads(db,u).SingleOrDefaultAsync(x=>x.Id==id);
            if(x==null)return Results.NotFound();
            Version(x.Version,input.Version);
            var converted = x.Status=="Converted";
            var status=Choice(input.Status,LeadStates);
            if (converted)
                Need(IsAdmin(u) && status==x.Status && input.Service==x.Service && Utc(input.FollowUpAt)==x.FollowUpAt,
                    "Lead đã ghi danh: không được thay đổi trạng thái, dịch vụ hoặc giờ hẹn gốc.");
            else Need(status!="Converted","Sử dụng chức năng ghi danh.");
            Need(!IsAdmin(u) || string.IsNullOrWhiteSpace(input.OwnerId) || input.OwnerId==x.OwnerId,
                "Dùng bàn giao CTV để đổi người phụ trách.");
            var previousFollowUp = x.FollowUpAt;
            var newNotes = Text(input.Notes,3000);
            if (newNotes != x.Notes) Audit(db,Actor(u),"LeadNoteChanged","Lead",id);
            AuditChange(db,u,"Lead",id,new{x.Status,x.FollowUpAt},new{Status=status,FollowUpAt=status=="Lost"?null:Utc(input.FollowUpAt)});
            x.Status=status;
            x.LostReason=status=="Lost"?Required(input.LostReason??x.LostReason,500):"";
            x.Service=input.Service==x.Service ? x.Service : Choice(input.Service,ServiceCodes);
            x.Source=Required(input.Source,80);
            if(IsAdmin(u) && input.Campaign!=null) x.Campaign=Text(input.Campaign,200);
            if(input.ReferralSource!=null) x.ReferralSource=Text(input.ReferralSource,200);
            x.Notes=newNotes;
            x.FollowUpAt=status=="Lost"?null:Utc(input.FollowUpAt);
            if(previousFollowUp!=x.FollowUpAt) await Workflows.SyncLeadAppointment(db,x,Actor(u));
            x.Version=Guid.NewGuid();
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok();
        });
        var contacts = staff.MapGroup("/contacts");
        contacts.MapPost("", CreateDirectContact).RequireAuthorization(p => p.RequireRole(Roles.Admin));
        contacts.MapPost("/check-identity",FindIdentity).RequireAuthorization(policy=>policy.RequireRole(Roles.Admin));
        contacts.MapGet("", async (AppDb db, ClaimsPrincipal u, string? q, int? page, int? size) => {
            var (p,s)=Paging(page,size); var query=VisibleContacts(db,u);var handle=q?.Trim().TrimStart('@').ToLowerInvariant() ?? "";if(!string.IsNullOrWhiteSpace(q))query=query.Where(x=>x.Phone.Contains(q)||x.Name.Contains(q) ||
            db.SocialIdentities.Any(i=>i.ContactId==x.Id && (i.Username.ToLower()==handle || i.ExternalUserId==q)) ||
            db.LiveInteractions.Any(e=>e.ContactId==x.Id && e.Username.ToLower()==handle)); var total=await query.CountAsync();var rows=await query.OrderByDescending(x=>x.Id).Skip((p-1)*s).Take(s).Select(x=>new{x.Id,x.Name,phone=MaskPhone(x.Phone,IsAdmin(u)),email=IsAdmin(u)?x.Email:null,x.Area,x.ConsentAt}).ToListAsync();return Results.Ok(Page(rows,total,p,s));
        });
        contacts.MapGet("/duplicates", async (string phone, AppDb db, ClaimsPrincipal u) => {
            var n=Phone(phone);
            var visible=await VisibleContacts(db,u).Where(c=>c.Phone==n).OrderBy(c=>c.Id)
                .Select(c=>new{c.Id,c.Name,c.Area,Phone=MaskPhone(c.Phone,IsAdmin(u))}).ToListAsync();
            return Results.Ok(new{count=visible.Count,visible});
        });
        contacts.MapGet("/{id:int}",async(int id,AppDb db)=>{
            var contact=await db.Contacts.Where(x=>x.Id==id)
                .Select(x=>new{x.Id,x.Name,x.Phone,x.Email,x.Area,x.ConsentAt,x.ConsentChannel,x.ConsentEvidence,
                    tiktok=db.SocialIdentities.Where(s=>s.ContactId==x.Id && s.Provider=="TikTokLIVE")
                        .OrderByDescending(s=>s.IdScope=="global/user-id").ThenByDescending(s=>s.LastSeenAt)
                        .Select(s=>new{s.ExternalUserId,s.Username,s.DisplayName,s.AvatarUrl,s.LastSeenAt}).FirstOrDefault()})
                .SingleOrDefaultAsync();
            return contact==null?Results.NotFound():Results.Ok(contact);
        }).RequireAuthorization(policy=>policy.RequireRole(Roles.Admin));
        contacts.MapPut("/{id:int}", async (int id,ContactEdit input,AppDb db,ClaimsPrincipal u, IConfiguration cfg) => {
            if(!IsAdmin(u))return Results.Forbid();
            await using var tx=await db.Database.BeginTransactionAsync();
            var c=await db.Contacts.FindAsync(id);
            if(c==null)return Results.NotFound();
            var phone=string.IsNullOrWhiteSpace(input.Phone) && c.Phone=="" ? "" : Phone(input.Phone);
            Need(phone==c.Phone || !await db.Contacts.AnyAsync(x=>x.Id!=id && x.Phone==phone),
                "Số điện thoại đã có trong hồ sơ khác. Kiểm tra hồ sơ hiện có trước khi sửa.");
            await CheckIdentity(db,c,input.Cccd,cfg,u);
            c.Name=Required(input.Name);c.Phone=phone;c.Email=Email(input.Email);c.Area=Text(input.Area);
            SetContactConsent(c,input.Consent,input.ConsentChannel,input.ConsentAt,input.ConsentEvidence);
            Audit(db,Actor(u),"Update","Contact",id);await db.SaveChangesAsync();await tx.CommitAsync();
            return Results.Ok();
        });
        MapRecordArchive(a); MapWorkManagement(a); MapEnrollment(staff); MapOperations(a,staff); MapFinance(a); MapAdmin(a); MapReports(a,staff); MapOfficeExports(a);
        MapTraining(a,staff); MapTrainingFinance(a);
        MapOfficeReporting(a,staff); MapOfficeAutomation(a); MapCustomerNotices(staff);
    }
    private record ChangePassword(string? Current,string? New);
    private static IQueryable<Contact> VisibleContacts(AppDb db,ClaimsPrincipal u) => IsAdmin(u)?db.Contacts:db.Contacts.Where(c=>db.Leads.Any(l=>l.ContactId==c.Id&&l.OwnerId==Actor(u))||db.Enrollments.Any(e=>e.ContactId==c.Id&&e.OwnerId==Actor(u)));
    private static async Task<Lead> CreateLead(AppDb db,LeadInput i,ClaimsPrincipal u,IConfiguration cfg)
    {
        var service=Choice(i.Service,ServiceCodes);var source=Required(i.Source,80);var owner=await Owner(db,u,i.OwnerId,true); Contact c;
        if(i.ContactId.HasValue){c=await VisibleContacts(db,u).SingleOrDefaultAsync(c=>c.Id==i.ContactId)??throw new RuleException("Không có quyền sử dụng hồ sơ cá nhân này.");}
        else
        {
            var name=Required(i.Name);
            var phone=Phone(i.Phone);
            if(await db.Contacts.AnyAsync(x=>x.Phone==phone))
                Need(i.ConfirmSeparateContact && IsAdmin(u) &&
                    !await db.Contacts.AnyAsync(x=>x.Phone==phone && x.Name.ToLower()==name.ToLower()),
                    "Số điện thoại đã tồn tại. Chọn hồ sơ hiện có hoặc nhờ quản trị xác nhận hai người dùng chung số.");
            c=new Contact{Name=name,Phone=phone,Email=Email(i.Email),Area=Text(i.Area)};
            SetContactConsent(c,i.Consent,i.ConsentChannel,i.ConsentAt,i.ConsentEvidence);
            db.Contacts.Add(c);
        }
        await CheckIdentity(db,c,i.Cccd,cfg,u);
        if (i.ContactId.HasValue && await db.SocialIdentities.AnyAsync(s=>s.ContactId==c.Id && s.Provider=="TikTokLIVE" && s.IdScope=="global/user-id")) {
            var existing=await db.Leads.Where(l=>l.ContactId==c.Id).OrderBy(l=>l.Status=="Converted" || l.Status=="Lost").ThenBy(l=>l.Id).Select(l=>(int?)l.Id).FirstOrDefaultAsync();
            Need(existing==null,"Khách TikTok đã có Lead #"+existing+". Ghi nhu cầu tiếp theo trong hồ sơ hiện có.");
        }
        var l=new Lead{Contact=c,Service=service,Source=source,Campaign=Text(i.Campaign,200),ReferralSource=Text(i.ReferralSource,200),Notes=Text(i.Notes,3000),OwnerId=owner,FollowUpAt=Utc(i.FollowUpAt)};db.Leads.Add(l);return l;
    }
    internal static async Task ValidateCourse(AppDb db,int? partnerId,int? courseId,string service,int? except=null,bool capacityConflict=false)
    {
        if(partnerId.HasValue)Need(await db.Partners.AnyAsync(p=>p.Id==partnerId&&p.Active),"Đối tác không hoạt động hoặc không tồn tại.");
        if (courseId == null) return;
        var course = await db.Courses.SingleOrDefaultAsync(c => c.Id == courseId && c.Active);
        Need(course != null && course.PartnerId == partnerId && course.Service == service, "Lớp không phù hợp với đối tác/hạng bằng.");
        await V3.RequireIntake(db, courseId.Value);
        var available = await db.Enrollments.CountAsync(e => e.CourseId == courseId && e.Id != except && e.Status != "Cancelled") < course!.Capacity;
        if (!available && capacityConflict) throw new ConflictException("Lớp đã đủ số lượng.");
        Need(available, "Lớp đã đủ số lượng.");
    }
    private static void MapEnrollment(RouteGroupBuilder staff)
    {
        var e=staff.MapGroup("/enrollments");
        e.MapGet("",async(AppDb db,ClaimsPrincipal u,V3Features features,string? q,string? status,int? page,int? size,int? partnerId,string? service,string? docs,string? sort)=>{
            var(p,s)=Paging(page,size);
            var query=Enrollments(db,u);
            query=FindStudents(query,db,features,q,true);
            if(!string.IsNullOrWhiteSpace(status))query=query.Where(x=>x.Status==status);
            if(partnerId.HasValue)query=query.Where(x=>x.PartnerId==partnerId);
            if(!string.IsNullOrWhiteSpace(service))
            {
                if (features.StudentFinance && service is "Cấp mất GPLX" or "Cấp đổi GPLX")
                {
                    var lost = db.EnrollmentDeals.Where(x=>x.Procedure=="Lost").Select(x=>x.EnrollmentId);
                    query=service==ReplacementService
                        ? query.Where(x=>x.Service==ReplacementService || x.Service=="Cấp đổi GPLX" && lost.Contains(x.Id))
                        : query.Where(x=>x.Service=="Cấp đổi GPLX" && !lost.Contains(x.Id));
                }
                else query=query.Where(x=>x.Service==service);
            }
            if(docs=="missing")query=query.Where(x=>db.Documents.Any(d=>d.EnrollmentId==x.Id&&d.Required&&!d.Complete));
            if(docs=="ready")query=query.Where(x=>db.Documents.Any(d=>d.EnrollmentId==x.Id&&d.Required)&&
                !db.Documents.Any(d=>d.EnrollmentId==x.Id&&d.Required&&!d.Complete));
            var total=await query.CountAsync();
            var ordered=sort switch
            {
                "oldest"=>query.OrderBy(x=>x.Id),
                "name"=>query.OrderBy(x=>x.Contact.Name).ThenBy(x=>x.Id),
                "progress"=>query.OrderByDescending(x=>x.Steps.Count(s=>s.Status=="Done"||s.Status=="Skipped"))
                    .ThenByDescending(x=>x.Id),
                _=>query.OrderByDescending(x=>x.Id)
            };
            var rows=await ordered.Skip((p-1)*s).Take(s).Select(x=>new{x.Id,x.ContactId,name=x.Contact.Name,
                phone=MaskPhone(x.Contact.Phone,IsAdmin(u)),x.Service,x.Status,x.HandoverStatus,partner=x.Partner==null?"":x.Partner.Name,
                course=x.Course==null?"":x.Course.Name,steps=x.Steps.Count(),done=x.Steps.Count(s=>s.Status=="Done"||s.Status=="Skipped"),
                missingDocuments=db.Documents.Count(d=>d.EnrollmentId==x.Id&&d.Required&&!d.Complete),x.CreatedAt,x.Version}).ToListAsync();
            if (!features.StudentFinance) return Results.Ok(Page(rows,total,p,s));
            var ids=rows.Select(r=>r.Id).ToArray();
            var deals=await ServiceLabels(db,features,ids);
            return Results.Ok(Page(rows.Select(r=>new { r.Id,r.ContactId,r.name,r.phone,r.Service,r.Status,r.HandoverStatus,r.partner,
                r.course,r.steps,r.done,r.missingDocuments,r.CreatedAt,r.Version,serviceLabel=deals.GetValueOrDefault(r.Id)?.Label(r.Service)??r.Service }).ToList(),total,p,s));
        });
        e.MapPut("/{id:int}/journey-repair",RepairEnrollmentJourney).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        e.MapGet("/{id:int}",async(int id,AppDb db,ClaimsPrincipal u,V3Features features)=>{
            var x=await Enrollments(db,u).Include(x=>x.Contact).Include(x=>x.Partner).Include(x=>x.Course).Include(x=>x.Steps).Include(x=>x.JourneyTemplate).SingleOrDefaultAsync(x=>x.Id==id);if(x==null)return Results.NotFound();var docs=await db.Documents.Where(d=>d.EnrollmentId==id).Select(d=>new{d.Id,d.Title,d.Code,d.Required,d.Complete,d.CompletedAt}).ToListAsync();var acts=await Workflows.Visible(db,u).Where(d=>d.EnrollmentId==id).OrderByDescending(d=>d.Id).Select(d=>new{d.Id,d.Title,d.Kind,d.Notes,d.Done,d.DueAt,d.Version,d.State,d.Outcome,d.OwnerId,d.ActualAt,d.CompletedAt,d.NextStep}).ToListAsync();var ownerName=await db.Users.Where(a=>a.Id==x.OwnerId).Select(a=>a.DisplayName).SingleOrDefaultAsync();var deal=features.StudentFinance?await db.EnrollmentDeals.FindAsync(id):null;var canTryArchive=IsAdmin(u) || await CreatedByAdvisor(db,"Enrollment",id,u); var archive=ArchivePolicy(canTryArchive,IsAdmin(u),canTryArchive?await EnrollmentArchiveBlock(db,x):null); return Results.Ok(new{x.Id,serviceLabel=deal?.Label(x.Service)??x.Service,serviceHistory=await ServiceHistory(db,features,Enrollments(db,u).Where(e=>e.ContactId==x.ContactId)),contact=new{x.Contact.Id,x.Contact.Name,phone=MaskPhone(x.Contact.Phone,IsAdmin(u) || u.IsInRole(Roles.Advisor))},x.ContactId,x.LeadId,x.Service,x.PartnerId,x.CourseId,x.RequestedCourseId,x.LeaveUntil,x.LeaveReason,x.OwnerId,ownerName,x.Status,x.HandoverStatus,x.HandoverEvidence,x.HandoverAt,x.CreatedAt,x.Version,canArchive=archive.CanArchive,archiveBlock=archive.Block,partner=x.Partner?.Name,course=x.Course?.Name,template=x.JourneyTemplate.Name,templateService=x.JourneyTemplate.Service,templateVersion=x.JourneyTemplate.Version,progress=Progress(x.Steps),steps=x.Steps.OrderBy(s=>s.Position).Select(s=>new{s.Id,s.Title,s.Position,s.Status,s.DueAt,s.CompletedAt,s.Notes,s.Version}),documents=docs,activities=acts});
        });
        e.MapPost("",async(EnrollmentInput i,AppDb db,ClaimsPrincipal u,V3Features features,IConfiguration cfg)=>{
            await using var tx=await db.Database.BeginTransactionAsync();Lead? lead=null;int cid;string service;string owner;
            Need((i.LeadId.HasValue?1:0)+(i.ContactId.HasValue?1:0)+(i.NewContact!=null?1:0)==1,
                "Chọn duy nhất một nguồn ghi danh: Lead, hồ sơ cũ hoặc người mới.");
            if (i.NewContact != null || i.Deal != null || i.Addons is { Lookup: true } or { Correction: true }) Need(i.OperationId.HasValue && i.OperationId != Guid.Empty, "Thiếu mã thao tác.");
            if (i.OperationId is Guid operation)
            {
                var key = operation.ToString();
                if (await db.AuditLogs.AnyAsync(a => a.Entity=="EnrollmentRequest" && a.RecordId==key))
                    throw new ConflictException("Yêu cầu đã được lưu. Kiểm tra danh sách học viên trước khi thử lại.");
            }
            if(i.NewContact!=null)
            {
                cid=(await AddDirectContact(i.NewContact,db,u,cfg)).Id;
                service="";owner=await Owner(db,u,i.OwnerId);
            }
            else if(i.LeadId.HasValue){lead=await Leads(db,u).SingleOrDefaultAsync(l=>l.Id==i.LeadId);if(lead==null)return Results.NotFound();Need(lead.Status!="Converted"&&lead.Status!="Lost","Lead không thể chuyển đổi.");cid=lead.ContactId;service=lead.Service;owner=IsAdmin(u)&&!string.IsNullOrWhiteSpace(i.OwnerId)?await Owner(db,u,i.OwnerId):lead.OwnerId;}
            else{Need(i.ContactId.HasValue&&await VisibleContacts(db,u).AnyAsync(c=>c.Id==i.ContactId),"Chọn hồ sơ cá nhân có quyền truy cập.");cid=i.ContactId!.Value;service="";owner=await Owner(db,u,i.OwnerId);}
            Need(await Workflows.Eligible(db,"Document").ContainsAsync(owner),"CTV hiện tại đã ngừng hoạt động. Bàn giao trước khi ghi danh.");
            var t=await db.Templates.Include(t=>t.Steps).SingleOrDefaultAsync(t=>t.Id==i.TemplateId&&t.Active);Need(t!=null,"Mẫu lộ trình không tồn tại hoặc đã ngừng.");if(lead!=null)Need(t!.Service==service,"Mẫu lộ trình không đúng hạng bằng.");t=await V3.EffectiveTemplate(db,t!,features);service=t.Service;await ValidateCourse(db,i.PartnerId,i.CourseId,service);if(!IsFinance(u))Need(i.TuitionAgreed==0&&i.ReferralAgreed==0,"Chỉ Admin/Finance được nhập phí.");
            Need(i.ReferralAgreed==0||i.PartnerId.HasValue,"Cần đối tác để theo dõi phí giới thiệu.");
            Need(i.TuitionDueOn==null || IsFinance(u), "Cần quyền tài chính để đặt hạn thanh toán.");
            CheckDays(null,i.TuitionDueOn);
            Need(!i.UseGeneralPrice || i.Deal == null && i.PriceVersionId == null && i.TuitionAgreed == 0,
                "Không kết hợp giá chung và giá khác trên cùng hồ sơ.");
            var lookupAddon = i.Addons?.Lookup == true || i.Deal?.Lookup == true;
            var correctionAddon = i.Addons?.Correction == true || i.Deal?.Correction == true;
            Need(!(lookupAddon || correctionAddon) || AllowsServiceAddons(service),
                "Chỉ hồ sơ cấp đổi, cấp mất, nâng hạng hoặc gia hạn mới có dịch vụ kèm theo.");
            var tariffKey = TariffKey(service, i.Deal?.Procedure);
            var tariff = await db.ServicePrices.AsNoTracking().SingleOrDefaultAsync(p => p.Service == tariffKey);
            if (i.UseGeneralPrice) CheckGeneralPrice(tariff, i.ExpectedGeneralQuote);
            EnrollmentDeal? deal = null;
            if (i.Deal != null)
            {
                Need(features.StudentFinance, "Chưa cài dữ liệu chi tiết chi phí.");
                Need(i.PriceVersionId==null && i.TuitionAgreed==0, "Không kết hợp giá tổng hoặc bảng giá V3 với chi tiết giá chốt.");
                deal = ValidateDeal(service,i.Deal,IsFinance(u),i.PartnerId!=null,tariff);
                if (deal.Medical=="Pending") Need(i.ReferralAgreed==0 && i.TuitionDueOn==null,"Chưa xác nhận giá.");
            }
            var x=new Enrollment{ContactId=cid,LeadId=lead?.Id,Service=service,JourneyTemplateId=t.Id,PartnerId=i.PartnerId,
                RequestedCourseId=i.CourseId,OwnerId=owner,TuitionDueOn=i.TuitionDueOn,TuitionAgreed=deal?.Total ?? Money(i.UseGeneralPrice ? tariff!.DefaultQuote : i.TuitionAgreed),ReferralAgreed=Money(i.ReferralAgreed),
                BaseCostAgreed=tariff?.BaseCost ?? DefaultServiceBaseCost(service),
                Steps=t.Steps.OrderBy(s=>s.Position).Select(s=>new StudentStep{Title=s.Title,Position=s.Position,
                    DueAt=s.DueDays.HasValue?Now.AddDays(s.DueDays.Value):null}).ToList()};
            await V3.SetStepDueDates(db,x,features);db.Enrollments.Add(x);
            if(lead!=null){lead.Status="Converted";lead.Version=Guid.NewGuid();Audit(db,Actor(u),"Convert","Lead",lead.Id);}
            await db.SaveChangesAsync();
            if (deal != null)
            {
                deal.EnrollmentId = x.Id;
                db.EnrollmentDeals.Add(deal);
                x.BaseCostAgreed=deal.ServiceCost;
            }
            if (lookupAddon) db.EnrollmentServiceAddons.Add(new() { EnrollmentId = x.Id, Service = LicenseLookupService });
            if (correctionAddon) db.EnrollmentServiceAddons.Add(new() { EnrollmentId = x.Id, Service = LicenseCorrectionService });
            if (i.OperationId.HasValue) Audit(db,Actor(u),"Create","EnrollmentRequest",i.OperationId.Value);
            if (i.UseGeneralPrice || i.Deal?.UseGeneralPrice == true)
                AuditChange(db,u,"EnrollmentDefaultPrice",x.Id,new { },new { Tariff = tariffKey, DefaultQuote = tariff!.DefaultQuote });
            if (deal?.Medical != "Pending") await V3.SnapshotTerms(db,x,i,features,u);
            else Need(i.PricingReasonRef == null,"Chưa xác nhận giá.");
            // Intake's default zero is not evidence of an approved free service.
            if (ServicePaymentPolicy.RequiresFullPayment(x.Service) && x.TuitionAgreed == 0 && deal == null
                && !i.UseGeneralPrice && i.PriceVersionId == null && i.PricingReasonRef == null)
                ServicePaymentPolicy.RecordUnpricedEnrollment(db, x, Actor(u));
            if (!await V3.SnapshotDocuments(db,x,features)) await AddStandardDocuments(db,x);
            await db.SaveChangesAsync();
            await SyncDocuments(db,x,Actor(u));
            Audit(db,Actor(u),"Create","Enrollment",x.Id);
            await Workflows.RecordEnrollment(db,x,lead,Actor(u));
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{x.Id});
        });
        e.MapPut("/{id:int}",async(int id,EnrollmentEdit i,AppDb db,ClaimsPrincipal u,V3Features features)=>{
            await using var tx=await db.Database.BeginTransactionAsync();var x=await Enrollments(db,u).Include(x=>x.Contact).Include(x=>x.Steps).SingleOrDefaultAsync(x=>x.Id==id);if(x==null)return Results.NotFound();Version(x.Version,i.Version);var status=Choice(i.Status,EnrollmentStates);Need(x.ReferralAgreed==0||i.PartnerId.HasValue,"Cần giữ đối tác khi có thỏa thuận phí giới thiệu.");var hand=Choice(i.HandoverStatus,HandoverStates);Need(x.Status!="Cancelled"&&x.Status!="Completed"||IsAdmin(u),"Hồ sơ đã đóng.");if(status=="Completed")Need(x.Steps.All(s=>s.Status is "Done" or "Skipped"),"Cần xử lý toàn bộ công đoạn trước khi hoàn thành.");if(x.PartnerId!=i.PartnerId){Need(!await db.Payments.AnyAsync(p=>p.EnrollmentId==id),"Không đổi đối tác khi đã phát sinh giao dịch; cần xử lý đối soát trước.");Need(x.HandoverStatus=="NotSent"||IsAdmin(u),"Chỉ admin được đổi đối tác đã bàn giao.");Need(hand=="NotSent","Đổi đối tác phải đặt lại trạng thái chưa bàn giao.");}
            if (x.Status!=status && status is ("Active" or "Completed"))
                await ServicePaymentPolicy.RequireFullPaymentForProcessing(db,x,features:features);
            if(x.PartnerId!=i.PartnerId||x.CourseId!=i.CourseId||(x.Status=="Cancelled"&&status!="Cancelled"))await ValidateCourse(db,i.PartnerId,i.CourseId,x.Service,id);
            if(i.CourseId.HasValue && (x.CourseId!=i.CourseId || x.Status=="Cancelled" && status!="Cancelled"))
            {
                await RequireDocuments(db,id);
                Need(!x.LeaveUntil.HasValue || x.LeaveUntil < LocalDay,"Hồ sơ đang bảo lưu.");
            }
            if(status=="Completed" && x.Status!="Completed" && await db.ExamAttempts.AnyAsync(a=>a.EnrollmentId==id))
                Need(await db.Licenses.AnyAsync(l=>l.EnrollmentId==id && l.DeliveredAt!=null)
                    || await V3.SchemaAvailable(db) && await db.V3LicenseEvents.AnyAsync(l=>l.EnrollmentId==id && l.State=="Received"),
                    "Cần bàn giao bằng trước khi hoàn thành.");
            if(hand!="NotSent"&&(hand!=x.HandoverStatus||x.PartnerId!=i.PartnerId)){Need(i.PartnerId.HasValue&&x.Contact.ConsentAt.HasValue && !string.IsNullOrWhiteSpace(x.Contact.ConsentEvidence),"Cần đối tác và xác nhận căn cứ chia sẻ dữ liệu.");Need(hand=="Sent"||x.HandoverStatus=="Sent"||x.HandoverStatus=="Accepted"||IsAdmin(u),"Bàn giao trước khi xác nhận.");x.HandoverEvidence=Required(i.HandoverEvidence,500);x.HandoverAt=Now;}
            Need(!IsAdmin(u) || string.IsNullOrWhiteSpace(i.OwnerId) || i.OwnerId==x.OwnerId,
                "Dùng bàn giao CTV để đổi người phụ trách.");
            if (status=="Cancelled") hand="NotSent";
            V3.RecordHandover(db,features,x,i.PartnerId,hand,u);
            if (features.Enabled("Operations") && hand == "Accepted" && hand != x.HandoverStatus && x.HandoverAt is DateTime acceptedAt)
                await V3.ApplyWorkflowAnchor(db, x, "Handover", acceptedAt);
            AuditChange(db,u,"Enrollment",id,new{x.Status,x.CourseId,x.PartnerId,x.HandoverStatus},
                new{Status=status,i.CourseId,i.PartnerId,HandoverStatus=hand});
            if(hand=="NotSent"){x.HandoverAt=null;x.HandoverEvidence="";}
            if(x.Status!="Cancelled" && status=="Cancelled") await Workflows.CancelEnrollmentWork(db,x,Actor(u));
            if (features.Available && x.Status != "Cancelled" && status == "Cancelled")
            {
                foreach (var wait in await db.V3CourseWaitlist.Where(w => w.EnrollmentId == id && w.State == "Waiting").ToListAsync())
                {
                    wait.State = "Cancelled";
                    wait.Version = Guid.NewGuid();
                }
            }
            if(i.CourseId.HasValue || x.PartnerId!=i.PartnerId || status=="Cancelled") x.RequestedCourseId=null;
            x.PartnerId=i.PartnerId;
            x.CourseId=i.CourseId;
            x.Status=status;
            x.HandoverStatus=hand;
            x.Version=Guid.NewGuid();
            if (status is "Pending" or "Active")
            {
                var ledger = await db.Payments.Where(p=>p.EnrollmentId==id).ToListAsync();
                await Workflows.SyncTuitionWork(db,x,Net(ledger,"Tuition"),Actor(u),checked(x.TuitionAgreed + await V3.ReceivableAdjustment(db,x.Id)));
            }
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok();
        });
        e.MapPut("/{id:int}/steps/{stepId:int}",async(int id,int stepId,StepInput i,AppDb db,ClaimsPrincipal u,V3Features features)=>{
            await using var tx=await db.Database.BeginTransactionAsync();var x=await Enrollments(db,u).SingleOrDefaultAsync(x=>x.Id==id);if(x==null)return Results.NotFound();Need(x.Status is "Pending" or "Active","Hồ sơ đã đóng.");var s=await db.StudentSteps.SingleOrDefaultAsync(s=>s.Id==stepId&&s.EnrollmentId==id);if(s==null)return Results.NotFound();if(await V3.ManagedWorkflow(db,x.JourneyTemplateId))return Results.Conflict(new{error="Cập nhật bước theo lộ trình V3."});Version(s.Version,i.Version);var next=Choice(i.Status,StepStates);if(next!=s.Status && next is ("InProgress" or "Done") && JourneyFulfillment(s.Title))await ServicePaymentPolicy.RequireFullPaymentForProcessing(db,x,features:features);s.Status=next;s.DueAt=Utc(i.DueAt);s.Notes=Text(i.Notes,1000);s.CompletedAt=s.Status is "Done" or "Skipped"?s.CompletedAt??Now:null;s.Version=Guid.NewGuid();Audit(db,Actor(u),"Update","StudentStep",s.Id);await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        });
        e.MapPost("/{id:int}/documents",async(int id,DocInput i,AppDb db,ClaimsPrincipal u)=>{
            if(!await Enrollments(db,u).AnyAsync(x=>x.Id==id&&x.Status!="Cancelled"&&x.Status!="Completed"))return Results.NotFound();var d=new DocumentCheck{EnrollmentId=id,Title=Required(i.Title),Complete=i.Complete,CompletedAt=i.Complete?Now:null};db.Documents.Add(d);await db.SaveChangesAsync();Audit(db,Actor(u),"Create","DocumentCheck",d.Id);await db.SaveChangesAsync();return Results.Ok(new{d.Id});
        });
        e.MapPut("/{id:int}/documents/{docId:int}",async(int id,int docId,DocInput i,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var row=await Enrollments(db,u).SingleOrDefaultAsync(x=>x.Id==id&&x.Status!="Cancelled"&&x.Status!="Completed");
            if(row==null)return Results.NotFound();
            var d=await db.Documents.SingleOrDefaultAsync(d=>d.Id==docId&&d.EnrollmentId==id);
            if(d==null)return Results.NotFound();
            if (await V3.SchemaAvailable(db) && await db.V3DocumentStates.AnyAsync(s => s.DocumentId == docId))
                return Results.Conflict(new { error = "Cập nhật giấy tờ này bằng quy trình xác minh V3." });
            AuditChange(db,u,"DocumentCheck",d.Id,new{d.Complete},new{i.Complete});
            d.Complete=i.Complete;d.CompletedAt=i.Complete?d.CompletedAt??Now:null;
            await db.SaveChangesAsync();await SyncDocuments(db,row,Actor(u));await db.SaveChangesAsync();await tx.CommitAsync();
            return Results.Ok();
        });
    }
}
