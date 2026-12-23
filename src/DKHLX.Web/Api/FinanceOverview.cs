using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private static DateOnly LocalDay => DateOnly.FromDateTime(Now.AddHours(7));

    private static DateTime StartOfLocalDay(DateOnly day) =>
        day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc).AddHours(-7);

    private static void CheckDays(DateOnly? from, DateOnly? to) =>
        Need((from == null || from.Value.Year >= 2000) && (to == null || to.Value.Year is >= 2000 and < 9999)
            && (from == null || to == null || from <= to), "Khoảng ngày không hợp lệ.");

    private static async Task<IResult> FinanceOverview(AppDb db, V3Features features, string? q, int? partnerId,
        DateOnly? from, DateOnly? to, int? page, int? size,string? sort)
    {
        CheckDays(from,to);
        var (pageNumber,pageSize)=Paging(page,size);
        var query=db.Enrollments.AsNoTracking();
        query=FindStudents(query,db,features,q);
        if (partnerId.HasValue) query=query.Where(e=>e.PartnerId==partnerId);
        if (from.HasValue) query=query.Where(e=>e.CreatedAt>=StartOfLocalDay(from.Value));
        if (to.HasValue) query=query.Where(e=>e.CreatedAt<StartOfLocalDay(to.Value.AddDays(1)));

        var today=LocalDay;
        await using var tx=await db.Database.BeginTransactionAsync();
        var accounts=await query.Select(e=>new
        {
            e.Id,Name=e.Contact.Name,e.Service,e.Status,Partner=e.Partner==null?null:e.Partner.Name,
            e.TuitionAgreed,e.ReferralAgreed,e.TuitionDueOn,e.Version
        }).ToListAsync();
        var scope=query.Select(x=>x.Id);
        var deals = features.StudentFinance
            ? await db.EnrollmentDeals.AsNoTracking().Where(x=>scope.Contains(x.EnrollmentId)).ToDictionaryAsync(x=>x.EnrollmentId)
            : new Dictionary<int,EnrollmentDeal>();
        var adjustments = features.Available
            ? await db.V3ReceivableChanges.Where(x=>scope.Contains(x.EnrollmentId)).GroupBy(x=>x.EnrollmentId)
                .Select(g=>new { Id=g.Key, Amount=g.Sum(x=>x.Amount) }).ToDictionaryAsync(x=>x.Id,x=>x.Amount)
            : new Dictionary<int,long>();
        var credit = (await db.AttributionEvents.AsNoTracking()
            .Where(x=>x.Kind=="Enrolled" && x.EnrollmentId.HasValue && scope.Contains(x.EnrollmentId.Value))
            .OrderBy(x=>x.Id).Select(x=>new { Id=x.EnrollmentId!.Value, x.CreditedTo }).ToListAsync())
            .GroupBy(x=>x.Id).ToDictionary(g=>g.Key,g=>g.First().CreditedTo);
        var owners = await db.Users.Select(x=>new { x.Id, x.DisplayName }).ToDictionaryAsync(x=>x.Id,x=>x.DisplayName);
        var plans=(await db.TuitionInstallments.AsNoTracking().Where(x=>scope.Contains(x.EnrollmentId))
            .OrderBy(x=>x.Number).Select(x=>new{x.EnrollmentId,x.Number,x.DueOn,x.Amount}).ToListAsync())
            .ToLookup(x=>x.EnrollmentId);
        var ledger=await db.Payments.AsNoTracking().Where(x=>scope.Contains(x.EnrollmentId)).GroupBy(x=>x.EnrollmentId)
            .Select(g=>new
            {
                Id=g.Key,
                Tuition=g.Sum(x=>x.Kind=="TuitionReceipt"?x.Amount:x.Kind=="TuitionRefund"?-x.Amount:0),
                Referral=g.Sum(x=>x.Kind=="ReferralReceipt"?x.Amount:x.Kind=="ReferralRefund"?-x.Amount:0),
                Dkhlx=g.Sum(x=>x.Recipient!="DKHLX"?0:x.Kind=="TuitionReceipt"?x.Amount:x.Kind=="TuitionRefund"?-x.Amount:0)
            }).ToDictionaryAsync(x=>x.Id);
        var candidateIds = accounts.Where(x => ServicePaymentPolicy.NeedsQuoteMarker(x.Service, x.TuitionAgreed,
            checked(x.TuitionAgreed + adjustments.GetValueOrDefault(x.Id)), deals.GetValueOrDefault(x.Id)?.Medical))
            .Select(x => x.Id.ToString()).ToArray();
        var unpriced = candidateIds.Length == 0 ? new HashSet<string>() :
            (await ServicePaymentPolicy.UnpricedQuoteMarkers(db).Where(x => candidateIds.Contains(x.RecordId))
                .Select(x => x.RecordId).ToListAsync()).ToHashSet();
        var balances=accounts.Select(x=>
        {
            var payments=ledger.GetValueOrDefault(x.Id);
            var tuition=payments?.Tuition??0;var referral=payments?.Referral??0;var dkhlx=payments?.Dkhlx??0;
            var cancelled=x.Status=="Cancelled";
            var deal=deals.GetValueOrDefault(x.Id);
            var owner=credit.GetValueOrDefault(x.Id) ?? "";
            var adjusted=checked(x.TuitionAgreed + adjustments.GetValueOrDefault(x.Id));
            var margin=EstimatedMargin(deal,adjusted,x.ReferralAgreed,cancelled);
            var slices=plans[x.Id].ToList();
            var review=!cancelled && slices.Count>0 && slices.Sum(line=>line.Amount)!=adjusted;
            long dueTotal=0;
            DateOnly? nextDue=null;
            int? remaining=null;
            if(!review && !cancelled && slices.Count>0)
            {
                remaining=0;
                var allocated=tuition;
                foreach(var installment in slices)
                {
                    allocated-=installment.Amount;
                    if(allocated<0)
                    {
                        nextDue??=installment.DueOn;
                        remaining++;
                    }
                    if(installment.DueOn<today)dueTotal+=installment.Amount;
                }
            }
            else if(!review && !cancelled && tuition<adjusted && x.TuitionDueOn.HasValue)
            {
                nextDue=x.TuitionDueOn;
                remaining=1;
                if(nextDue<today)dueTotal=adjusted;
            }
            var overdue=cancelled?0:Math.Max(0,dueTotal-tuition);
            return new
            {
                x.Id,x.Name,x.Service,x.Status,x.Partner,x.TuitionAgreed,x.ReferralAgreed,x.TuitionDueOn,x.Version,NextDue=nextDue,
                PendingQuote=deal?.Medical=="Pending"||unpriced.Contains(x.Id.ToString()),AdjustedTotal=adjusted, ServiceLabel=deal?.Label(x.Service)??x.Service, Margin=margin, EmployeeId=owner,
                Employee=owners.GetValueOrDefault(owner,"Chưa xác định"), Cost=deal?.Cost, ScheduleNeedsReview=review,
                InstallmentsRemaining=remaining, FinalDue=review || cancelled ? null : slices.LastOrDefault()?.DueOn ?? x.TuitionDueOn,
                TuitionPaid=tuition,ReferralPaid=referral,TuitionDkhlx=dkhlx,TuitionPartner=tuition-dkhlx,
                TuitionRemaining=cancelled?0:Math.Max(0,adjusted-tuition),Overpaid=cancelled?0:Math.Max(0,tuition-adjusted),
                ReferralRemaining=cancelled?0:x.ReferralAgreed-referral,
                OverdueAmount=overdue,OverdueDays=overdue>0&&nextDue.HasValue?today.DayNumber-nextDue.Value.DayNumber:0
            };
        }).ToList();
        var active=balances.Where(x=>x.Status!="Cancelled").ToList();
        var byEmployee=active.GroupBy(x=>new { x.EmployeeId,x.Employee }).Select(group=>new
        {
            group.Key.EmployeeId,group.Key.Employee,Count=group.Count(),
            Priced=group.Count(x=>x.Margin.HasValue),
            Margin=group.Any(x=>x.Margin.HasValue)?group.Sum(x=>x.Margin):null,
            Outstanding=group.Sum(x=>x.TuitionRemaining)
        }).OrderByDescending(x=>x.Margin).ThenBy(x=>x.Employee).ToList();
        var totals=new
        {
            Count=balances.Count,TuitionPaid=balances.Sum(x=>x.TuitionPaid),TuitionRemaining=balances.Sum(x=>x.TuitionRemaining),
            ReferralPaid=balances.Sum(x=>x.ReferralPaid),ReferralRemaining=balances.Sum(x=>x.ReferralRemaining),
            OverdueCount=balances.Count(x=>x.OverdueAmount>0),OverdueAmount=balances.Sum(x=>x.OverdueAmount),
            Overpaid=active.Sum(x=>x.Overpaid), ScheduleReviewCount=active.Count(x=>x.ScheduleNeedsReview),
            Priced=active.Count(x=>x.Margin.HasValue),Unpriced=active.Count(x=>!x.Margin.HasValue),
            Margin=active.Any(x=>x.Margin.HasValue)?active.Sum(x=>x.Margin):null
        };
        var ordered=sort switch
        {
            "name"=>balances.OrderBy(x=>x.Name).ThenBy(x=>x.Id),
            "debt"=>balances.OrderByDescending(x=>x.TuitionRemaining).ThenByDescending(x=>x.Id),
            "overdue"=>balances.OrderByDescending(x=>x.OverdueAmount).ThenBy(x=>x.NextDue).ThenBy(x=>x.Id),
            "oldest"=>balances.OrderBy(x=>x.Id),
            _=>balances.OrderByDescending(x=>x.Id)
        };
        var rows=ordered.Skip((pageNumber-1)*pageSize).Take(pageSize).ToList();
        await tx.CommitAsync();
        return Results.Ok(new {rows,total=totals.Count,page=pageNumber,size=pageSize,totals,byEmployee});
    }

    private static IQueryable<Payment> FinanceLedger(AppDb db, DateOnly? from, DateOnly? to, int? partnerId)
    {
        CheckDays(from,to);
        var query=db.Payments.AsNoTracking();
        if (from.HasValue) query=query.Where(p=>p.PaidAt>=StartOfLocalDay(from.Value));
        if (to.HasValue) query=query.Where(p=>p.PaidAt<StartOfLocalDay(to.Value.AddDays(1)));
        if (partnerId.HasValue) query=query.Where(p=>p.Enrollment.PartnerId==partnerId);
        return query;
    }

    private static async Task<IResult> DailyReconciliation(AppDb db, DateOnly? day, int? partnerId)
    {
        var date=day??LocalDay;
        var rows=await FinanceLedger(db,date,date,partnerId)
            .GroupBy(x=>new{x.Recipient,x.Method,x.Kind})
            .Select(g=>new{g.Key.Recipient,g.Key.Method,g.Key.Kind,Amount=g.Sum(x=>x.Amount),Count=g.Count()})
            .ToListAsync();
        return Results.Ok(new {Day=date,Rows=rows});
    }
}
