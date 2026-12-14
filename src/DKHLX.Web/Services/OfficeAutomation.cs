using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Services;

internal sealed class OfficeAutomation(IServiceScopeFactory scopes,IConfiguration configuration,V3Features v3,ILogger<OfficeAutomation> logger) : BackgroundService
{
    internal static readonly string[] Triggers = ["OverdueTuition","MissingDocuments","UpcomingExam"];
    internal static readonly string[] V3Triggers = ["UpcomingCourse", "BlockedStep"];
    private sealed class Candidate
    {
        public int EnrollmentId { get; init; }
        public string Owner { get; init; } = "";
        public string Key { get; init; } = "";
        public DateTime? DueAt { get; init; }
    }

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        if(!configuration.GetValue<bool>("OfficeAutomation:Enabled"))return;
        using var tick=new PeriodicTimer(TimeSpan.FromMinutes(10));
        do
        {
            await using var scope=scopes.CreateAsyncScope();
            var db=scope.ServiceProvider.GetRequiredService<AppDb>();
            foreach(var trigger in v3.Enabled("Operations") ? Triggers.Concat(V3Triggers) : Triggers)
            {
                try { await Run(db,trigger,false,"system",stop); }
                catch(Exception ex) when(!stop.IsCancellationRequested)
                {
                    db.ChangeTracker.Clear();
                    logger.LogWarning("Office automation {Trigger} failed ({ErrorType})",trigger,ex.GetType().Name);
                    try
                    {
                        db.OfficeAutomationRuns.Add(new OfficeAutomationRun
                            {Trigger=trigger,Key="error:"+Guid.NewGuid(),Result="Error: "+ex.GetType().Name});
                        await db.SaveChangesAsync(stop);
                    }
                    catch(Exception saveError) when(!stop.IsCancellationRequested)
                    {
                        db.ChangeTracker.Clear();
                        logger.LogWarning("Office automation history write failed ({ErrorType})",saveError.GetType().Name);
                    }
                }
            }
        }while(await tick.WaitForNextTickAsync(stop));
    }

    internal static async Task<object> Run(AppDb db,string trigger,bool preview,string actor,CancellationToken cancellationToken)
    {
        var now=DateTime.UtcNow;
        var today=DateOnly.FromDateTime(now.AddHours(7));
        var dayKey=today.ToString("yyyyMMdd",System.Globalization.CultureInfo.InvariantCulture);
        await using var tx=await db.Database.BeginTransactionAsync(cancellationToken);
        var active=db.Enrollments.Where(x=>(x.Status=="Pending"||x.Status=="Active") && (x.LeaveUntil==null||x.LeaveUntil<today));
        IQueryable<Candidate> candidates=trigger switch
        {
            "OverdueTuition" => OverdueCandidates(db,active,today,dayKey,await Api.V3.SchemaAvailable(db)),
            "MissingDocuments" => active.Where(e=>db.Documents.Any(x=>x.EnrollmentId==e.Id&&x.Required&&!x.Complete))
                .Select(e=>new Candidate {EnrollmentId=e.Id,Owner=e.OwnerId,Key="documents:"+e.Id+":"+dayKey}),
            "UpcomingExam" => from attempt in db.ExamAttempts
                join e in active on attempt.EnrollmentId equals e.Id
                where attempt.Result=="Registered" && attempt.Round.StartsAt>=now && attempt.Round.StartsAt<=now.AddDays(3)
                select new Candidate {EnrollmentId=e.Id,Owner=e.OwnerId,Key="exam:"+attempt.Id,DueAt=attempt.Round.StartsAt},
            "UpcomingCourse" => active.Where(e=>e.Course!=null && e.Course.Active && e.Course.StartAt>=now && e.Course.StartAt<=now.AddDays(3)
                && !db.V3CoursePolicies.Any(p=>p.CourseId==e.CourseId&&p.State=="Cancelled"))
                .Select(e=>new Candidate { EnrollmentId=e.Id, Owner=e.OwnerId, Key="course:"+e.Id+":"+e.CourseId, DueAt=e.Course!.StartAt }),
            "BlockedStep" => from step in db.StudentSteps join e in active on step.EnrollmentId equals e.Id
                where step.Status=="Blocked" && step.DueAt<=now
                select new Candidate { EnrollmentId=e.Id, Owner=e.OwnerId, Key="blocked:"+step.Id+":"+dayKey, DueAt=step.DueAt },
            _ => throw new RuleException("Chọn điều kiện tự động hóa.")
        };
        var rows=await candidates.Where(c=>!db.OfficeAutomationRuns.Any(x=>x.Key==c.Key))
            .OrderBy(x=>x.EnrollmentId).Take(200).ToListAsync(cancellationToken);
        if(preview)return new{preview,count=rows.Count,enrollmentIds=rows.Select(x=>x.EnrollmentId).Distinct()};
        var created=0;
        foreach(var row in rows)
        {
            var docKey=$"document-checklist:{row.EnrollmentId}";
            var noTask=(trigger is "MissingDocuments" or "OverdueTuition") && await db.Activities.AnyAsync(x=>x.EnrollmentId==row.EnrollmentId&&!x.Done&&
                (trigger=="MissingDocuments"?x.SourceKey==docKey:x.SourceKey!=null&&x.SourceKey.StartsWith("office:tuition:")),cancellationToken);
            if(!noTask)
            {
                var (kind,title)=trigger switch
                {
                    "MissingDocuments"=>("Document","Bổ sung giấy tờ bắt buộc"),
                    "OverdueTuition"=>("Finance","Đối soát học phí quá hạn"),
                    "UpcomingCourse"=>("Training","Nhắc lịch khai giảng"),
                    "BlockedStep"=>("Training","Xử lý bước lộ trình đang vướng"),
                    _=>("Exam","Nhắc lịch thi trong 3 ngày tới")
                };
                var workKey=trigger=="MissingDocuments"?docKey:"office:"+row.Key;
                var owner=kind=="Finance"?await Workflows.Eligible(db,Workflows.FinanceWork).OrderBy(x=>x).FirstOrDefaultAsync(cancellationToken):row.Owner;
                db.Activities.Add(new Activity {EnrollmentId=row.EnrollmentId,Kind=kind=="Finance"?Workflows.FinanceWork:kind,
                    Title=title,OwnerId=owner??"",CreatedBy=actor,SourceKey=workKey,DueAt=row.DueAt??now.AddDays(1)});
                created++;
            }
            db.OfficeAutomationRuns.Add(new OfficeAutomationRun
                {EnrollmentId=row.EnrollmentId,Trigger=trigger,Key=row.Key,Result=noTask?"ExistingTask":"TaskCreated"});
        }
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return new{preview,count=rows.Count,created};
    }

    private static IQueryable<Candidate> OverdueCandidates(AppDb db,IQueryable<Enrollment> active,DateOnly today,string dayKey,bool v3)
    {
        var due=db.TuitionInstallments.GroupBy(x=>x.EnrollmentId).Select(g=>new
            {Id=g.Key,Sum=(long?)g.Sum(x=>x.Amount),Overdue=(long?)g.Sum(x=>x.DueOn<today?x.Amount:0)});
        var paid=db.Payments.GroupBy(x=>x.EnrollmentId).Select(g=>new
            {Id=g.Key,Total=(long?)g.Sum(x=>x.Kind=="TuitionReceipt"?x.Amount:x.Kind=="TuitionRefund"?-x.Amount:0)});
        var agreed = v3 ? active.Select(e=>new { e.Id,e.OwnerId,e.TuitionDueOn,
                Total=e.TuitionAgreed+db.V3ReceivableChanges.Where(c=>c.EnrollmentId==e.Id).Sum(c=>c.Amount) })
            : active.Select(e=>new { e.Id,e.OwnerId,e.TuitionDueOn,Total=e.TuitionAgreed });
        return from e in agreed
            join plan in due on e.Id equals plan.Id into plans
            from plan in plans.DefaultIfEmpty()
            join payment in paid on e.Id equals payment.Id into ledger
            from payment in ledger.DefaultIfEmpty()
            where (plan.Sum==null || plan.Sum==e.Total)
                && (plan.Overdue??(e.TuitionDueOn<today?e.Total:0))>(payment.Total??0)
            select new Candidate{EnrollmentId=e.Id,Owner=e.OwnerId,Key="tuition:"+e.Id+":"+dayKey};
    }
}
