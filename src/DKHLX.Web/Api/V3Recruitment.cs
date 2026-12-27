using System.Globalization;
using System.Security.Claims;
using System.Text.RegularExpressions;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;
using static DKHLX.Web.Api.Management;

namespace DKHLX.Web.Api;

internal static partial class V3
{
    private sealed class TimelineEntry
    {
        public long RowId { get; init; }
        public int Kind { get; init; }
        public DateTime OccurredAt { get; init; }
        public DateTime RecordedAt { get; init; }
        public string Channel { get; init; } = "";
        public string State { get; init; } = "";
        public string Content { get; init; } = "";
        public int? ContextId { get; init; }
        public int? LeadId { get; init; }
    }

    private static readonly string[] EntryKinds = ["Live", "Message", "Activity", "Care", "Assignment"];
    private sealed record EventLink(int LeadId, string EvidenceRef);

    private static void MapRecruitment(RouteGroupBuilder api)
    {
        MapStudentWorkspace(api);
        api.MapGet("/students", async (V3Features features, AppDb db, ClaimsPrincipal user, string? q, string? service,
            int? page, int? size, string? sort) =>
        {
            if (!features.Available || !CanUse(user, Recruitment)) return Results.NotFound();
            var (p, s) = Paging(page, size);
            var enrollments = ScopeEnrollments(db, user);
            var leads = ScopeLeads(db, user);
            if (service is not null) { enrollments = enrollments.Where(e => e.Service == service); leads = leads.Where(l => l.Service == service); }
            var search = Text(q, 100);
            var revealNames = !user.IsInRole(Roles.Finance);
            var contacts = db.Contacts.Where(c => enrollments.Any(e => e.ContactId == c.Id) || leads.Any(l => l.ContactId == c.Id))
                .Where(c => search == "" || revealNames && c.Name.Contains(search) || c.Id.ToString() == search);
            var ordered = sort switch
            {
                null or "newest" => contacts.OrderByDescending(x => x.Id),
                "oldest" => contacts.OrderBy(x => x.Id),
                "name" when revealNames => contacts.OrderBy(x => x.Name).ThenBy(x => x.Id),
                _ => throw new RuleException("Cách sắp xếp không hợp lệ.")
            };
            return Results.Ok(new { page = p, size = s, total = await contacts.CountAsync(),
                rows = await ordered.Skip((p - 1) * s).Take(s).Select(c => new
                {
                    c.Id, name = revealNames ? c.Name : null,
                    enrollments = enrollments.Count(e => e.ContactId == c.Id), leads = leads.Count(l => l.ContactId == c.Id)
                }).ToListAsync() });
        });
        api.MapGet("/students/{id:int}", async (int id, V3Features features, AppDb db, HttpContext ctx, int? page, int? size) =>
        {
            var user = ctx.User;
            if (!features.Available || !CanUse(user, Recruitment)) return Results.NotFound();
            var leads = ScopeLeads(db, user).Where(l => l.ContactId == id);
            var enrollments = ScopeEnrollments(db, user).Where(e => e.ContactId == id);
            var contact = await db.Contacts.Where(c => c.Id == id && (leads.Any() || enrollments.Any()))
                .Select(c => new { c.Id, c.Name, c.ConsentAt }).SingleOrDefaultAsync();
            if (contact == null) return Results.NotFound();
            var (p, s) = Paging(page, size);
            var includeFees = HasFinance(user) || user.IsInRole(Roles.Student);
            var onlyFinance = user.IsInRole(Roles.Finance);
            var includeConsent = user.IsInRole(Roles.Admin) || user.IsInRole(Roles.Advisor) || user.IsInRole(Roles.Student);
            var rows = await enrollments.OrderByDescending(e => e.Id).Skip((p - 1) * s).Take(s)
                .Select(e => new
                {
                    e.Id, e.Service, e.Status, e.PartnerId, e.CourseId, e.CreatedAt,
                    ownerId = Staff(user) ? e.OwnerId : null,
                    agreed = includeFees ? (long?)(e.TuitionAgreed + db.V3ReceivableChanges.Where(c=>c.EnrollmentId==e.Id).Sum(c=>c.Amount)) : null,
                    paid = includeFees ? (long?)db.Payments.Where(t => t.EnrollmentId == e.Id &&
                        (t.Kind == "TuitionReceipt" || t.Kind == "TuitionRefund"))
                        .Sum(t => t.Kind == "TuitionReceipt" ? t.Amount : -t.Amount) : null,
                    completedSteps = onlyFinance ? (int?)null : e.Steps.Count(t => t.Status == "Done" || t.Status == "Skipped"),
                    totalSteps = onlyFinance ? (int?)null : e.Steps.Count()
                }).ToListAsync();
            var labels = await Management.ServiceLabels(db, features, rows.Select(x=>x.Id));
            Log(db, ctx, "Read", "Student360", id);
            await db.SaveChangesAsync();
            return Results.Ok(new { contact.Id, name = onlyFinance ? null : contact.Name,
                consentAt = includeConsent ? contact.ConsentAt : null, page = p, size = s,
                serviceHistory = await Management.ServiceHistory(db, features, enrollments),
                enrollmentTotal = await enrollments.CountAsync(), leadTotal = await leads.CountAsync(), enrollments = rows.Select(e=>new {
                    e.Id, service=labels.GetValueOrDefault(e.Id)?.Label(e.Service)??e.Service, e.Status, e.PartnerId, e.CourseId,
                    e.CreatedAt, e.ownerId, e.agreed, e.paid, e.completedSteps, e.totalSteps }),
                leads = await leads.OrderByDescending(l => l.Id).Skip((p - 1) * s).Take(s)
                    .Select(l => new { l.Id, l.Service, l.Source, l.Status, l.OwnerId, l.FollowUpAt, l.CreatedAt }).ToListAsync() });
        });
        api.MapGet("/students/{id:int}/timeline", Timeline)
            .RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Advisor));
        var review = api.MapGroup("/live-review").RequireAuthorization(p => p.RequireRole(Roles.Admin));
        review.MapGet("", async (AppDb db, V3Features f, int? sessionId, int? page, int? size, bool? oldest) =>
        {
            if (!f.Available) return Results.NotFound();
            var q = db.LiveComments.Where(e => e.State == "Processed" && e.LeadId == null
                && (sessionId == null || e.LiveSessionId == sessionId));
            var ordered = oldest == true ? q.OrderBy(e => e.OccurredAt).ThenBy(e => e.Id) : q.OrderByDescending(e => e.OccurredAt).ThenByDescending(e => e.Id);
            var (p, s) = Paging(page, size);
            var events = await ordered.Skip((p - 1) * s).Take(s).Select(e => new { e.Id, e.Content, e.ContactId, e.LiveSessionId, e.OccurredAt }).ToListAsync();
            return Results.Ok(new { page = p, size = s, total = await q.CountAsync(),
                rows = events.Select(e => new { id = e.Id.ToString(CultureInfo.InvariantCulture), content = MaskTimeline(e.Content),
                    e.ContactId, e.LiveSessionId, e.OccurredAt }) });
        });
        review.MapPost("/{eventId:long}/link", LinkEvent);
    }

    private static async Task<IResult> LinkEvent(long eventId, EventLink input, AppDb db, V3Features features, HttpContext ctx)
    {
        if (!features.Enabled(Recruitment)) return Results.NotFound();
        var evidence = EvidenceReference(input.EvidenceRef);
        await using var tx = await db.Database.BeginTransactionAsync();
        var interaction = await db.LiveComments.SingleOrDefaultAsync(e => e.Id == eventId && e.State == "Processed");
        var lead = await db.Leads.FindAsync(input.LeadId);
        if (interaction == null || lead == null || interaction.ContactId != lead.ContactId) return Results.NotFound();
        if (interaction.LeadId != null) return Results.Conflict();
        if (!await db.SocialIdentities.AnyAsync(s => s.Id == interaction.SocialIdentityId && s.ContactId == lead.ContactId))
            return Results.NotFound();
        interaction.LeadId = lead.Id;
        db.CareHistory.Add(new CareChange { ContactId = lead.ContactId, LeadId = lead.Id,
            Kind = "LiveLinkVerified", Actor = UserId(ctx.User), Detail = evidence });
        Log(db, ctx, "VerifyLink", "Lead", lead.Id);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.Ok(new { lead.Id });
    }

    private static async Task<IResult> Timeline(int id, AppDb db, V3Features features, HttpContext ctx,
        string? cursor, string? source, int? sessionId, DateTimeOffset? from, DateTimeOffset? to, int? size)
    {
        if (!features.Available) return Results.NotFound();
        var allowed = ScopeLeads(db, ctx.User).Where(l => l.ContactId == id).Select(l => l.Id);
        var enrollments = ScopeEnrollments(db, ctx.User).Where(e => e.ContactId == id).Select(e => e.Id);
        if (!await allowed.AnyAsync() && !await enrollments.AnyAsync()) return Results.NotFound();
        var limit = Math.Clamp(size ?? 30, 1, 100);
        var admin = ctx.User.IsInRole(Roles.Admin);
        var actor = UserId(ctx.User);
        var events = db.LiveInteractions.Where(e => e.ContactId == id && (e.LeadId != null && allowed.Contains(e.LeadId.Value) || e.LeadId == null && allowed.Any()))
            .Select(e => new TimelineEntry { RowId = e.Id, Kind = 0, OccurredAt = e.OccurredAt, RecordedAt = e.ReceivedAt,
                Channel = "TikTok", State = e.State, Content = e.Kind+" · "+e.Content, ContextId = e.LiveSessionId, LeadId = e.LeadId });
        var messages = from m in db.Messages join c in db.Conversations on m.ConversationId equals c.Id
            where c.ContactId == id && allowed.Contains(c.LeadId)
            select new TimelineEntry { RowId = m.Id, Kind = 1, OccurredAt = m.At, RecordedAt = m.At,
                Channel = c.Provider, State = m.State, Content = m.Content, ContextId = c.Id, LeadId = c.LeadId };
        var activities = db.Activities.Where(a => (admin || a.OwnerId == actor)
                && (a.LeadId != null && allowed.Contains(a.LeadId.Value) || a.EnrollmentId != null && enrollments.Contains(a.EnrollmentId.Value)))
            .Select(a => new TimelineEntry { RowId = a.Id, Kind = 2, OccurredAt = a.ActualAt ?? a.CompletedAt ?? a.CreatedAt,
                RecordedAt = a.CreatedAt, Channel = a.Kind, State = a.State, Content = a.Title,
                ContextId = a.EnrollmentId, LeadId = a.LeadId });
        var care = db.CareHistory.Where(c => c.ContactId == id && allowed.Contains(c.LeadId))
            .Select(c => new TimelineEntry { RowId = c.Id, Kind = 3, OccurredAt = c.At, RecordedAt = c.At,
                Channel = "Internal", State = c.Kind, Content = "", ContextId = null, LeadId = c.LeadId });
        var assignments = db.AssignmentChanges
            .Where(a => a.Scope == "Lead" && allowed.Contains(a.RecordId) || a.Scope == "Enrollment" && enrollments.Contains(a.RecordId))
            .Select(a => new TimelineEntry { RowId = a.Id, Kind = 4, OccurredAt = a.At, RecordedAt = a.At, Channel = "Internal",
                State = a.LegacyBaseline ? "Baseline" : "Assigned", Content = "", ContextId = a.RecordId,
                LeadId = a.Scope == "Lead" ? a.RecordId : (int?)null });
        var query = events.Concat(messages).Concat(activities).Concat(care).Concat(assignments);
        if (source != null)
        {
            var kind = Array.IndexOf(EntryKinds, Choice(source, EntryKinds));
            query = query.Where(e => e.Kind == kind);
        }
        if (sessionId != null) query = query.Where(e => e.Kind == 0 && e.ContextId == sessionId);
        if (from != null) query = query.Where(e => e.OccurredAt >= from.Value.UtcDateTime);
        if (to != null) query = query.Where(e => e.OccurredAt < to.Value.UtcDateTime);
        var total = await query.CountAsync();
        if (cursor != null)
        {
            var fields = Text(cursor, 100).Split('.');
            if (fields.Length != 3 || !long.TryParse(fields[0], NumberStyles.None, CultureInfo.InvariantCulture, out var ticks)
                || ticks > DateTime.MaxValue.Ticks || !int.TryParse(fields[1], out var kind) || kind < 0 || kind >= EntryKinds.Length
                || !long.TryParse(fields[2], NumberStyles.None, CultureInfo.InvariantCulture, out var row))
                throw new RuleException("Vị trí tải tiếp không hợp lệ.");
            var at = new DateTime(ticks, DateTimeKind.Utc);
            query = query.Where(e => e.OccurredAt < at || e.OccurredAt == at && (e.Kind < kind || e.Kind == kind && e.RowId < row));
        }
        var entries = await query.OrderByDescending(e => e.OccurredAt).ThenByDescending(e => e.Kind)
            .ThenByDescending(e => e.RowId).Take(limit + 1).ToListAsync();
        var last = entries.Take(limit).LastOrDefault();
        Log(db, ctx, "Read", "Timeline", id);
        await db.SaveChangesAsync();
        return Results.Ok(new
        {
            total,
            next = entries.Count > limit && last != null ? FormattableString.Invariant($"{last.OccurredAt.Ticks}.{last.Kind}.{last.RowId}") : null,
            rows = entries.Take(limit).Select(e => new
            {
                id = e.RowId.ToString(CultureInfo.InvariantCulture), source = EntryKinds[e.Kind], e.OccurredAt, e.RecordedAt,
                e.Channel, e.State, content = MaskTimeline(e.Content), e.ContextId, e.LeadId
            })
        });
    }

    private static string MaskTimeline(string content) => Regex.Replace(content,
        @"(?:\+?\d[\s().-]*){9,}|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}", "[đã ẩn thông tin liên hệ]");
}
