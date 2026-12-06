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
    private static (int page, int size) Paging(int? page, int? size) => (Math.Clamp(page ?? 1, 1, 100000), Math.Clamp(size ?? 30, 1, 100));
    public static void MapManagement(this WebApplication app)
    {
        var a = app.MapGroup("/api").RequireAuthorization();
        a.MapGet("/me", async (ClaimsPrincipal u, UserManager<AppUser> um) => { var x = await um.GetUserAsync(u); return x == null ? Results.Unauthorized() : Results.Ok(new { x.Id, x.DisplayName, x.UserName, role = (await um.GetRolesAsync(x)).FirstOrDefault() }); });
        a.MapPost("/me/change-password", async (ChangePassword input, ClaimsPrincipal u, UserManager<AppUser> um, SignInManager<AppUser> signIn) => { var x = await um.GetUserAsync(u); if (x == null) return Results.Unauthorized(); Seed.Check(await um.ChangePasswordAsync(x, input.Current ?? "", input.New ?? "")); await signIn.RefreshSignInAsync(x); return Results.Ok(); });
        a.MapGet("/meta", () => Results.Ok(new { services = ServiceCodes, leadStates = LeadStates, enrollmentStates = EnrollmentStates, stepStates = StepStates, handoverStates = HandoverStates, paymentKinds = PaymentKinds })).RequireAuthorization(p => p.RequireRole(Staff.Concat([Roles.Finance]).ToArray()));
        var staff = a.MapGroup("").RequireAuthorization(p => p.RequireRole(Staff));
        var leads = a.MapGroup("/leads").RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Advisor));
        leads.MapGet("", async (AppDb db, ClaimsPrincipal u, int? page, int? size, HttpRequest request) => {
            var (p,s) = Paging(page,size); var query = LeadViews.Filter(Leads(db,u),db,request.Query);
            var total = await query.CountAsync(); var ordered = request.Query["sort"] == "score" ? query.OrderByDescending(x=>x.Score).ThenByDescending(x=>x.Id) : query.OrderByDescending(x=>x.Id); var rows = await ordered.Skip((p-1)*s).Take(s).Select(x => new { x.Id, x.ContactId, name=x.Contact.Name, phone=x.Contact.Phone, x.Service, x.Source, x.Status, x.OwnerId, x.FollowUpAt, x.CreatedAt, x.Grade, x.Score, x.Version }).ToListAsync(); return Results.Ok(Page(rows,total,p,s));
        });
        leads.MapGet("/{id:int}", async (int id, AppDb db, ClaimsPrincipal u) => {
            var x = await Leads(db,u).Include(x=>x.Contact).SingleOrDefaultAsync(x=>x.Id==id); if(x==null)return Results.NotFound(); var activities = await Workflows.Visible(db,u).Where(a=>a.LeadId==id).OrderByDescending(a=>a.Id).Select(a=>new {a.Id,a.Title,a.Notes,a.Kind,a.Done,a.DueAt,a.Version,a.State,a.Outcome,a.OwnerId,a.ActualAt,a.CompletedAt,a.NextStep}).ToListAsync(); var ownerName=await db.Users.Where(a=>a.Id==x.OwnerId).Select(a=>a.DisplayName).SingleOrDefaultAsync(); return Results.Ok(new { x.Id,x.ContactId,x.Contact,x.Service,x.Score,x.Grade,x.Source,x.Campaign,x.ReferralSource,x.Status,x.Notes,x.OwnerId,ownerName,x.FollowUpAt,x.Version,activities });
        });
        leads.MapPost("", async (LeadInput input, AppDb db, ClaimsPrincipal u) => {
            await using var tx = await db.Database.BeginTransactionAsync(); var lead = await CreateLead(db,input,u); await db.SaveChangesAsync(); Audit(db,Actor(u),"Create","Lead",lead.Id); await Workflows.RecordLead(db,lead,Actor(u),"Tiếp nhận Lead"); await db.SaveChangesAsync(); await tx.CommitAsync(); return Results.Ok(new {lead.Id,lead.ContactId});
        });
        leads.MapPut("/{id:int}", async (int id, LeadEdit input, AppDb db, ClaimsPrincipal u) => {
            await using var tx = await db.Database.BeginTransactionAsync();
            var x = await Leads(db,u).SingleOrDefaultAsync(x=>x.Id==id);
            if(x==null)return Results.NotFound();
            Version(x.Version,input.Version);
            Need(x.Status!="Converted","Lead đã chuyển đổi, không thể sửa trạng thái.");
            var status=Choice(input.Status,LeadStates);
            Need(status!="Converted","Sử dụng chức năng ghi danh.");
            Need(!IsAdmin(u) || string.IsNullOrWhiteSpace(input.OwnerId) || input.OwnerId==x.OwnerId,
                "Dùng bàn giao CTV để đổi người phụ trách.");
            var previousFollowUp = x.FollowUpAt;
            x.Status=status;
            x.Service=input.Service==x.Service ? x.Service : Choice(input.Service,ServiceCodes);
            x.Source=Required(input.Source,80);
            if(input.ReferralSource!=null) x.ReferralSource=Text(input.ReferralSource,200);
            x.Notes=Text(input.Notes,3000);
            x.FollowUpAt=status=="Lost"?null:Utc(input.FollowUpAt);
            if(previousFollowUp!=x.FollowUpAt) await Workflows.SyncLeadAppointment(db,x,Actor(u));
            x.Version=Guid.NewGuid();
            Audit(db,Actor(u),"Update","Lead",id);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok();
        });
        var contacts = staff.MapGroup("/contacts");
        contacts.MapGet("", async (AppDb db, ClaimsPrincipal u, string? q, int? page, int? size) => {
            var (p,s)=Paging(page,size); var query=VisibleContacts(db,u);if(!string.IsNullOrWhiteSpace(q))query=query.Where(x=>x.Phone.Contains(q)||x.Name.Contains(q)); var total=await query.CountAsync();var rows=await query.OrderByDescending(x=>x.Id).Skip((p-1)*s).Take(s).Select(x=>new{x.Id,x.Name,x.Phone,x.Email,x.Area,x.ConsentAt}).ToListAsync();return Results.Ok(Page(rows,total,p,s));
        });
        contacts.MapGet("/duplicates", async (string phone, AppDb db, ClaimsPrincipal u) => {
            var n=Phone(phone);var count=await db.Contacts.CountAsync(c=>c.Phone==n);var visible=await VisibleContacts(db,u).Where(c=>c.Phone==n).Select(c=>new{c.Id,c.Name,c.Phone}).ToListAsync();return Results.Ok(new{count,visible});
        });
        contacts.MapPut("/{id:int}", async (int id,ContactEdit input,AppDb db,ClaimsPrincipal u) => {
            var c=await VisibleContacts(db,u).SingleOrDefaultAsync(x=>x.Id==id);if(c==null)return Results.NotFound(); if(!IsAdmin(u)) return Results.Forbid(); c.Name=Required(input.Name);c.Phone=string.IsNullOrWhiteSpace(input.Phone) && c.Phone=="" ? "" : Phone(input.Phone);c.Email=Email(input.Email);c.Area=Text(input.Area);if(input.Consent){c.ConsentAt=Now;c.ConsentEvidence=Required(input.ConsentEvidence,500);}else{c.ConsentAt=null;c.ConsentEvidence="";}Audit(db,Actor(u),"Update","Contact",id);await db.SaveChangesAsync();return Results.Ok();
        });
        MapWorkManagement(a); MapEnrollment(a,staff); MapOperations(a,staff); MapFinance(a); MapAdmin(a); MapReports(a,staff);
    }
    private record ChangePassword(string? Current,string? New);
    private static IQueryable<Contact> VisibleContacts(AppDb db,ClaimsPrincipal u) => IsAdmin(u)?db.Contacts:db.Contacts.Where(c=>db.Leads.Any(l=>l.ContactId==c.Id&&l.OwnerId==Actor(u))||db.Enrollments.Any(e=>e.ContactId==c.Id&&e.OwnerId==Actor(u)));
    private static async Task<Lead> CreateLead(AppDb db,LeadInput i,ClaimsPrincipal u)
    {
        var service=Choice(i.Service,ServiceCodes);var source=Required(i.Source,80);var owner=await Owner(db,u,i.OwnerId,true); Contact c;
        if(i.ContactId.HasValue){c=await VisibleContacts(db,u).SingleOrDefaultAsync(c=>c.Id==i.ContactId)??throw new RuleException("Không có quyền sử dụng hồ sơ cá nhân này.");}
        else { var name=Required(i.Name);var phone=Phone(i.Phone);if(await db.Contacts.AnyAsync(x=>x.Phone==phone))Need(i.ConfirmSeparateContact&&IsAdmin(u),"Số điện thoại đã tồn tại. Chọn hồ sơ hiện có hoặc nhờ quản trị viên xác nhận tạo riêng."); c=new Contact{Name=name,Phone=phone,Email=Email(i.Email),Area=Text(i.Area),ConsentAt=i.Consent?Now:null,ConsentEvidence=i.Consent?Required(i.ConsentEvidence,500):""};db.Contacts.Add(c); }
        var l=new Lead{Contact=c,Service=service,Source=source,Campaign=Text(i.Campaign,200),ReferralSource=Text(i.ReferralSource,200),Notes=Text(i.Notes,3000),OwnerId=owner,FollowUpAt=Utc(i.FollowUpAt)};db.Leads.Add(l);return l;
    }
    private static async Task ValidateCourse(AppDb db,int? partnerId,int? courseId,string service,int? except=null)
    {
        if(partnerId.HasValue)Need(await db.Partners.AnyAsync(p=>p.Id==partnerId&&p.Active),"Đối tác không hoạt động hoặc không tồn tại.");
        if(courseId.HasValue){var c=await db.Courses.SingleOrDefaultAsync(c=>c.Id==courseId&&c.Active);Need(c!=null&&c.PartnerId==partnerId&&c.Service==service,"Lớp không phù hợp với đối tác/hạng bằng.");Need(await db.Enrollments.CountAsync(e=>e.CourseId==courseId&&e.Id!=except&&e.Status!="Cancelled")<c!.Capacity,"Lớp đã đủ số lượng.");}
    }
    private static void MapEnrollment(RouteGroupBuilder a,RouteGroupBuilder staff)
    {
        var e=staff.MapGroup("/enrollments");
        e.MapGet("",async(AppDb db,ClaimsPrincipal u,string? q,string? status,int? page,int? size)=>{
            var(p,s)=Paging(page,size);var query=Enrollments(db,u);if(!string.IsNullOrWhiteSpace(q))query=query.Where(x=>x.Contact.Name.Contains(q)||x.Contact.Phone.Contains(q)||x.Service.Contains(q));if(!string.IsNullOrWhiteSpace(status))query=query.Where(x=>x.Status==status);var total=await query.CountAsync();var rows=await query.OrderByDescending(x=>x.Id).Skip((p-1)*s).Take(s).Select(x=>new{x.Id,x.ContactId,name=x.Contact.Name,phone=x.Contact.Phone,x.Service,x.Status,x.HandoverStatus,partner=x.Partner==null?"":x.Partner.Name,course=x.Course==null?"":x.Course.Name,steps=x.Steps.Count(),done=x.Steps.Count(s=>s.Status=="Done"||s.Status=="Skipped"),x.CreatedAt,x.Version}).ToListAsync();return Results.Ok(Page(rows,total,p,s));
        });
        e.MapGet("/{id:int}",async(int id,AppDb db,ClaimsPrincipal u)=>{
            var x=await Enrollments(db,u).Include(x=>x.Contact).Include(x=>x.Partner).Include(x=>x.Course).Include(x=>x.Steps).Include(x=>x.JourneyTemplate).SingleOrDefaultAsync(x=>x.Id==id);if(x==null)return Results.NotFound();var docs=await db.Documents.Where(d=>d.EnrollmentId==id).Select(d=>new{d.Id,d.Title,d.Complete,d.CompletedAt}).ToListAsync();var acts=await Workflows.Visible(db,u).Where(d=>d.EnrollmentId==id).OrderByDescending(d=>d.Id).Select(d=>new{d.Id,d.Title,d.Kind,d.Notes,d.Done,d.DueAt,d.Version,d.State,d.Outcome,d.OwnerId,d.ActualAt,d.CompletedAt,d.NextStep}).ToListAsync();var ownerName=await db.Users.Where(a=>a.Id==x.OwnerId).Select(a=>a.DisplayName).SingleOrDefaultAsync();return Results.Ok(new{x.Id,x.Contact,x.ContactId,x.LeadId,x.Service,x.PartnerId,x.CourseId,x.OwnerId,ownerName,x.Status,x.HandoverStatus,x.HandoverEvidence,x.HandoverAt,x.CreatedAt,x.Version,partner=x.Partner?.Name,course=x.Course?.Name,template=x.JourneyTemplate.Name,templateVersion=x.JourneyTemplate.Version,progress=Progress(x.Steps),steps=x.Steps.OrderBy(s=>s.Position).Select(s=>new{s.Id,s.Title,s.Position,s.Status,s.DueAt,s.CompletedAt,s.Notes,s.Version}),documents=docs,activities=acts});
        });
        e.MapPost("",async(EnrollmentInput i,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();Lead? lead=null;int cid;string service;string owner;
            if(i.LeadId.HasValue){lead=await Leads(db,u).SingleOrDefaultAsync(l=>l.Id==i.LeadId);if(lead==null)return Results.NotFound();Need(lead.Status!="Converted"&&lead.Status!="Lost","Lead không thể chuyển đổi.");cid=lead.ContactId;service=lead.Service;owner=IsAdmin(u)&&!string.IsNullOrWhiteSpace(i.OwnerId)?await Owner(db,u,i.OwnerId):lead.OwnerId;}
            else{Need(i.ContactId.HasValue&&await VisibleContacts(db,u).AnyAsync(c=>c.Id==i.ContactId),"Chọn hồ sơ cá nhân có quyền truy cập.");cid=i.ContactId!.Value;service="";owner=await Owner(db,u,i.OwnerId);}
            Need(await Workflows.Eligible(db,"Document").ContainsAsync(owner),"CTV hiện tại đã ngừng hoạt động. Bàn giao trước khi ghi danh.");
            var t=await db.Templates.Include(t=>t.Steps).SingleOrDefaultAsync(t=>t.Id==i.TemplateId&&t.Active);Need(t!=null,"Mẫu lộ trình không tồn tại hoặc đã ngừng.");if(lead!=null)Need(t!.Service==service,"Mẫu lộ trình không đúng hạng bằng.");service=t!.Service;await ValidateCourse(db,i.PartnerId,i.CourseId,service);if(!IsFinance(u))Need(i.TuitionAgreed==0&&i.ReferralAgreed==0,"Chỉ Admin/Finance được nhập phí.");
            Need(i.ReferralAgreed==0||i.PartnerId.HasValue,"Cần đối tác để theo dõi phí giới thiệu.");var x=new Enrollment{ContactId=cid,LeadId=lead?.Id,Service=service,JourneyTemplateId=t.Id,PartnerId=i.PartnerId,CourseId=i.CourseId,OwnerId=owner,TuitionAgreed=Money(i.TuitionAgreed),ReferralAgreed=Money(i.ReferralAgreed),Steps=t.Steps.OrderBy(s=>s.Position).Select(s=>new StudentStep{Title=s.Title,Position=s.Position,DueAt=s.DueDays.HasValue?Now.AddDays(s.DueDays.Value):null}).ToList()};db.Enrollments.Add(x);if(lead!=null){lead.Status="Converted";lead.Version=Guid.NewGuid();Audit(db,Actor(u),"Convert","Lead",lead.Id);}await db.SaveChangesAsync();Audit(db,Actor(u),"Create","Enrollment",x.Id);await Workflows.RecordEnrollment(db,x,lead,Actor(u));await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{x.Id});
        });
        e.MapPut("/{id:int}",async(int id,EnrollmentEdit i,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();var x=await Enrollments(db,u).Include(x=>x.Contact).Include(x=>x.Steps).SingleOrDefaultAsync(x=>x.Id==id);if(x==null)return Results.NotFound();Version(x.Version,i.Version);var status=Choice(i.Status,EnrollmentStates);Need(x.ReferralAgreed==0||i.PartnerId.HasValue,"Cần giữ đối tác khi có thỏa thuận phí giới thiệu.");var hand=Choice(i.HandoverStatus,HandoverStates);Need(x.Status!="Cancelled"&&x.Status!="Completed"||IsAdmin(u),"Hồ sơ đã đóng.");if(status=="Completed")Need(x.Steps.All(s=>s.Status is "Done" or "Skipped"),"Cần xử lý toàn bộ công đoạn trước khi hoàn thành.");if(x.PartnerId!=i.PartnerId){Need(!await db.Payments.AnyAsync(p=>p.EnrollmentId==id),"Không đổi đối tác khi đã phát sinh giao dịch; cần xử lý đối soát trước.");Need(x.HandoverStatus=="NotSent"||IsAdmin(u),"Chỉ admin được đổi đối tác đã bàn giao.");Need(hand=="NotSent","Đổi đối tác phải đặt lại trạng thái chưa bàn giao.");}
            if(x.PartnerId!=i.PartnerId||x.CourseId!=i.CourseId||(x.Status=="Cancelled"&&status!="Cancelled"))await ValidateCourse(db,i.PartnerId,i.CourseId,x.Service,id);
            if(hand!="NotSent"&&(hand!=x.HandoverStatus||x.PartnerId!=i.PartnerId)){Need(i.PartnerId.HasValue&&x.Contact.ConsentAt.HasValue,"Cần đối tác và xác nhận căn cứ chia sẻ dữ liệu.");Need(hand=="Sent"||x.HandoverStatus=="Sent"||x.HandoverStatus=="Accepted"||IsAdmin(u),"Bàn giao trước khi xác nhận.");x.HandoverEvidence=Required(i.HandoverEvidence,500);x.HandoverAt=Now;}
            Need(!IsAdmin(u) || string.IsNullOrWhiteSpace(i.OwnerId) || i.OwnerId==x.OwnerId,
                "Dùng bàn giao CTV để đổi người phụ trách.");
            if (status=="Cancelled") hand="NotSent";
            if(hand=="NotSent"){x.HandoverAt=null;x.HandoverEvidence="";}
            if(x.Status!="Cancelled" && status=="Cancelled") await Workflows.CancelEnrollmentWork(db,x,Actor(u));
            x.PartnerId=i.PartnerId;
            x.CourseId=i.CourseId;
            x.Status=status;
            x.HandoverStatus=hand;
            x.Version=Guid.NewGuid();
            if (status is "Pending" or "Active")
            {
                var ledger = await db.Payments.Where(p=>p.EnrollmentId==id).ToListAsync();
                await Workflows.SyncTuitionWork(db,x,Net(ledger,"Tuition"),Actor(u));
            }
            Audit(db,Actor(u),"Update","Enrollment",id);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok();
        });
        e.MapPut("/{id:int}/steps/{stepId:int}",async(int id,int stepId,StepInput i,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();var x=await Enrollments(db,u).SingleOrDefaultAsync(x=>x.Id==id);if(x==null)return Results.NotFound();Need(x.Status is "Pending" or "Active","Hồ sơ đã đóng.");var s=await db.StudentSteps.SingleOrDefaultAsync(s=>s.Id==stepId&&s.EnrollmentId==id);if(s==null)return Results.NotFound();Version(s.Version,i.Version);s.Status=Choice(i.Status,StepStates);s.DueAt=Utc(i.DueAt);s.Notes=Text(i.Notes,1000);s.CompletedAt=s.Status is "Done" or "Skipped"?s.CompletedAt??Now:null;s.Version=Guid.NewGuid();Audit(db,Actor(u),"Update","StudentStep",s.Id);await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        });
        e.MapPost("/{id:int}/documents",async(int id,DocInput i,AppDb db,ClaimsPrincipal u)=>{
            if(!await Enrollments(db,u).AnyAsync(x=>x.Id==id&&x.Status!="Cancelled"&&x.Status!="Completed"))return Results.NotFound();var d=new DocumentCheck{EnrollmentId=id,Title=Required(i.Title),Complete=i.Complete,CompletedAt=i.Complete?Now:null};db.Documents.Add(d);await db.SaveChangesAsync();Audit(db,Actor(u),"Create","DocumentCheck",d.Id);await db.SaveChangesAsync();return Results.Ok(new{d.Id});
        });
        e.MapPut("/{id:int}/documents/{docId:int}",async(int id,int docId,DocInput i,AppDb db,ClaimsPrincipal u)=>{
            if(!await Enrollments(db,u).AnyAsync(x=>x.Id==id&&x.Status!="Cancelled"&&x.Status!="Completed"))return Results.NotFound();var d=await db.Documents.SingleOrDefaultAsync(d=>d.Id==docId&&d.EnrollmentId==id);if(d==null)return Results.NotFound();d.Complete=i.Complete;d.CompletedAt=i.Complete?Now:null;Audit(db,Actor(u),"Update","DocumentCheck",d.Id);await db.SaveChangesAsync();return Results.Ok();
        });
    }
}
