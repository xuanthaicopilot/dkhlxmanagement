using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private record PricingInput(string? Service, long? BaseCost, long? DefaultQuote, bool VerifyExisting = false, long? ExpectedBaseCost = null, long? ExpectedDefaultQuote = null);
    private record AdvisorQuoteInput(string? Service, string? AdvisorId, long Quote);
    private static string PriceService(string? code) => code == "Cấp mất GPLX" ? code : Choice(code, ServiceCodes);

    private record InstallmentInput(DateOnly DueOn, long Amount);
    private record InstallmentPlan(List<InstallmentInput>? Lines, Guid Version);

    private static void MapTrainingFinance(RouteGroupBuilder a)
    {
        var finance = a.MapGroup("").RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Finance));
        a.MapGet("/pricing/quotes", async (AppDb db, ClaimsPrincipal u) =>
        {
            var owner = Actor(u);
            return await db.ServicePrices.Select(x => new { x.Service, x.DefaultQuote,
                advisorQuote = db.AdvisorPrices.Where(y => y.Service == x.Service && y.AdvisorId == owner).Select(y => (long?)y.Quote).FirstOrDefault() })
                .ToListAsync();
        }).RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Advisor, Roles.Coordinator, Roles.Finance));
        finance.MapGet("/pricing", async (AppDb db) => new
        {
            services = await db.ServicePrices.OrderBy(x => x.Service).ToListAsync(),
            advisors = await (from user in db.Users join ur in db.UserRoles on user.Id equals ur.UserId
                join role in db.Roles on ur.RoleId equals role.Id
                where role.Name == Roles.Advisor && !user.Disabled select new { user.Id, user.DisplayName }).ToListAsync(),
            quotes = await (from q in db.AdvisorPrices join user in db.Users on q.AdvisorId equals user.Id
                select new { q.Service, q.AdvisorId, q.Quote, user.DisplayName, user.Disabled }).ToListAsync()
        });
        finance.MapPut("/pricing/service", async (PricingInput i, AppDb db, ClaimsPrincipal u) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync();
            var key = PriceService(i.Service);
            var row = await db.ServicePrices.FindAsync(key);
            Need(i.BaseCost.HasValue && i.DefaultQuote.HasValue, "Nhập đủ giá gốc và giá bán mặc định.");
            if (i.VerifyExisting && (row?.BaseCost != i.ExpectedBaseCost || row?.DefaultQuote != i.ExpectedDefaultQuote))
                throw new ConflictException("Bảng giá đã được cập nhật. Mở lại để xem số mới.");
            if (row == null) db.ServicePrices.Add(row = new ServicePrice { Service = key });
            AuditChange(db,u,"ServicePrice",key,new{row.BaseCost,row.DefaultQuote},new{i.BaseCost,i.DefaultQuote});
            row.BaseCost=Money(i.BaseCost!.Value);row.DefaultQuote=Money(i.DefaultQuote!.Value);
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        });
        finance.MapPut("/pricing/advisor", async (AdvisorQuoteInput i, AppDb db, ClaimsPrincipal u) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync();
            var service = PriceService(i.Service);
            var advisor = Required(i.AdvisorId);
            Need(await db.ServicePrices.AnyAsync(x=>x.Service==service),"Thiết lập bảng giá dịch vụ trước.");
            Need(await (from user in db.Users join ur in db.UserRoles on user.Id equals ur.UserId
                join role in db.Roles on ur.RoleId equals role.Id
                where user.Id==advisor && role.Name==Roles.Advisor && !user.Disabled select user.Id).AnyAsync(),"CTV không hợp lệ.");
            var row=await db.AdvisorPrices.FindAsync(service,advisor);
            if(row==null)db.AdvisorPrices.Add(row=new AdvisorPrice{Service=service,AdvisorId=advisor});
            AuditChange(db,u,"AdvisorPrice",service,new{row.Quote},new{i.Quote});
            row.Quote=Money(i.Quote);
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        });
        finance.MapGet("/finance/{id:int}/details", async (int id, AppDb db) =>
        {
            var row=await db.Enrollments.FindAsync(id);
            if(row==null)return Results.NotFound();
            var payments=await db.Payments.Where(x=>x.EnrollmentId==id).ToListAsync();
            return Results.Ok(new { row.BaseCostAgreed, installments=await Installments(db,id,Net(payments,"Tuition")),
                examFees=await db.ExamAttempts.Where(x=>x.EnrollmentId==id&&x.FeeAgreed>0).Select(x=>new
                {
                    x.Id,x.AttemptNo,x.Round.Title,x.FeeAgreed,
                    paid=db.Payments.Where(p=>p.ExamAttemptId==x.Id).Sum(p=>p.Kind=="ExamReceipt"?p.Amount:-p.Amount)
                }).ToListAsync() });
        });
        finance.MapPut("/finance/{id:int}/installments", SetInstallments);
    }

    internal record InstallmentRow(int Number, DateOnly DueOn, long Amount, long Paid, long Remaining);
    internal static async Task<List<InstallmentRow>> Installments(AppDb db, int id, long tuitionNet)
    {
        var rows=await db.TuitionInstallments.Where(x=>x.EnrollmentId==id).OrderBy(x=>x.Number).ToListAsync();
        long balance=Math.Max(0,tuitionNet);
        return rows.Select(x=>
        {
            var paid=Math.Min(x.Amount,balance);balance-=paid;
            return new InstallmentRow(x.Number,x.DueOn,x.Amount,paid,x.Amount-paid);
        }).ToList();
    }

    private static async Task<IResult> SetInstallments(int id, InstallmentPlan input, AppDb db, ClaimsPrincipal u)
    {
        await using var tx=await db.Database.BeginTransactionAsync();
        var row=await db.Enrollments.FindAsync(id);
        if(row==null)return Results.NotFound();
        Version(row.Version,input.Version);
        Need(row.Status!="Cancelled","Hồ sơ đã hủy.");
        Need(input.Lines is {Count:<=24},"Tối đa 24 đợt thanh toán.");
        // Existing schedules are retained verbatim for disallowed services, including an attempted clear.
        Need(ServicePaymentPolicy.AllowsInstallments(row.Service), ServicePaymentPolicy.InstallmentMessage);
        var lines=input.Lines!;
        Need(lines.All(x=>x!=null&&x.Amount>0&&x.DueOn.Year is >=2000 and <9999&&Money(x.Amount)==x.Amount),"Kiểm tra số tiền và ngày hạn mỗi đợt.");
        Need(lines.Select(x=>x.DueOn).SequenceEqual(lines.Select(x=>x.DueOn).Distinct().Order()),"Các đợt phải có ngày hạn tăng dần.");
        var total = checked(row.TuitionAgreed + await V3.ReceivableAdjustment(db, id));
        Need(lines.Count==0||lines.Sum(x=>x.Amount)==total,"Tổng các đợt phải bằng học phí thỏa thuận sau điều chỉnh.");
        var old=await db.TuitionInstallments.Where(x=>x.EnrollmentId==id).OrderBy(x=>x.Number).ToListAsync();
        AuditChange(db,u,"TuitionInstallments",id,old.Select(x=>new{x.DueOn,x.Amount}),lines);
        db.TuitionInstallments.RemoveRange(old);
        await db.SaveChangesAsync();
        db.TuitionInstallments.AddRange(lines.Select((line,n)=>new TuitionInstallment
            {EnrollmentId=id,Number=n+1,DueOn=line.DueOn,Amount=line.Amount}));
        row.Version=Guid.NewGuid();
        await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
    }
}
