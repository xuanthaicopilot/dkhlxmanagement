using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;
using static DKHLX.Web.Api.Management;

namespace DKHLX.Web.Api;

internal static partial class V3
{
    private sealed record PriceInput(string ServiceCode, int? PartnerId, int? SiteId, DateOnly StartsOn,
        DateOnly? EndsBefore, long Tuition, long Referral, long? BaseCost, string TermsRef);
    private sealed record ReceivableInput(Guid OperationId, long Amount, string ReasonRef, Guid Version);
    private sealed record SettlementInput(int PartnerId, DateOnly From, DateOnly To);
    private sealed record SettlementEdit(Guid Version, int? PaymentId, string? State);

    private static void MapV3Finance(RouteGroupBuilder api)
    {
        var finance = api.MapGroup("/finance").RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Finance));
        finance.MapGet("/prices", async (AppDb db, V3Features f, string? service, int? partnerId, bool? oldest, int? page, int? size) =>
        {
            if (!f.Available) return Results.NotFound();
            var query = db.V3Prices.AsNoTracking().Where(x => (service == null || x.ServiceCode == service)
                && (partnerId == null || x.PartnerId == partnerId));
            var sorted = oldest == true ? query.OrderBy(x => x.StartsOn).ThenBy(x => x.Id) : query.OrderByDescending(x => x.StartsOn).ThenByDescending(x => x.Id);
            var (p, s) = Paging(page, size);
            return Results.Ok(new { page = p, size = s, total = await query.CountAsync(),
                rows = await sorted.Skip((p - 1) * s).Take(s).ToListAsync() });
        });
        finance.MapPost("/prices", PublishPrice).RequireAuthorization(p => p.RequireRole(Roles.Admin));
        api.MapGet("/enrollments/{id:int}/receivable", GetReceivable);
        finance.MapPost("/receivables/{id:int}/adjustments", AdjustReceivable);
        finance.MapGet("/settlements", async (AppDb db, V3Features f, int? partnerId, string? state, bool? oldest, int? page, int? size) =>
        {
            if (!f.Available) return Results.NotFound();
            var q = db.V3Settlements.AsNoTracking().Where(x => (partnerId == null || x.PartnerId == partnerId)
                && (state == null || x.State == state));
            var ordered = oldest == true ? q.OrderBy(x => x.Id) : q.OrderByDescending(x => x.Id);
            var (p, s) = Paging(page, size);
            return Results.Ok(new { page = p, size = s, total = await q.CountAsync(),
                rows = await ordered.Skip((p - 1) * s).Take(s).ToListAsync() });
        });
        finance.MapPost("/settlements", CreateSettlement);
        finance.MapPut("/settlements/{id:int}", EditSettlement);
        finance.MapGet("/settlements/{id:int}/lines", async (int id, AppDb db, V3Features f, string? kind, bool? oldest, int? page, int? size) =>
        {
            if (!f.Available || !await db.V3Settlements.AnyAsync(x => x.Id == id)) return Results.NotFound();
            var query = db.V3SettlementLines.Where(x => x.SettlementId == id && (kind == null || x.Kind == kind));
            var sorted = oldest == true ? query.OrderBy(x => x.Id) : query.OrderByDescending(x => x.Id);
            var (p, s) = Paging(page, size);
            return Results.Ok(new { page = p, size = s, total = await query.CountAsync(),
                rows = await sorted.Skip((p - 1) * s).Take(s).ToListAsync() });
        });
    }

    private static async Task<IResult> PublishPrice(PriceInput i, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Finance)) return Results.NotFound();
        Need(i.StartsOn >= VietnamToday && (i.EndsBefore == null || i.EndsBefore > i.StartsOn), "Hiệu lực giá không hợp lệ.");
        Need(i.PartnerId != null || (i.SiteId == null && i.Referral == 0), "Cần đối tác cho mức giá theo điểm hoặc phí giới thiệu.");
        var service = Required(i.ServiceCode, 40);
        await using var tx = await db.Database.BeginTransactionAsync();
        if (!await db.V3Services.AnyAsync(x => x.Code == service && x.Active)) return Results.NotFound();
        if (i.PartnerId != null)
        {
            if (!await db.Partners.AnyAsync(p => p.Id == i.PartnerId && p.Active)) return Results.NotFound();
            await RequireSite(db, i.SiteId, i.PartnerId.Value);
        }
        var scope = db.V3Prices.Where(x => x.ServiceCode == service && x.PartnerId == i.PartnerId && x.SiteId == i.SiteId);
        Need(!await scope.AnyAsync(x => (x.EndsBefore == null || i.StartsOn < x.EndsBefore)
            && (i.EndsBefore == null || x.StartsOn < i.EndsBefore)), "Khoảng hiệu lực giá bị trùng.");
        var revision = (await scope.MaxAsync(x => (int?)x.Revision) ?? 0) + 1;
        var row = new V3Price { ServiceCode = service, PartnerId = i.PartnerId, SiteId = i.SiteId, Revision = revision,
            StartsOn = i.StartsOn, EndsBefore = i.EndsBefore, Tuition = Money(i.Tuition), Referral = Money(i.Referral),
            BaseCost = i.BaseCost == null ? null : Money(i.BaseCost.Value),
            TermsRef = EvidenceReference(i.TermsRef), ActorId = UserId(ctx.User) };
        db.V3Prices.Add(row);
        await db.SaveChangesAsync();
        Log(db, ctx, "Publish", "Price", row.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { row.Id, row.Revision });
    }

    internal static async Task SnapshotTerms(AppDb db, Enrollment e, EnrollmentInput i, V3Features f, ClaimsPrincipal user)
    {
        if (!f.Enabled(Finance))
        {
            Need(i.PriceVersionId == null && i.PricingReasonRef == null, "Cấu hình giá V3 đang tắt.");
            return;
        }
        var service = await db.V3Services.Where(s => s.LegacyCode == e.Service && s.Active).Select(s => s.Code).SingleOrDefaultAsync();
        var site = i.CourseId == null ? null : (await db.V3CoursePolicies.FindAsync(i.CourseId.Value))?.SiteId;
        var now = VietnamToday;
        var agreementId = e.PartnerId == null ? null : await db.V3Agreements.Where(a => a.PartnerId == e.PartnerId && a.ServiceCode == service
                && (a.SiteId == null || a.SiteId == site) && a.StartsOn <= now && (a.EndsBefore == null || now < a.EndsBefore))
            .OrderByDescending(a => a.SiteId.HasValue).ThenByDescending(a => a.Revision).Select(a => (int?)a.Id).FirstOrDefaultAsync();
        V3Price? price = null;
        if (i.PriceVersionId is int selected)
        {
            Need(HasFinance(user), "Chỉ quản trị hoặc tài chính được chọn giá.");
            price = await db.V3Prices.SingleOrDefaultAsync(v => v.Id == selected && v.ServiceCode == service
                && (v.PartnerId == null || v.PartnerId == e.PartnerId) && (v.SiteId == null || v.SiteId == site)
                && v.StartsOn <= now && (v.EndsBefore == null || now < v.EndsBefore));
            Need(price != null, "Giá đã hết hiệu lực hoặc không đúng phạm vi.");
            e.TuitionAgreed = price!.Tuition;
            e.ReferralAgreed = price.Referral;
            e.BaseCostAgreed = price.BaseCost;
        }
        var manual = i.PricingReasonRef == null ? null : EvidenceReference(i.PricingReasonRef);
        Need(manual == null || HasFinance(user), "Cần quyền tài chính để ghi thỏa thuận giá.");
        db.V3Terms.Add(new V3EnrollmentTerms { EnrollmentId = e.Id, PriceId = price?.Id, AgreementId = agreementId,
            Tuition = e.TuitionAgreed, Referral = e.ReferralAgreed, BaseCost = e.BaseCostAgreed,
            Source = price != null ? "Catalog" : manual != null ? "Manual" : "ExistingAgreement", ReasonRef = manual });
    }

    internal static async Task<long> ReceivableAdjustment(AppDb db, int id) =>
        await SchemaAvailable(db) ? await db.V3ReceivableChanges.Where(x => x.EnrollmentId == id).SumAsync(x => x.Amount) : 0;

    private static async Task<IResult> AdjustReceivable(int id, ReceivableInput i, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Finance)) return Results.NotFound();
        Need(i.OperationId != Guid.Empty && i.Amount != 0 && i.Amount is >= -1_000_000_000_000 and <= 1_000_000_000_000,
            "Khoản điều chỉnh hoặc mã thao tác không hợp lệ.");
        var reason = EvidenceReference(i.ReasonRef);
        await using var tx = await db.Database.BeginTransactionAsync();
        var prior = await db.V3ReceivableChanges.SingleOrDefaultAsync(x => x.OperationId == i.OperationId);
        var actor = UserId(ctx.User);
        if (prior != null) return prior.ActorId == actor && prior.EnrollmentId == id && prior.Amount == i.Amount && prior.ReasonRef == reason
            ? Results.Ok(new { prior.Id }) : Results.Conflict();
        var enrollment = await db.Enrollments.FindAsync(id);
        if (enrollment == null) return Results.NotFound();
        Version(enrollment.Version, i.Version);
        Need(enrollment.Status != "Cancelled", "Không điều chỉnh khoản phải thu đã hủy.");
        Need(!f.StudentFinance || !await db.EnrollmentDeals.AnyAsync(x=>x.EnrollmentId==id && x.Medical=="Pending"),
            "Xác nhận giá chốt trước khi điều chỉnh.");
        Money(checked(enrollment.TuitionAgreed + await ReceivableAdjustment(db, id) + i.Amount));
        var row = new V3ReceivableChange { EnrollmentId = id, Amount = i.Amount, ReasonRef = reason, ActorId = actor, OperationId = i.OperationId };
        db.V3ReceivableChanges.Add(row);
        enrollment.Version = Guid.NewGuid();
        Log(db, ctx, "AdjustReceivable", "Enrollment", id);
        await db.SaveChangesAsync();
        var payments = await db.Payments.Where(x => x.EnrollmentId == id).ToListAsync();
        await Workflows.SyncTuitionWork(db, enrollment, Net(payments, "Tuition"), actor,
            checked(enrollment.TuitionAgreed + await ReceivableAdjustment(db, id)));
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { row.Id });
    }

    private static async Task<IResult> GetReceivable(int id, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Available || !CanUse(ctx.User, Finance)) return Results.NotFound();
        var enrollment = await ScopeEnrollments(db, ctx.User).SingleOrDefaultAsync(x => x.Id == id);
        if (enrollment == null) return Results.NotFound();
        var canFinance = HasFinance(ctx.User);
        var entries = await db.Payments.Where(x => x.EnrollmentId == id && (canFinance || x.Kind == "TuitionReceipt" || x.Kind == "TuitionRefund"))
            .GroupBy(x => new { x.Kind, x.Recipient }).Select(g => new { g.Key.Kind, g.Key.Recipient, amount = g.Sum(x => x.Amount) })
            .OrderBy(x => x.Kind).ThenBy(x => x.Recipient).ToListAsync();
        var paid = entries.Where(x => x.Kind == "TuitionReceipt").Sum(x => x.amount) - entries.Where(x => x.Kind == "TuitionRefund").Sum(x => x.amount);
        var adjusted = await ReceivableAdjustment(db, id);
        var plan = await Installments(db, id, paid);
        var scheduled = await db.TuitionInstallments.Where(s => s.EnrollmentId == id).GroupBy(_ => 1)
            .Select(group => (long?)group.Sum(s => s.Amount)).SingleOrDefaultAsync();
        var terms = canFinance ? await db.V3Terms.FindAsync(id) : null;
        Log(db, ctx, "Read", "Receivable", id);
        await db.SaveChangesAsync();
        var cancelled = enrollment.Status == "Cancelled";
        var stale = !cancelled && scheduled != null && scheduled != checked(enrollment.TuitionAgreed + adjusted);
        return Results.Ok(new { cancelled, enrollment.TuitionAgreed, tuitionNet = paid, adjustment = adjusted,
            signedBalance = cancelled ? 0 : checked(enrollment.TuitionAgreed + adjusted - paid), entries, plan=cancelled||stale?[]:plan, terms,
            dueOn = cancelled || stale ? null : enrollment.TuitionDueOn, hasDueDates = !cancelled && !stale && (enrollment.TuitionDueOn != null || scheduled != null),
            scheduleNeedsReview = stale });
    }

    private static async Task<IResult> CreateSettlement(SettlementInput i, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Finance)) return Results.NotFound();
        Need(i.From.Year >= 2000 && i.To > i.From && i.To.DayNumber - i.From.DayNumber <= 366, "Kỳ đối soát không hợp lệ.");
        await using var tx = await db.Database.BeginTransactionAsync();
        if (!await db.Partners.AnyAsync(p => p.Id == i.PartnerId)) return Results.NotFound();
        Need(!await db.V3Settlements.AnyAsync(x => x.PartnerId == i.PartnerId && x.From < i.To && i.From < x.To), "Kỳ đối soát đã tồn tại hoặc chồng ngày.");
        var row = new V3Settlement { PartnerId = i.PartnerId, From = i.From, To = i.To, PreparedBy = UserId(ctx.User) };
        db.V3Settlements.Add(row);
        await db.SaveChangesAsync();
        Log(db, ctx, "CreateDraft", "Settlement", row.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { row.Id, row.Version });
    }

    private static DateTime StartInVietnam(DateOnly day) => day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc).AddHours(-7);

    private static async Task<IResult> EditSettlement(int id, SettlementEdit i, AppDb db, V3Features f, HttpContext ctx)
    {
        if (!f.Enabled(Finance)) return Results.NotFound();
        await using var tx = await db.Database.BeginTransactionAsync();
        var row = await db.V3Settlements.FindAsync(id);
        if (row == null) return Results.NotFound();
        Version(row.Version, i.Version);
        if (i.PaymentId != null)
        {
            Need(row.State == "Draft" && i.State == null, "Chỉ bổ sung nguồn vào kỳ nháp.");
            var from = StartInVietnam(row.From);
            var to = StartInVietnam(row.To);
            var payment = await db.Payments.SingleOrDefaultAsync(p => p.Id == i.PaymentId && p.Enrollment.PartnerId == row.PartnerId
                && p.PaidAt >= from && p.PaidAt < to && (p.Recipient == "Partner" || p.Kind == "ReferralReceipt" || p.Kind == "ReferralRefund"));
            if (payment == null) return Results.NotFound();
            if (await db.V3SettlementLines.AnyAsync(l => l.PaymentId == payment.Id)) return Results.Conflict();
            db.V3SettlementLines.Add(new V3SettlementLine { PaymentId = payment.Id, SettlementId = id, Kind = payment.Kind,
                Recipient = payment.Recipient, SignedAmount = payment.Kind.EndsWith("Refund", StringComparison.Ordinal) ? -payment.Amount : payment.Amount });
        }
        else
        {
            if (!ctx.User.IsInRole(Roles.Admin)) return Results.Forbid();
            var next = Choice(i.State, ["Reviewed", "Closed"]);
            Need(next == "Reviewed" && row.State == "Draft" || next == "Closed" && row.State == "Reviewed",
                "Chỉ chuyển kỳ từ nháp sang kiểm tra rồi chốt.");
            Need(await db.V3SettlementLines.AnyAsync(l => l.SettlementId == id), "Kỳ đối soát chưa có dữ liệu.");
            if (next == "Reviewed") { row.ReviewedBy = UserId(ctx.User); row.ReviewedAt = DateTime.UtcNow; }
            else row.ClosedAt = DateTime.UtcNow;
            row.State = next;
        }
        row.Version = Guid.NewGuid();
        Log(db, ctx, i.PaymentId != null ? "ImportLedgerLine" : row.State, "Settlement", id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { row.State, row.Version });
    }
}
