using DKHLX.Web.Api;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Services;

// Fixed approved policy, processing-time deadline (26/01/2027 00:00 ICT).
// The database candidate row is the durable reservation; no counter reset or deletion.
internal static class LiveQuarantine
{
    internal const int Maximum = 500;
    internal static readonly DateTime Deadline = new(2027, 1, 25, 17, 0, 0, DateTimeKind.Utc);
    internal static int Limit(IConfiguration cfg,IHostEnvironment env) =>
        LiveIntake.Sandbox(cfg,env) ? Math.Clamp(cfg.GetValue("Live:QuarantineTestLimit",Maximum),0,Maximum) : Maximum;
    internal static DateTime UtcNow(IConfiguration cfg,IHostEnvironment env)
    {
        if(LiveIntake.Sandbox(cfg,env) &&
            DateTimeOffset.TryParse(cfg["Live:QuarantineTestNowUtc"],System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AssumeUniversal,out var test)) return test.UtcDateTime;
        return DateTime.UtcNow;
    }
    internal static IQueryable<int> HiddenOnlyContactIds(AppDb db) =>
        db.LiveQuarantineCandidates.Where(x=>!db.Leads.Any(l=>l.ContactId==x.ContactId) &&
            !db.Enrollments.Any(e=>e.ContactId==x.ContactId)).Select(x=>x.ContactId);

    // Called within the same existing SQLite write transaction as canonical identity and
    // event processing. Both UID and ContactId are uniqueness constraints. The serialized
    // SQLite writer either commits reservation and event together or retries on conflict.
    internal static async Task ReserveAsync(AppDb db, LiveInteraction ev, string service, int score,
        IConfiguration cfg,IHostEnvironment env,CancellationToken stop)
    {
        if(ev.ContactId==null) return;
        if (await db.LiveQuarantineCandidates.AnyAsync(x=>x.ExternalUserId==ev.ExternalUserId ||
                x.ContactId==ev.ContactId.Value,stop)) {
            ev.Reason += " • Đã có Lead cách ly (chưa xác minh)";
            return;
        }
        // Do not create a second demand for an exact historical UID or an archived Lead.
        // Preserve links, owners, archive state, and do not guess by username.
        var exactContacts = db.SocialIdentities
            .Where(i=>i.Provider=="TikTokLIVE" && i.ExternalUserId==ev.ExternalUserId &&
                i.Username!=i.ExternalUserId).Select(i=>i.ContactId);
        if(await db.Leads.IgnoreQueryFilters().AnyAsync(l=>l.ContactId==ev.ContactId.Value ||
                exactContacts.Contains(l.ContactId),stop)) {
            ev.Reason += " • Đã có nhu cầu lịch sử; cần quản trị viên đối chiếu";
            return;
        }
        var now=UtcNow(cfg,env);
        if(now>=Deadline) {
            ev.Reason += " • Dừng tạo Lead cách ly: hết 30 ngày; vẫn lưu tương tác";
            return;
        }
        if(await db.LiveQuarantineCandidates.CountAsync(stop)>=Limit(cfg,env)) {
            ev.Reason += " • Dừng tạo Lead cách ly: đạt giới hạn; vẫn lưu tương tác";
            return;
        }
        db.LiveQuarantineCandidates.Add(new LiveQuarantineCandidate {
            ContactId=ev.ContactId.Value,ExternalUserId=ev.ExternalUserId, FirstInteractionId=ev.Id,
            CreatedAt=now,Service=service,Score=score
        });
        ev.Reason += " • Lead cách ly (chưa xác minh)";
    }
}
