using DKHLX.Web.Data;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal static class LiveQuarantineReview
{
    internal static void MapLiveQuarantine(this RouteGroupBuilder admin)
    {
        // Read-only and Admin-only via parent route group; no release/merge/contact APIs.
        admin.MapGet("/live/quarantine",async(AppDb db,IConfiguration cfg,IHostEnvironment env,
            int? page,string? q,CancellationToken ct)=>{
            var limit=LiveQuarantine.Limit(cfg,env);
            var now=LiveQuarantine.UtcNow(cfg,env);
            var all=await db.LiveQuarantineCandidates.CountAsync(ct);
            var term=(q??"").Trim();
            if(term.Length>100) return Results.BadRequest();
            var needle=SqliteSearch.Fold(term);
            var source=from x in db.LiveQuarantineCandidates.AsNoTracking()
                join c in db.Contacts on x.ContactId equals c.Id
                join e in db.LiveInteractions on x.FirstInteractionId equals e.Id
                select new {x.Id,x.ContactId,x.ExternalUserId,x.CreatedAt,x.Service,x.Score,
                    name=c.Name,interactionId=e.Id,sessionId=e.LiveSessionId,trigger=e.Content,reason=e.Reason};
            if(term.Length>0) source=source.Where(x=>x.ExternalUserId==term ||
                (needle!="" && SqliteSearch.Fold(x.name).Contains(needle)) ||
                x.Id.ToString()==term || x.ContactId.ToString()==term);
            var p=Math.Clamp(page??1,1,100000);const int size=30;
            var total=await source.CountAsync(ct);
            var rows=await source.OrderByDescending(x=>x.Id).Skip((p-1)*size).Take(size).ToListAsync(ct);
            return Results.Ok(new {count=all,limit,remaining=Math.Max(0,limit-all),deadline=LiveQuarantine.Deadline,
                status=now>=LiveQuarantine.Deadline?"Expired":all>=limit?"CapReached":"Open",
                total,page=p,size,rows});
        });
    }
}
