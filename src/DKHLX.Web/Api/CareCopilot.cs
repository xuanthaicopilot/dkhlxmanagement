using System.Security.Claims;
using System.Text.Json;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

// A projection, not another customer database. Permission and inbound proof are checked at read time.
internal static class CareCopilot
{
    internal static bool Enabled(IConfiguration cfg) => cfg.GetValue<bool>("CARE_COPILOT_ENABLED")
        && cfg.GetValue<bool>("LEAD_SCORING_ENABLED");

    internal static void MapCareCopilot(this WebApplication app)
    {
        if (!Enabled(app.Configuration)) return;
        var group = app.MapGroup("/api/care-copilot").RequireAuthorization(p => p.RequireRole(Roles.Admin, Roles.Advisor));
        group.MapGet("/queue", async (int? page,string? state,int? leadId,ClaimsPrincipal u,AppDb db,CancellationToken ct) =>
        {
            if (!await IntelligenceSchema.Has(db,"LeadIntelligenceScoreV1",ct)) return Results.StatusCode(503);
            var rows = Rows(db,u);
            if (leadId.HasValue) rows = rows.Where(r => r.LeadId == leadId);
            if (!string.IsNullOrEmpty(state)) rows = rows.Where(r => r.State == state);
            return Results.Ok(await rows.OrderBy(r=>r.State=="CLOSED" || r.State=="BLOCKED")
                .ThenByDescending(r=>r.DueAt!=null && r.DueAt<DateTime.UtcNow)
                .ThenByDescending(r=>r.Score).ThenBy(r=>r.LeadId)
                .Skip((Math.Clamp(page??1,1,100000)-1)*30).Take(30).ToListAsync(ct));
        });
        group.MapPost("/{leadId:int}/preview", async (int leadId, Preview input, ClaimsPrincipal u,AppDb db,IConfiguration cfg,CancellationToken ct) =>
        {
            if (!await IntelligenceSchema.Has(db,"LeadIntelligenceScoreV1",ct)) return Results.StatusCode(503);
            await using var tx=await db.Database.BeginTransactionAsync(ct);
            var row=await Rows(db,u).SingleOrDefaultAsync(r=>r.LeadId==leadId,ct);
            if(row==null)return Results.NotFound();
            if(row.State!="READY")return Results.Conflict(new{error="Cần xử lý trạng thái trước khi tạo nháp: "+row.State});
            var question=Required(input.Question,512);
            var governed=cfg.GetValue<bool>("LEGAL_KB_ENABLED");
            var result=governed ? await LegalKnowledgeStore.LookupAsync(db,question,row.Service,row.Area,DateTimeOffset.UtcNow,ct) : CareKnowledgeReader.Lookup(cfg["CareCopilot:KnowledgeSnapshotPath"],question,row.Service,row.Area,DateTimeOffset.UtcNow);
            var proof=result.Status=="Draft" ? Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(result))) : null;
            if(!input.Save)return Results.Ok(result with { Proof=proof });
            if(input.Proof!=proof || result.Status!="Draft" || result.ItemId!=input.ItemId || result.Version!=input.Version ||
                row.ThreadId!=input.ThreadId || row.InboundId!=input.InboundId || row.ThreadId is null)
                return Results.Conflict(new{error="Hội thoại hoặc nguồn đã thay đổi. Vui lòng xem lại."});
            var key=$"kb/{row.InboundId}/{result.ItemId}/{result.Version}/{proof}";
            var message=await db.Messages.SingleOrDefaultAsync(x=>x.ConversationId==row.ThreadId && x.ExternalId==key,ct);
            if(message==null)
            {
                message=new CustomerMessage{ConversationId=row.ThreadId.Value,ExternalId=key,Content=result.Answer!,At=DateTime.UtcNow,
                    Direction="Outbound",State="Draft",Sender=UserId(u)};
                db.Messages.Add(message);
                var contactId=await Leads(db,u).Where(l=>l.Id==leadId).Select(l=>l.ContactId).SingleAsync(ct);
                await db.SaveChangesAsync(ct);
                db.CareHistory.Add(new(){ContactId=contactId,LeadId=leadId,Actor=UserId(u),Kind="KnowledgeDraft",
                    Detail=JsonSerializer.Serialize(new{question,channel=row.Channel,interactionId=row.InboundId,messageId=message.Id,
                        articleId=result.ItemId,articleVersionId=result.Version,claimId=result.ClaimId,sourceId=result.SourceId,
                        sourceRevision=result.SourceRevision,sourceUrl=result.SourceUrl,document=result.DocumentNumber,provision=result.Provision,
                        correlationId=key,status=message.State})});
                await db.SaveChangesAsync(ct);
            }
            await tx.CommitAsync(ct);
            return Results.Ok(new{message.Id,message.State});
        });
    }

    internal sealed record Preview(string Question,bool Save=false,string? ItemId=null,string? Version=null,int? ThreadId=null,long? InboundId=null,string? Proof=null);
    internal sealed record QueueRow(int LeadId,string Name,string Service,string OwnerName,string Status,int Score,
        string Grade,string Eligibility,string? Area,string Channel,bool HasPhone,string Permission,int? ThreadId,
        long? InboundId,string? LastInbound,string? LastOutboundState,string? TaskTitle,DateTime? DueAt,string State);

    private static IQueryable<QueueRow> Rows(AppDb db,ClaimsPrincipal u)
    {
        var all=u.IsInRole(Roles.Admin);
        var actor=UserId(u);
        return db.Database.SqlQuery<QueueRow>($"""
            SELECT b.LeadId,b.Name,b.Service,b.OwnerName,b.Status,b.Score,b.Grade,b.Eligibility,b.Area,
                   b.Channel,b.HasPhone,b.Permission,b.ThreadId,b.InboundId,b.LastInbound,b.LastOutboundState,b.TaskTitle,b.DueAt,
                   CASE WHEN b.Status IN ('Converted','Lost') THEN 'CLOSED'
                        WHEN b.Permission='Withdrawn' THEN 'BLOCKED'
                        WHEN b.Status='Appointment' THEN 'BOOKED'
                        WHEN b.Eligibility IN ('OUT_OF_SERVICE_AREA','SERVICE_UNSUPPORTED') THEN 'HANDOFF'
                        WHEN b.Eligibility!='ELIGIBLE' THEN 'CHECK_FIT'
                        WHEN b.Paused=1 THEN 'HANDOFF'
                        WHEN b.LastInbound IS NULL OR b.Permission!='Granted' THEN
                             CASE WHEN b.Channel='TikTok' THEN 'WAIT_TIKTOK' ELSE 'VERIFY_ZALO' END
                        ELSE 'READY' END AS State
            FROM (
              SELECT l.Id AS LeadId,c.Name,l.Service,coalesce(owner.DisplayName,'') AS OwnerName,l.Status,
                     CASE WHEN l.ManualGrade=1 THEN l.Score ELSE coalesce(s.Total,l.Score) END AS Score,
                     CASE WHEN l.ManualGrade=1 THEN l.Grade ELSE coalesce(json_extract(s.Payload,'$.grade'),l.Grade) END AS Grade,
                     CASE WHEN l.Service IN ('Cấp đổi GPLX','Cấp mất GPLX','Cấp lại GPLX') THEN 'ELIGIBLE'
                       WHEN json_extract(s.Payload,'$.service')=l.Service THEN coalesce(json_extract(s.Payload,'$.eligibility'),'UNKNOWN')
                       ELSE 'UNKNOWN' END AS Eligibility,
                     CASE WHEN l.Service IN ('Cấp đổi GPLX','Cấp mất GPLX','Cấp lại GPLX') THEN coalesce(nullif(c.Area,''),'Toàn quốc')
                          WHEN json_extract(s.Payload,'$.service')=l.Service THEN json_extract(s.Payload,'$.input.preferredArea') END AS Area,
                     route.Channel AS Channel,trim(c.Phone)!='' AS HasPhone,
                     coalesce(p.State,'Unknown') AS Permission,t.Id AS ThreadId,t.Paused,
                     (SELECT m.Id FROM Messages m WHERE m.ConversationId=t.Id AND m.Direction='Inbound'
                      AND m.State='Received' ORDER BY m.At DESC,m.Id DESC LIMIT 1) AS InboundId,
                     (SELECT m.State FROM Messages m WHERE m.ConversationId=t.Id AND m.Direction='Outbound'
                      ORDER BY m.At DESC,m.Id DESC LIMIT 1) AS LastOutboundState,
                     (SELECT m.Content FROM Messages m WHERE m.ConversationId=t.Id AND m.Direction='Inbound'
                      AND m.State='Received' ORDER BY m.At DESC,m.Id DESC LIMIT 1) AS LastInbound,
                     a.Title AS TaskTitle,coalesce(a.DueAt,l.FollowUpAt) AS DueAt
              FROM Leads l JOIN Contacts c ON c.Id=l.ContactId LEFT JOIN AspNetUsers owner ON owner.Id=l.OwnerId
              LEFT JOIN LeadIntelligenceScoreV1 s ON s.Id=(SELECT max(v.Id) FROM LeadIntelligenceScoreV1 v WHERE v.LeadId=l.Id)
              JOIN (SELECT l2.Id,
                CASE WHEN trim(c2.Phone)='' THEN 'TikTok'
                  WHEN EXISTS(SELECT 1 FROM ContactPermissions p2 JOIN Conversations t2 ON t2.ContactId=p2.ContactId AND t2.Provider=p2.Channel
                    WHERE p2.ContactId=c2.Id AND t2.LeadId=l2.Id AND t2.Provider='Zalo OA' AND p2.Purpose='Consultation' AND p2.State='Granted'
                    AND trim(t2.VerificationEvidence)!='' AND EXISTS(SELECT 1 FROM Messages m2 WHERE m2.ConversationId=t2.Id AND m2.Direction='Inbound' AND m2.State='Received')) THEN 'Zalo OA'
                  WHEN EXISTS(SELECT 1 FROM ContactPermissions p2 JOIN Conversations t2 ON t2.ContactId=p2.ContactId AND t2.Provider=p2.Channel
                    WHERE p2.ContactId=c2.Id AND t2.LeadId=l2.Id AND t2.Provider='TikTok' AND p2.Purpose='Consultation' AND p2.State='Granted'
                    AND trim(t2.VerificationEvidence)!='' AND EXISTS(SELECT 1 FROM Messages m2 WHERE m2.ConversationId=t2.Id AND m2.Direction='Inbound' AND m2.State='Received')) THEN 'TikTok'
                  ELSE 'Zalo OA' END AS Channel FROM Leads l2 JOIN Contacts c2 ON c2.Id=l2.ContactId) route ON route.Id=l.Id
              LEFT JOIN ContactPermissions p ON p.ContactId=l.ContactId AND p.Purpose='Consultation'
                AND p.Channel=route.Channel
              LEFT JOIN Conversations t ON t.Id=(SELECT v.Id FROM Conversations v WHERE v.ContactId=c.Id AND v.LeadId=l.Id
                AND trim(v.VerificationEvidence)!='' AND v.Provider=route.Channel
                ORDER BY (SELECT im.At FROM Messages im WHERE im.ConversationId=v.Id AND im.Direction='Inbound'
                    AND im.State='Received' ORDER BY im.At DESC,im.Id DESC LIMIT 1) DESC,v.LastMessageAt DESC,v.Id DESC LIMIT 1)
              LEFT JOIN Activities a ON a.Id=(SELECT v.Id FROM Activities v WHERE v.LeadId=l.Id AND v.Done=0
                AND coalesce((SELECT z.Action FROM AuditLogs z WHERE z.Entity='Activity' AND z.RecordId=CAST(v.Id AS TEXT)
                    AND z.Action IN ('RecordArchive','RecordRestore') ORDER BY z.Id DESC LIMIT 1),'') <> 'RecordArchive'
                AND ({all} OR v.OwnerId={actor}) ORDER BY v.DueAt IS NULL,v.DueAt,v.Id LIMIT 1)
              WHERE ({all} OR l.OwnerId={actor})
                AND coalesce((SELECT z.Action FROM AuditLogs z WHERE z.Entity='Lead' AND z.RecordId=CAST(l.Id AS TEXT)
                    AND z.Action IN ('RecordArchive','RecordRestore') ORDER BY z.Id DESC LIMIT 1),'') <> 'RecordArchive'
            ) b
            """);
    }
}
