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
    private static void MapOperations(RouteGroupBuilder a,RouteGroupBuilder staff)
    {
        staff.MapGet("/partners",async(AppDb db,ClaimsPrincipal u)=>
        {
            var permitted=Enrollments(db,u);
            return Results.Ok(await db.Partners.OrderBy(x=>x.Name).Select(x=>new
            {
                x.Id,x.Name,x.Phone,x.Address,x.Active,notes=IsAdmin(u)?x.Notes:"",
                courses=db.Courses.Count(c=>c.PartnerId==x.Id&&c.Active),
                enrolled=permitted.Count(e=>e.PartnerId==x.Id&&e.Status!="Cancelled"),
                pendingHandover=permitted.Count(e=>e.PartnerId==x.Id&&e.Status!="Cancelled"&&e.HandoverStatus=="NotSent")
            }).ToListAsync());
        });
        var admin=a.MapGroup("").RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        admin.MapPost("/partners",async(PartnerInput i,AppDb db,ClaimsPrincipal u)=>{var p=new Partner{Name=Required(i.Name),Phone=Text(i.Phone,40),Address=Text(i.Address,500),Notes=Text(i.Notes,1000),Active=i.Active};db.Partners.Add(p);await db.SaveChangesAsync();Audit(db,Actor(u),"Create","Partner",p.Id);await db.SaveChangesAsync();return Results.Ok(new{p.Id});});
        admin.MapPut("/partners/{id:int}",async(int id,PartnerInput i,AppDb db,ClaimsPrincipal u)=>{var p=await db.Partners.FindAsync(id);if(p==null)return Results.NotFound();p.Name=Required(i.Name);p.Phone=Text(i.Phone,40);p.Address=Text(i.Address,500);p.Notes=Text(i.Notes,1000);p.Active=i.Active;Audit(db,Actor(u),"Update","Partner",id);await db.SaveChangesAsync();return Results.Ok();});
        staff.MapGet("/courses",async(AppDb db)=>Results.Ok(await db.Courses.OrderByDescending(x=>x.StartAt).Select(x=>new{x.Id,x.Name,x.Service,x.PartnerId,partner=x.Partner.Name,x.StartAt,x.EndAt,x.Capacity,x.Active,enrolled=db.Enrollments.Count(e=>e.CourseId==x.Id&&e.Status!="Cancelled")}).ToListAsync()));
        var coordination=a.MapGroup("").RequireAuthorization(p=>p.RequireRole(Roles.Admin,Roles.Coordinator));
        coordination.MapPost("/courses",async(CourseInput i,AppDb db,ClaimsPrincipal u)=>{var c=new Course();await SetCourse(db,c,i);db.Courses.Add(c);await db.SaveChangesAsync();Audit(db,Actor(u),"Create","Course",c.Id);await db.SaveChangesAsync();return Results.Ok(new{c.Id});});
        coordination.MapPut("/courses/{id:int}",async(int id,CourseInput i,AppDb db,ClaimsPrincipal u)=>{await using var tx=await db.Database.BeginTransactionAsync();var c=await db.Courses.FindAsync(id);if(c==null)return Results.NotFound();var count=await db.Enrollments.CountAsync(e=>e.CourseId==id&&e.Status!="Cancelled");Need(i.Capacity>=count,"Sức chứa không được thấp hơn số đã ghi danh.");if(await db.Enrollments.AnyAsync(e=>e.CourseId==id))Need(c.PartnerId==i.PartnerId&&c.Service==i.Service,"Lớp đã có hồ sơ, không được đổi đối tác hoặc hạng bằng.");await SetCourse(db,c,i);Audit(db,Actor(u),"Update","Course",id);await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();});
        staff.MapGet("/sessions",async(AppDb db,ClaimsPrincipal u,int? courseId)=>{var q=db.Sessions.AsQueryable();if(u.IsInRole(Roles.Advisor)){var owner=Actor(u);q=q.Where(s=>db.Enrollments.Any(e=>e.CourseId==s.CourseId&&e.OwnerId==owner&&(e.Status=="Pending"||e.Status=="Active")));}if(courseId.HasValue)q=q.Where(x=>x.CourseId==courseId);return Results.Ok(await q.OrderBy(x=>x.StartAt).Select(x=>new{x.Id,x.CourseId,course=x.Course.Name,x.Title,x.Location,x.StartAt,x.EndAt,x.Format,x.InstructorId,instructor=x.Instructor==null?null:x.Instructor.Name}).ToListAsync());});
        coordination.MapPost("/sessions",async(SessionInput i,AppDb db,ClaimsPrincipal u)=>{await using var tx=await db.Database.BeginTransactionAsync();var x=new CourseSession();await SetSession(db,x,i);db.Sessions.Add(x);await db.SaveChangesAsync();Audit(db,Actor(u),"Create","Session",x.Id);await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{x.Id});});
        coordination.MapPut("/sessions/{id:int}",async(int id,SessionInput i,AppDb db,ClaimsPrincipal u)=>{await using var tx=await db.Database.BeginTransactionAsync();var x=await db.Sessions.FindAsync(id);if(x==null)return Results.NotFound();var before=new{x.CourseId,x.StartAt,x.EndAt,x.Format,x.InstructorId};await SetSession(db,x,i);AuditChange(db,u,"Session",id,before,new{x.CourseId,x.StartAt,x.EndAt,x.Format,x.InstructorId});await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();});
        staff.MapGet("/templates",ListJourneyTemplates);
        admin.MapPut("/templates/{id:int}/default",SetJourneyDefault);
        admin.MapPost("/templates",async(TemplateInput i,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();var service=Choice(i.Service,ServiceCodes);Need(i.Steps is {Count:>0 and <=50},"Cần 1–50 bước.");var t=new JourneyTemplate{Name=Required(i.Name),Service=service,Steps=i.Steps!.Select((s,n)=>{Need(s.DueDays is null or >=0 and <=3650,"Hạn dự kiến không hợp lệ.");return new TemplateStep{Title=Required(s.Title),Position=n+1,DueDays=s.DueDays};}).ToList()};
            if(i.PreviousId.HasValue){var old=await db.Templates.FindAsync(i.PreviousId.Value);Need(old!=null&&old.Active&&old.Service==service,"Chỉ tạo phiên bản từ mẫu đang hoạt động cùng hạng bằng.");if(await V3.ManagedWorkflow(db,old!.Id))return Results.Conflict(new{error="Tạo phiên bản trong cấu hình lộ trình V3."});old.Active=false;t.PreviousId=old.Id;t.Version=old.Version+1;}db.Templates.Add(t);await db.SaveChangesAsync();Audit(db,Actor(u),"CreateVersion","JourneyTemplate",t.Id);await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{t.Id});
        });
    }
    private static async Task SetCourse(AppDb db,Course c,CourseInput i){Need(await db.Partners.AnyAsync(p=>p.Id==i.PartnerId&&p.Active),"Đối tác không hợp lệ.");Need(i.Capacity is >0 and <=10000,"Sức chứa không hợp lệ.");Need(i.StartAt!=default&&(!i.EndAt.HasValue||i.EndAt>=i.StartAt),"Ngày khóa học không hợp lệ.");c.Name=Required(i.Name);c.Service=Choice(i.Service,ServiceCodes);c.PartnerId=i.PartnerId;c.StartAt=Utc(i.StartAt);c.EndAt=Utc(i.EndAt);c.Capacity=i.Capacity;c.Active=i.Active;}
    private static async Task SetSession(AppDb db,CourseSession s,SessionInput i)
    {
        Need(await db.Courses.AnyAsync(x=>x.Id==i.CourseId&&x.Active),"Lớp không hợp lệ.");
        var start=Utc(i.StartAt);var end=Utc(i.EndAt);
        Need(start.Year>=2000&&end>start&&end-start<=TimeSpan.FromHours(24),"Buổi học phải có thời lượng từ 1 phút đến 24 giờ.");
        var location=Text(i.Location,300);
        if(i.InstructorId.HasValue && i.InstructorId!=s.InstructorId)
            Need(await db.Instructors.AnyAsync(x=>x.Id==i.InstructorId&&x.Active),"Giáo viên không hoạt động.");
        if(s.Id!=0 && (s.CourseId!=i.CourseId || s.StartAt!=start || s.EndAt!=end))
            Need(!await db.Attendance.AnyAsync(x=>x.SessionId==s.Id),"Buổi học đã có điểm danh. Giữ nguyên lớp và thời gian.");
        var normalizedLocation=location.ToLowerInvariant();
        Need(!await db.Sessions.AnyAsync(x=>x.Id!=s.Id && x.StartAt<end && start<x.EndAt &&
            (x.CourseId==i.CourseId || i.InstructorId.HasValue && x.InstructorId==i.InstructorId ||
                normalizedLocation!="" && x.Location.ToLower()==normalizedLocation)), "Trùng lịch lớp, giáo viên hoặc địa điểm.");
        s.CourseId=i.CourseId;s.Title=Required(i.Title);s.Location=location;s.StartAt=start;s.EndAt=end;
        s.InstructorId=i.InstructorId;s.Format=Choice(i.Format,["Theory","Practice"]);
    }
    private static void MapFinance(RouteGroupBuilder a)
    {
        var f=a.MapGroup("/finance").RequireAuthorization(p=>p.RequireRole(Roles.Admin,Roles.Finance));
        f.MapGet("",FinanceOverview);
        f.MapGet("/reconciliation",DailyReconciliation);
        f.MapGet("/partners",async(AppDb db)=>await db.Partners.OrderBy(x=>x.Name).Select(x=>new{x.Id,x.Name}).ToListAsync());
        f.MapGet("/{id:int}", FinanceAccount);
        f.MapPut("/{id:int}/deal", UpdateDeal);
        f.MapPut("/{id:int}/fees",async(int id,FeeInput i,AppDb db,ClaimsPrincipal u,V3Features features)=>{await using var tx=await db.Database.BeginTransactionAsync();var x=await db.Enrollments.FindAsync(id);if(x==null)return Results.NotFound();Version(x.Version,i.Version);Need(x.Status!="Cancelled","Hồ sơ đã hủy.");if(features.StudentFinance && await db.EnrollmentDeals.AnyAsync(t=>t.EnrollmentId==id))return Results.Conflict(new{error="Dùng chi tiết giá chốt để sửa hồ sơ này."});if(features.Available && (await db.V3Terms.AnyAsync(t=>t.EnrollmentId==id)||await db.V3ReceivableChanges.AnyAsync(t=>t.EnrollmentId==id)) && (x.TuitionAgreed!=i.TuitionAgreed || x.ReferralAgreed!=i.ReferralAgreed))return Results.Conflict(new{error="Dùng điều chỉnh có lưu lịch sử cho thỏa thuận V3."});if(x.TuitionAgreed!=i.TuitionAgreed)Need(!await db.TuitionInstallments.AnyAsync(line=>line.EnrollmentId==id),"Xóa kế hoạch đợt hiện hành trước khi đổi tổng học phí.");var ps=await db.Payments.Where(p=>p.EnrollmentId==id).ToListAsync();var due = Money(checked(Money(i.TuitionAgreed)+await V3.ReceivableAdjustment(db,id)));Need(due>=Net(ps,"Tuition")&&Money(i.ReferralAgreed)>=Net(ps,"Referral"),"Phí thỏa thuận không được thấp hơn số thu ròng.");Need(i.ReferralAgreed==0||x.PartnerId.HasValue,"Cần đối tác để theo dõi phí giới thiệu.");if(i.UpdateDueDate)x.TuitionDueOn=i.TuitionDueOn;x.TuitionAgreed=i.TuitionAgreed;x.ReferralAgreed=i.ReferralAgreed;x.Version=Guid.NewGuid();Audit(db,Actor(u),"SetFees","Enrollment",id);await Workflows.SyncTuitionWork(db,x,Net(ps,"Tuition"),Actor(u),due);await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();});
        a.MapGet("/finance/{id:int}/tuition-receipt-options", async(int id, AppDb db, ClaimsPrincipal u, V3Features features, CancellationToken ct) =>
        {
            var row = await Enrollments(db,u).AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);
            if (row == null) return Results.NotFound();
            var agreed = await ServicePaymentPolicy.ReadAgreed(db, row);
            var quote = await ServicePaymentPolicy.DealQuoteState(db, id, features, ct);
            var pendingQuote = await ServicePaymentPolicy.QuotePending(db, row, agreed, quote, ct);
            return Results.Ok(new { allowsInstallments = ServicePaymentPolicy.AllowsInstallments(row.Service),
                outstanding = ServicePaymentPolicy.Remaining(agreed, await ServicePaymentPolicy.TuitionPaid(db, id, ct)), pendingQuote });
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin, Roles.Finance, Roles.Advisor));
        a.MapPost("/finance/payments",async(PaymentInput i,AppDb db,ClaimsPrincipal u)=>{
            var advisor = !IsFinance(u);
            if (advisor && (i.Kind!="TuitionReceipt" || i.Recipient!="DKHLX" || i.ExamAttemptId.HasValue))
                return Results.Forbid();
            var kind=Choice(i.Kind,PaymentKinds);var recipient=Choice(i.Recipient,["DKHLX","Partner"]);var amount=Money(i.Amount);Need(amount>0,"Số tiền phải lớn hơn 0.");var op=Required(i.OperationId,80);Need(Guid.TryParse(op,out var opGuid) && opGuid!=Guid.Empty,"Mã giao dịch không hợp lệ.");op=opGuid.ToString();
            var method=Choice(i.Method??"Unclassified",["Cash","Bank","Unclassified"]);
            var paidAt = Utc(i.PaidAt);
            Need(i.PaidAt != default && paidAt <= Now.AddDays(1), "Ngày giao dịch không hợp lệ.");
            var reference = Text(i.Reference, 150);
            var notes = Text(i.Notes, 500);
            await using var tx = await db.Database.BeginTransactionAsync();
            var e = await Enrollments(db,u).SingleOrDefaultAsync(e => e.Id==i.EnrollmentId);
            if(e==null) return Results.NotFound();
            if (advisor) Need(reference.Length > 0, "CTV cần nhập mã chứng từ để đối soát.");
            var existing = await db.Payments.SingleOrDefaultAsync(p => p.OperationId == op);
            if (existing != null)
            {
                if (advisor && existing.CreatedBy != Actor(u)) return Results.Conflict();
                Need(existing.EnrollmentId == i.EnrollmentId && existing.Kind == kind
                    && existing.Recipient == recipient && existing.Amount == amount
                    && existing.Method == method && existing.ExamAttemptId == i.ExamAttemptId && existing.Reference == reference && existing.Notes == notes && existing.PaidAt == paidAt,
                    "Mã giao dịch đã dùng cho nội dung khác.");
                return Results.Ok(new { existing.Id, duplicate = true });
            }
            Need(method!="Unclassified","Chọn phương thức thu hoặc hoàn cho giao dịch mới.");
            if (advisor) Need(!await db.Payments.AnyAsync(p => p.EnrollmentId == e.Id && p.Kind == kind
                && p.Recipient == recipient && p.Reference.ToLower() == reference.ToLower()),
                "Mã chứng từ đã có trên hồ sơ. Kiểm tra trước khi nhập tiếp.");
            if (advisor) Need(e.Status is "Pending" or "Active", "CTV chỉ ghi nhận học phí cho hồ sơ đang mở.");
            var prefix=kind.StartsWith("Tuition",StringComparison.Ordinal)?"Tuition":kind.StartsWith("Referral",StringComparison.Ordinal)?"Referral":"Exam";
            ExamAttempt? exam=null;
            if(prefix=="Exam")
            {
                Need(i.ExamAttemptId.HasValue && recipient=="DKHLX","Chọn lượt thi lại và bên nhận DKHLX.");
                exam=await db.ExamAttempts.SingleOrDefaultAsync(x=>x.Id==i.ExamAttemptId && x.EnrollmentId==e.Id && x.FeeAgreed>0);
                Need(exam!=null,"Phí thi lại không thuộc hồ sơ.");
            }
            else Need(i.ExamAttemptId==null,"Mã lượt thi chỉ dùng cho phí thi lại.");Need(prefix!="Referral"||recipient=="DKHLX","Phí giới thiệu chỉ ghi nhận phía DKHLX.");Need(recipient!="Partner"||e.PartnerId.HasValue,"Chưa có đối tác.");Need(prefix!="Referral"||e.PartnerId.HasValue,"Chưa có đối tác để đối soát.");var ps=await db.Payments.Where(p=>p.EnrollmentId==e.Id && p.ExamAttemptId==i.ExamAttemptId).ToListAsync();if(kind.EndsWith("Refund",StringComparison.Ordinal))Need(amount<=Net(ps,prefix,recipient),"Không thể hoàn vượt số thu ròng của bên nhận.");else{Need(e.Status!="Cancelled","Hồ sơ đã hủy, chỉ ghi nhận hoàn tiền.");var agreed=prefix=="Tuition"?checked(e.TuitionAgreed+await V3.ReceivableAdjustment(db,e.Id)):exam?.FeeAgreed??e.ReferralAgreed;var remaining=ServicePaymentPolicy.Remaining(agreed,Net(ps,prefix));Need(amount<=remaining,"Số thu vượt mức phí thỏa thuận.");
                if(prefix=="Tuition"&&!ServicePaymentPolicy.AllowsInstallments(e.Service))
                    Need(amount==remaining,ServicePaymentPolicy.FullReceiptMessage(remaining));
            }
            var p=new Payment{EnrollmentId=e.Id,Kind=kind,Recipient=recipient,Method=method,ExamAttemptId=i.ExamAttemptId,Amount=amount,Reference=reference,Notes=notes,PaidAt=paidAt,CreatedBy=Actor(u),OperationId=op};db.Payments.Add(p);await db.SaveChangesAsync();Audit(db,Actor(u),"Append","Payment",p.Id);if(prefix=="Tuition")await Workflows.SyncTuitionWork(db,e,Net(ps.Append(p),"Tuition"),Actor(u),checked(e.TuitionAgreed + await V3.ReceivableAdjustment(db,e.Id)));await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{p.Id});
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin, Roles.Finance, Roles.Advisor));
    }
    private static void MapAdmin(RouteGroupBuilder a)
    {
        var admin=a.MapGroup("/admin").RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        admin.MapGet("/backups/status",(ScheduledBackups backups)=>Results.Ok(backups.Status()));
        admin.MapGet("/users", async (UserManager<AppUser> um) =>
        {
            var users = await um.Users.OrderBy(x => x.UserName).ToListAsync();
            var rows = new List<object>();
            foreach (var x in users)
                rows.Add(new { x.Id, x.UserName, x.DisplayName, x.ContactId, x.PartnerId, x.Disabled,
                    role = (await um.GetRolesAsync(x)).FirstOrDefault(), version = x.ConcurrencyStamp });
            return Results.Ok(rows);
        });
        admin.MapPost("/users", CreateAccount);
        admin.MapPut("/users/{id}", UpdateAccount);
        admin.MapPost("/users/{id}/disable", (string id, AppDb db, UserManager<AppUser> um, ClaimsPrincipal u) =>
            SetAccountDisabled(id, true, db, um, u));
        admin.MapPost("/users/{id}/enable", (string id, AppDb db, UserManager<AppUser> um, ClaimsPrincipal u) =>
            SetAccountDisabled(id, false, db, um, u));
        admin.MapPost("/users/{id}/reset-password", ResetAccountPassword);
        admin.MapGet("/audit",ListAudit);
    }
    private static void MapReports(RouteGroupBuilder a,RouteGroupBuilder staff)
    {
        staff.MapGet("/dashboard", async (AppDb db, ClaimsPrincipal u, string? leadPeriod) =>
        {
            var now = Now;
            var day = now.AddHours(7).Date;
            var month = day.AddDays(1 - day.Day).AddHours(-7);
            var week = day.AddDays(-(((int)day.DayOfWeek + 6) % 7)).AddHours(-7);
            var period = Choice(leadPeriod ?? "all", ["all", "month", "week", "today"]);
            var since = period switch
            {
                "month" => month,
                "week" => week,
                "today" => day.AddHours(-7),
                _ => (DateTime?)null
            };
            var l = Leads(db, u);
            var e = Enrollments(db, u);
            var tasks = Workflows.Visible(db, u);
            var cohort = l.Where(x => x.CreatedAt >= month);
            var total = await cohort.CountAsync();
            var converted = await cohort.CountAsync(x => x.Status == "Converted");
            var sources = await cohort.GroupBy(x => x.Source)
                .Select(g => new { name = g.Key, count = g.Count() }).OrderByDescending(x => x.count).ToListAsync();
            var stageCohort = since is { } start ? l.Where(x => x.CreatedAt >= start) : l;
            var stages = await stageCohort.GroupBy(x => x.Status)
                .Select(g => new { name = g.Key, count = g.Count() }).ToListAsync();
            var overdue = await db.StudentSteps.Where(s => e.Any(x => x.Id == s.EnrollmentId &&
                x.Status != "Completed" && x.Status != "Cancelled") &&
                s.DueAt < now && s.Status != "Done" && s.Status != "Skipped").CountAsync();
            return Results.Ok(new
            {
                leads = total, converted, conversion = total == 0 ? 0 : Math.Round(100.0 * converted / total, 1),
                students = await e.CountAsync(x => x.Status == "Active"), newLeads = await l.CountAsync(x => x.Status == "New"),
                tasks = await tasks.CountAsync(x => !x.Done),
                overdueTasks = await tasks.CountAsync(x => !x.Done && x.Kind != "Appointment" &&
                    x.State == Workflows.Open && x.DueAt < now),
                overdueSteps = overdue, sources, stages, leadPeriod = period, leadMonthFrom = month
            });
        });
        var admin=a.MapGroup("/reports").RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        admin.MapPost("/import-leads",async(ImportInput i,AppDb db,ClaimsPrincipal u,IConfiguration cfg)=>{Need(i.Rows is {Count:>0 and <=200},"Tối đa 200 dòng mỗi lần.");await using var tx=await db.Database.BeginTransactionAsync();var result=new List<object>();var seen=new HashSet<string>();var valid=new List<LeadInput>();for(int n=0;n<i.Rows!.Count;n++){var r=i.Rows[n];try{Need(string.IsNullOrWhiteSpace(r.Cccd),"Kiểm tra CCCD thực hiện trong hồ sơ cá nhân.");var phone=Phone(r.Phone);Required(r.Name);Email(r.Email);Text(r.Area);Choice(r.Service,ServiceCodes);Required(r.Source,80);Text(r.Campaign,200);Text(r.Notes,3000);if(r.Consent)SetContactConsent(new Contact(),true,r.ConsentChannel,r.ConsentAt,r.ConsentEvidence);Need(!await db.Contacts.AnyAsync(c=>c.Phone==phone)&&seen.Add(phone),"Số điện thoại trùng; cần xử lý thủ công.");valid.Add(r with{ContactId=null,ConfirmSeparateContact=false,OwnerId=null});result.Add(new{row=n+1,ok=true,message="Hợp lệ"});}catch(RuleException ex){result.Add(new{row=n+1,ok=false,message=ex.Message});}}
            if(i.DryRun)return Results.Ok(new{dryRun=true,valid=valid.Count,invalid=i.Rows.Count-valid.Count,rows=result});Need(valid.Count==i.Rows.Count,"Có dòng lỗi; sửa và xem trước lại. Chưa nhập bất kỳ dòng nào.");foreach(var r in valid){var l=await CreateLead(db,r,u,cfg);await db.SaveChangesAsync();Audit(db,Actor(u),"Import","Lead",l.Id);await Workflows.RecordLead(db,l,Actor(u),"Nhập CSV");}await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{imported=valid.Count,rows=result});});
    }
    internal static IResult Csv(string filename,string[] headers,IEnumerable<string[]> rows){string Escape(string s){if(s.Length>0&&(s[0] is '=' or '+' or '-' or '@' or '\t' or '\r' or '\n'||s.TrimStart().StartsWith('=')||s.TrimStart().StartsWith('+')||s.TrimStart().StartsWith('-')||s.TrimStart().StartsWith('@')))s="'"+s;return "\""+s.Replace("\"","\"\"")+"\"";}var csv=string.Join("\r\n",new[]{headers}.Concat(rows).Select(r=>string.Join(",",r.Select(Escape))));return Results.File(System.Text.Encoding.UTF8.GetPreamble().Concat(System.Text.Encoding.UTF8.GetBytes(csv)).ToArray(),"text/csv; charset=utf-8",filename);}
}
