using DKHLX.Web.Data;
using DKHLX.Web.Domain;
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

    private static async Task<IResult> FinanceOverview(AppDb db, string? q, int? partnerId,
        DateOnly? from, DateOnly? to, int? page, int? size,string? sort)
    {
        CheckDays(from,to);
        var (pageNumber,pageSize)=Paging(page,size);
        var query=db.Enrollments.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(q)) query=query.Where(e=>e.Contact.Name.Contains(q)||e.Service.Contains(q));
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
        var balances=accounts.Select(x=>
        {
            var payments=ledger.GetValueOrDefault(x.Id);
            var tuition=payments?.Tuition??0;var referral=payments?.Referral??0;var dkhlx=payments?.Dkhlx??0;
            var cancelled=x.Status=="Cancelled";
            var slices=plans[x.Id];
            long dueTotal=0;
            DateOnly? nextDue=null;
            if(slices.Any())
            {
                var allocated=tuition;
                foreach(var installment in slices)
                {
                    allocated-=installment.Amount;
                    if(allocated<0)nextDue??=installment.DueOn;
                    if(installment.DueOn<today)dueTotal+=installment.Amount;
                }
            }
            else
            {
                nextDue=x.TuitionDueOn;
                if(nextDue<today)dueTotal=x.TuitionAgreed;
            }
            var overdue=cancelled?0:Math.Max(0,dueTotal-tuition);
            return new
            {
                x.Id,x.Name,x.Service,x.Status,x.Partner,x.TuitionAgreed,x.ReferralAgreed,x.TuitionDueOn,x.Version,NextDue=nextDue,
                TuitionPaid=tuition,ReferralPaid=referral,TuitionDkhlx=dkhlx,TuitionPartner=tuition-dkhlx,
                TuitionRemaining=cancelled?0:x.TuitionAgreed-tuition,ReferralRemaining=cancelled?0:x.ReferralAgreed-referral,
                OverdueAmount=overdue,OverdueDays=overdue>0&&nextDue.HasValue?today.DayNumber-nextDue.Value.DayNumber:0
            };
        }).ToList();
        var totals=new
        {
            Count=balances.Count,TuitionPaid=balances.Sum(x=>x.TuitionPaid),TuitionRemaining=balances.Sum(x=>x.TuitionRemaining),
            ReferralPaid=balances.Sum(x=>x.ReferralPaid),ReferralRemaining=balances.Sum(x=>x.ReferralRemaining),
            OverdueCount=balances.Count(x=>x.OverdueAmount>0),OverdueAmount=balances.Sum(x=>x.OverdueAmount)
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
        return Results.Ok(new {rows,total=totals.Count,page=pageNumber,size=pageSize,totals});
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
