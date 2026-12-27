using System.Security.Claims;
using System.IO.Compression;
using System.Text;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;
using static DKHLX.Web.Services.LicenseLookupPrivacy;
namespace DKHLX.Web.Api;
public static partial class Management
{
    private static readonly string[] LookupScopes=["Toàn bộ GPLX","Xe máy","Ô tô"];
    private static readonly string[] LookupStates=["Draft","Ready","Prepared","Exported","Sent","Found","NotFound","Completed","Cancelled"];
    private static IQueryable<LicenseLookup> LookupVisible(AppDb db,ClaimsPrincipal u)
        { var contacts=VisibleContacts(db,u);var admin=IsAdmin(u);var actor=Actor(u);return db.LicenseLookups.Where(x=>contacts.Any(c=>c.Id==x.ContactId)&&(admin||x.CreatedBy==actor)); }
    private static bool LookupTerminal(LicenseLookup x)=>x.State is "Found" or "NotFound" or "Completed";
    private static string LookupCode(int id)=>$"TC-{id:D6}";
    private sealed record LookupCreate(int ContactId,string? Cccd,string? Scope,bool Confirmed,bool Consent,long? CustomerFee,long? PartnerFee,bool RefundIfNotFound,int? RetryId,string? RetryReason,bool LegacyReviewed=false);
    private sealed record LookupImage(string? Image);
    private sealed record LookupUpload(Guid Version,string? Kind,string? Image);
    private sealed record LookupBatchInput(Guid OperationId,int[]? Ids,string? Partner);
    private sealed record LookupHandoff(string? Evidence);
    private sealed record LookupVersion(Guid Version);
    private sealed record LookupCancel(Guid Version,string? Reason);
    private sealed record LookupResult(Guid Version,string? Kind,string? Result);
    private sealed record LookupFee(Guid Version,long? CustomerFee,long? PartnerFee,long CustomerReceived,long CustomerRefunded,long PartnerPaid,bool RefundIfNotFound);
    private static void TouchLookup(AppDb db,LicenseLookup x,ClaimsPrincipal u,string action)
    {
        x.Version=Guid.NewGuid();
        // Audit contains identifiers and amounts only, never CCCD, document bytes, or result text.
        var detail=System.Text.Json.JsonSerializer.Serialize(new{x.State,x.BatchId,x.CustomerFee,x.PartnerFee,x.CustomerReceived,x.CustomerRefunded,x.PartnerPaid});
        db.AuditLogs.Add(new AuditLog{ActorId=Actor(u),Entity="LicenseLookup",Action=action,RecordId=x.Id.ToString(),Detail=detail});
    }
    private static async Task<LicenseLookup?> LookupFind(AppDb db,ClaimsPrincipal u,int id)=>await LookupVisible(db,u).SingleOrDefaultAsync(x=>x.Id==id);
    private static long? Fee(long? v)=>v.HasValue?Money(v.Value):null;
    private static IQueryable<Enrollment> ExistingLookupServices(AppDb db,int contactId)=>db.Enrollments.IgnoreQueryFilters()
        .Where(e=>e.ContactId==contactId&&(e.Service==LicenseLookupService||db.EnrollmentServiceAddons.Any(a=>a.EnrollmentId==e.Id&&a.Service==LicenseLookupService)));
    internal static void MapLicenseLookup(this WebApplication app)
    {
        var g=app.MapGroup("/api/license-lookups").RequireAuthorization(p=>p.RequireRole(Roles.Admin,Roles.Advisor));
        g.MapGet("",async(AppDb db,ClaimsPrincipal u,int? contactId,string? status,int? page,string? q)=>{
            var rows=LookupVisible(db,u);var admin=IsAdmin(u);
            if(contactId.HasValue) rows=rows.Where(x=>x.ContactId==contactId);
            var stats=await rows.GroupBy(x=>x.State).Select(x=>new{state=x.Key,count=x.Count()}).ToListAsync();
            if(!string.IsNullOrWhiteSpace(status)){var filter=Choice(status,LookupStates);rows=rows.Where(x=>x.State==filter);}
            var term=Text(q,100); if(term.Length>0) {
                var id=int.TryParse(term.Replace("TC-","",StringComparison.OrdinalIgnoreCase),out var n)?n:0;
                var folded=SqliteSearch.Fold(term);
                rows=rows.Where(x=>x.Id==id||db.Contacts.Any(c=>c.Id==x.ContactId&&SqliteSearch.Fold(c.Name).Contains(folded)));
            }
            var (p,s)=Paging(page,30);var total=await rows.CountAsync();
            var view=await (from x in rows.OrderByDescending(x=>x.Id).Skip((p-1)*s).Take(s)
                            join c in db.Contacts on x.ContactId equals c.Id
                            select new {x.Id,x.ContactId,name=c.Name,x.Last4,x.Scope,x.State,x.Attempt,x.BatchId,x.CreatedAt,x.SentAt,x.ResultAt,x.ResultKind,
                                x.CustomerFee,partnerFee=admin?x.PartnerFee:null,x.CustomerReceived,x.CustomerRefunded,partnerPaid=admin?x.PartnerPaid:0,x.RefundIfNotFound,x.Version}).ToListAsync();
            return Results.Ok(new{rows=view,total,page=p,size=s,stats,scopes=LookupScopes});
        });
        g.MapGet("/{id:int}",async(int id,AppDb db,ClaimsPrincipal u,IDataProtectionProvider dp)=>{
            var x=await LookupFind(db,u,id);if(x==null)return Results.NotFound();
            var name=await db.Contacts.Where(c=>c.Id==x.ContactId).Select(c=>c.Name).SingleAsync();
            var docs=await db.LicenseLookupDocuments.Where(d=>d.LookupId==id).OrderByDescending(d=>d.Id).Select(d=>new{d.Id,d.Kind,d.CreatedAt}).ToListAsync();
            var admin=IsAdmin(u);
            var history=await db.AuditLogs.Where(a=>a.Entity=="LicenseLookup"&&a.RecordId==id.ToString()).OrderByDescending(a=>a.Id).Select(a=>new{a.Action,a.At,actor=db.Users.Where(z=>z.Id==a.ActorId).Select(z=>z.DisplayName).FirstOrDefault(),detail=admin?a.Detail:""}).Take(60).ToListAsync();
            var protect=Protector(dp);
            return Results.Ok(new{x.Id,x.ContactId,name,x.Last4,x.Scope,x.State,x.Attempt,x.PreviousId,x.BatchId,x.CreatedAt,x.SentAt,x.ResultAt,x.ResultKind,
                result=x.ProtectedResult==""?"":protect.Unprotect(x.ProtectedResult),
                retryReason=x.ProtectedRetryReason==""?"":protect.Unprotect(x.ProtectedRetryReason),
                x.CustomerFee,partnerFee=admin?x.PartnerFee:null,x.CustomerReceived,x.CustomerRefunded,partnerPaid=admin?x.PartnerPaid:0,x.RefundIfNotFound,x.Version,docs,history});
        });
        g.MapGet("/legacy-check",async(int contactId,AppDb db,ClaimsPrincipal u)=>{
            if(!await VisibleContacts(db,u).AnyAsync(x=>x.Id==contactId))return Results.NotFound();
            var count=await ExistingLookupServices(db,contactId).CountAsync();
            return Results.Ok(new{count});
        });
        g.MapPost("/ocr",async(LookupImage input,IConfiguration cfg,CancellationToken ct)=>Results.Ok(await Ocr(Image(input.Image),cfg,ct)))
            .RequireRateLimiting("license-lookup-ocr");
        g.MapPost("",async(LookupCreate input,AppDb db,ClaimsPrincipal u,IDataProtectionProvider dp)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            Need(await VisibleContacts(db,u).AnyAsync(c=>c.Id==input.ContactId),"Không có quyền sử dụng hồ sơ Khách này.");
            Need(input.Confirmed&&input.Consent,"Cần đối chiếu CCCD và xác nhận khách đồng ý sử dụng hồ sơ cho mục đích tra cứu.");
            var cccd=Cccd(input.Cccd);var scope=Choice(input.Scope,LookupScopes);
            var fingerprint=await LicenseLookupPrivacy.Fingerprint(db,dp,cccd);
            var all=await db.LicenseLookups.Where(x=>x.Fingerprint==fingerprint).OrderByDescending(x=>x.Id).ToListAsync();
            if(await db.LicenseLookups.AnyAsync(x=>x.ContactId==input.ContactId&&x.Fingerprint!=fingerprint&&x.State!="Cancelled"))
                throw new ConflictException("Số CCCD khác hồ sơ tra cứu trước của khách. Nhờ quản trị đối chiếu, không tạo thêm yêu cầu.");
            var active=all.Where(x=>x.State!="Cancelled").ToList();
            // Never silently merge two Contact IDs, even if their CCCD matches.
            if(active.Any(x=>x.ContactId!=input.ContactId))
                throw new ConflictException("CCCD đã có hồ sơ tra cứu ở hồ sơ Khách khác. Nhờ quản trị viên đối chiếu; không tạo thêm hoặc gửi lại.");
            var overlap=active.Where(x=>x.Scope==scope||x.Scope=="Toàn bộ GPLX"||scope=="Toàn bộ GPLX").ToList();
            var latest=overlap.FirstOrDefault();
            if(latest!=null && !input.RetryId.HasValue) {if(!IsAdmin(u)&&latest.CreatedBy!=Actor(u))throw new ConflictException("Đã có hồ sơ tra cứu của nhân viên khác; nhờ quản trị đối chiếu, không gửi lại.");await tx.CommitAsync();return Results.Ok(new{id=latest.Id,code=LookupCode(latest.Id),duplicate=true,state=latest.State});}
            if(latest==null&&await ExistingLookupServices(db,input.ContactId).AnyAsync())
                Need(input.LegacyReviewed,"Khách có lịch sử dịch vụ Tra cứu GPLX. Xác nhận đã đối chiếu kết quả cũ và thực sự cần tạo yêu cầu mới.");
            string reason="";int? previous=null;
            if(input.RetryId.HasValue)
            {
                Need(IsAdmin(u),"Chỉ quản trị được duyệt yêu cầu tra lại.");
                Need(latest!=null&&latest.Id==input.RetryId&&LookupTerminal(latest)&&!overlap.Any(x=>!LookupTerminal(x)),
                    "Không được tra lại khi hồ sơ chưa có kết quả hoặc đã có yêu cầu mới.");
                reason=Required(input.RetryReason,500);previous=latest!.Id;
                Need(input.PartnerFee.HasValue,"Xác nhận giá gốc phát sinh cho lượt tra lại.");
            }
            var protect=Protector(dp);
            var row=new LicenseLookup{ContactId=input.ContactId,Fingerprint=fingerprint,Last4=cccd[^4..],
                Scope=scope,Attempt=all.Where(x=>x.Scope==scope).Select(x=>x.Attempt).DefaultIfEmpty(0).Max()+1,PreviousId=previous,
                ProtectedRetryReason=reason==""?"":protect.Protect(reason),CreatedBy=Actor(u),CreatedAt=Now,Version=Guid.NewGuid(),
                CustomerFee=Fee(input.CustomerFee),PartnerFee=IsAdmin(u)?Fee(input.PartnerFee):null,RefundIfNotFound=input.RefundIfNotFound};
            db.LicenseLookups.Add(row);await db.SaveChangesAsync();
            Audit(db,Actor(u),previous.HasValue?"LookupRetryApproved":"LookupCreatedConsentConfirmed","LicenseLookup",row.Id);
            if(input.LegacyReviewed)Audit(db,Actor(u),"LookupOldServiceReviewed","LicenseLookup",row.Id);
            await db.SaveChangesAsync();await tx.CommitAsync();
            return Results.Ok(new{id=row.Id,code=LookupCode(row.Id),duplicate=false,state=row.State});
        });
        g.MapPost("/{id:int}/documents",async(int id,LookupUpload input,AppDb db,ClaimsPrincipal u,IDataProtectionProvider dp)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var x=await LookupFind(db,u,id);if(x==null)return Results.NotFound();
            Version(x.Version,input.Version);var kind=Choice(input.Kind,["Front","Back","Result"]);
            Need(kind=="Result"? (IsAdmin(u)&&(x.State is "Sent" or "Found" or "NotFound")) : x.State is "Draft" or "Ready",
                "Không được thay ảnh CCCD sau khi đã gom lô; ảnh kết quả chỉ quản trị ghi nhận sau khi gửi.");
            Need(await db.LicenseLookupDocuments.CountAsync(d=>d.LookupId==id)<12,"Đã đạt giới hạn 12 ảnh cho hồ sơ này.");
            var content=Image(input.Image);
            // Two exact copies of one side cannot count as two different sides.
            if(kind is "Front" or "Back"){
                var opposite=kind=="Front"?"Back":"Front";
                var other=await db.LicenseLookupDocuments.Where(d=>d.LookupId==id&&d.Kind==opposite).OrderByDescending(d=>d.Id).FirstOrDefaultAsync();
                if(other!=null)Need(!Protector(dp).Unprotect(other.ProtectedBytes).AsSpan().SequenceEqual(content),"Hai mặt CCCD không được dùng cùng một ảnh.");
            }
            var same=await db.LicenseLookupDocuments.Where(d=>d.LookupId==id&&d.Kind==kind).OrderByDescending(d=>d.Id).FirstOrDefaultAsync();
            if(same!=null&&Protector(dp).Unprotect(same.ProtectedBytes).AsSpan().SequenceEqual(content))
                return Results.Ok(new{x.Version,x.State,documentId=same.Id});
            var doc=new LicenseLookupDocument{LookupId=id,Kind=kind,ProtectedBytes=Protector(dp).Protect(content),CreatedBy=Actor(u),CreatedAt=Now};
            db.LicenseLookupDocuments.Add(doc);await db.SaveChangesAsync();
            if(x.State=="Draft" && await db.LicenseLookupDocuments.AnyAsync(d=>d.LookupId==id&&d.Kind=="Front") &&
                await db.LicenseLookupDocuments.AnyAsync(d=>d.LookupId==id&&d.Kind=="Back"))x.State="Ready";
            TouchLookup(db,x,u,"LookupDocumentAdded");await db.SaveChangesAsync();await tx.CommitAsync();
            return Results.Ok(new{x.Version,x.State,documentId=doc.Id});
        });
        g.MapGet("/{id:int}/documents/{docId:int}",async(int id,int docId,AppDb db,ClaimsPrincipal u,IDataProtectionProvider dp)=>{
            var x=await LookupFind(db,u,id);if(x==null)return Results.NotFound();
            var doc=await db.LicenseLookupDocuments.SingleOrDefaultAsync(d=>d.Id==docId&&d.LookupId==id);if(doc==null)return Results.NotFound();
            var bytes=Protector(dp).Unprotect(doc.ProtectedBytes);
            Audit(db,Actor(u),"LookupDocumentOpened","LicenseLookup",id);await db.SaveChangesAsync();
            return Results.File(bytes,"image/jpeg",$"{LookupCode(id)}-{doc.Kind}-{doc.Id}.jpg");
        });
        g.MapGet("/batches",async(AppDb db,IDataProtectionProvider dp)=>{
            var rows=await db.LicenseLookupBatches.OrderByDescending(b=>b.Id).Take(100).Select(b=>new{b.Id,b.Partner,b.CreatedAt,b.SentAt,b.CancelledAt,
                count=b.MemberCount,returned=db.LicenseLookups.Count(x=>x.BatchId==b.Id&&x.ResultAt!=null),
                awaitingConfirmation=db.LicenseLookups.Any(x=>x.BatchId==b.Id&&x.State=="Exported"),
                exportCount=db.AuditLogs.Count(a=>a.Entity=="LicenseLookupBatch"&&a.RecordId==b.Id.ToString()&&a.Action=="LookupBatchExported"),
                receipt=db.AuditLogs.Where(a=>a.Entity=="LicenseLookupBatch"&&a.RecordId==b.Id.ToString()&&a.Action=="LookupBatchSentConfirmed").OrderByDescending(a=>a.Id).Select(a=>a.Detail).FirstOrDefault(),
                partnerFee=db.LicenseLookups.Where(x=>x.BatchId==b.Id).Sum(x=>x.PartnerFee??0),customerFee=db.LicenseLookups.Where(x=>x.BatchId==b.Id).Sum(x=>x.CustomerFee??0)}).ToListAsync();
            return Results.Ok(rows.Select(b=>new{b.Id,b.Partner,b.CreatedAt,b.SentAt,b.CancelledAt,b.count,b.returned,b.awaitingConfirmation,b.exportCount,b.partnerFee,b.customerFee,
                receipt=string.IsNullOrEmpty(b.receipt)?null:Protector(dp).Unprotect(b.receipt)}));
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        g.MapPost("/batches",async(LookupBatchInput input,AppDb db,ClaimsPrincipal u)=>{
            Need(input.OperationId!=Guid.Empty,"Thiếu mã thao tác.");
            var ids=(input.Ids??[]).Distinct().Order().ToArray();Need(ids.Length is >0 and <=20,"Mỗi lô từ 1 đến 20 hồ sơ.");
            var partner=Required(input.Partner,120);
            await using var tx=await db.Database.BeginTransactionAsync();
            var old=await db.LicenseLookupBatches.SingleOrDefaultAsync(b=>b.OperationId==input.OperationId);
            if(old!=null) {
                Need(old.Partner==partner&&old.MemberIds==string.Join(",",ids),"Mã thao tác đã dùng cho một lô khác.");
                return Results.Ok(new{id=old.Id,duplicate=true});
            }
            var rows=await db.LicenseLookups.Where(x=>ids.Contains(x.Id)).ToListAsync();
            if(rows.Count!=ids.Length||rows.Any(x=>x.State!="Ready"||x.BatchId!=null))
                throw new ConflictException("Có hồ sơ chưa đủ ảnh hoặc đã được gom lô. Tải lại, không gửi trùng.");
            Need(rows.All(x=>x.PartnerFee.HasValue&&x.CustomerFee.HasValue),"Cần chốt phí khách và giá gốc (0 nếu miễn phí) trước khi gom lô.");
            var batch=new LicenseLookupBatch{OperationId=input.OperationId,Partner=partner,CreatedBy=Actor(u),CreatedAt=Now,MemberCount=ids.Length,MemberIds=string.Join(",",ids)};
            db.LicenseLookupBatches.Add(batch);await db.SaveChangesAsync();
            foreach(var x in rows){x.BatchId=batch.Id;x.State="Prepared";TouchLookup(db,x,u,"LookupBatchPrepared");}
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{id=batch.Id,duplicate=false});
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        g.MapPost("/batches/{id:int}/sent",async(int id,LookupHandoff input,AppDb db,ClaimsPrincipal u,IDataProtectionProvider dp)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var b=await db.LicenseLookupBatches.FindAsync(id);if(b==null)return Results.NotFound();
            Need(!b.CancelledAt.HasValue,"Lô đã hủy, không gửi.");
            if(b.SentAt.HasValue)return Results.Ok(new{b.Id,duplicate=true,b.SentAt});
            var rows=await db.LicenseLookups.Where(x=>x.BatchId==id).ToListAsync();
            Need(rows.Count==b.MemberCount&&rows.All(x=>x.State=="Exported"),"Phải xuất lô một lần và giữ trạng thái chờ đối chiếu trước khi xác nhận gửi.");
            var evidence=Required(input.Evidence,250);
            db.AuditLogs.Add(new AuditLog{ActorId=Actor(u),Action="LookupBatchSentConfirmed",Entity="LicenseLookupBatch",RecordId=id.ToString(),Detail=Protector(dp).Protect(evidence)});
            b.SentAt=Now;foreach(var x in rows){x.SentAt=b.SentAt;x.State="Sent";TouchLookup(db,x,u,"LookupSentConfirmed");}
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{b.Id,duplicate=false,b.SentAt});
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        g.MapPost("/batches/{id:int}/cancel",async(int id,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var b=await db.LicenseLookupBatches.FindAsync(id);if(b==null)return Results.NotFound();
            Need(!b.SentAt.HasValue,"Không hủy lô đã gửi.");
            Need(!await db.AuditLogs.AnyAsync(a=>a.Entity=="LicenseLookupBatch"&&a.RecordId==id.ToString()&&a.Action=="LookupBatchExported"),"Lô từng xuất ảnh, không hủy hoặc gom lại. Đối chiếu mã lô với đối tác; nếu chưa nhận, cho phép xuất lại đúng lô này.");
            if(b.CancelledAt.HasValue)return Results.Ok(new{b.Id,duplicate=true});
            var rows=await db.LicenseLookups.Where(x=>x.BatchId==id).ToListAsync();
            Need(rows.Count==b.MemberCount&&rows.All(x=>x.State=="Prepared"),"Lô không hợp lệ.");
            b.CancelledAt=Now;
            foreach(var x in rows){
                TouchLookup(db,x,u,"LookupUnsentBatchCancelled");
                x.BatchId=null;x.State="Ready";
            }
            Audit(db,Actor(u),"LookupUnsentBatchCancelled","LicenseLookupBatch",id);
            await db.SaveChangesAsync();await tx.CommitAsync();
            return Results.Ok(new{b.Id,duplicate=false});
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        g.MapPost("/batches/{id:int}/download",async(int id,AppDb db,ClaimsPrincipal u,IDataProtectionProvider dp)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var b=await db.LicenseLookupBatches.FindAsync(id);if(b==null)return Results.NotFound();
            // No repeated export after actual sending; use the individually authorized record to review past images.
            Need(!b.SentAt.HasValue&&!b.CancelledAt.HasValue,"Lô đã gửi hoặc hủy. Không tải lại lô để tránh gửi trùng.");
            var rows=await db.LicenseLookups.Where(x=>x.BatchId==id&&x.State=="Prepared").OrderBy(x=>x.Id).ToListAsync();
            Need(rows.Count==b.MemberCount&&rows.Count is >0 and <=20,"Lô đã xuất hoặc đang chờ đối chiếu. Không xuất lại cho đến khi đối tác xác nhận chưa nhận.");
            using var stream=new MemoryStream();
            using(var archive=new ZipArchive(stream,ZipArchiveMode.Create,true)){
                foreach(var x in rows)foreach(var kind in new[]{"Front","Back"}){
                    var doc=await db.LicenseLookupDocuments.Where(d=>d.LookupId==x.Id&&d.Kind==kind).OrderByDescending(d=>d.Id).FirstOrDefaultAsync();
                    Need(doc!=null,"Thiếu ảnh của lô. Không xuất hồ sơ thiếu.");
                    using var dest=archive.CreateEntry(LookupCode(x.Id)+"-"+kind+".jpg",CompressionLevel.NoCompression).Open();
                    await dest.WriteAsync(Protector(dp).Unprotect(doc!.ProtectedBytes));
                }
            }
            // Commit the hold before returning the ZIP. A broken HTTP stream or closed browser is uncertain delivery, never Prepared.
            foreach(var x in rows){x.State="Exported";TouchLookup(db,x,u,"LookupBatchExported");}
            Audit(db,Actor(u),"LookupBatchExported","LicenseLookupBatch",id);
            await db.SaveChangesAsync();await tx.CommitAsync();
            return Results.File(stream.ToArray(),"application/zip",$"LO-TC-{id:D6}.zip");
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        g.MapPost("/batches/{id:int}/not-received",async(int id,LookupHandoff input,AppDb db,ClaimsPrincipal u,IDataProtectionProvider dp)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var b=await db.LicenseLookupBatches.FindAsync(id);if(b==null)return Results.NotFound();
            Need(!b.SentAt.HasValue&&!b.CancelledAt.HasValue,"Lô đã gửi hoặc hủy.");
            var rows=await db.LicenseLookups.Where(x=>x.BatchId==id).ToListAsync();
            Need(rows.Count==b.MemberCount&&rows.All(x=>x.State=="Exported"),"Chỉ mở lại lô đang chờ đối chiếu.");
            var evidence=Required(input.Evidence,250);
            // The operator must explicitly attest the partner checked this exact LO-TC code and did not receive it.
            db.AuditLogs.Add(new AuditLog{ActorId=Actor(u),Action="LookupBatchConfirmedNotReceived",Entity="LicenseLookupBatch",RecordId=id.ToString(),Detail=Protector(dp).Protect(evidence)});
            foreach(var x in rows){x.State="Prepared";TouchLookup(db,x,u,"LookupBatchReopenedSameCode");}
            await db.SaveChangesAsync();await tx.CommitAsync();
            return Results.Ok(new{b.Id,code=$"LO-TC-{id:D6}"});
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        g.MapPost("/{id:int}/result",async(int id,LookupResult input,AppDb db,ClaimsPrincipal u,IDataProtectionProvider dp)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var x=await LookupFind(db,u,id);if(x==null)return Results.NotFound();
            Version(x.Version,input.Version);Need(x.State=="Sent","Chỉ ghi kết quả lần đầu khi đã gửi tra cứu.");
            x.ResultKind=Choice(input.Kind,["Found","NotFound"]);x.State=x.ResultKind;
            x.ProtectedResult=Protector(dp).Protect(Required(input.Result,3000));x.ResultAt=Now;
            TouchLookup(db,x,u,"LookupResultRecorded");await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{x.Version,x.State});
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        g.MapPost("/{id:int}/finance",async(int id,LookupFee input,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var x=await LookupFind(db,u,id);if(x==null)return Results.NotFound();
            Version(x.Version,input.Version);Need(x.State!="Completed","Hồ sơ đã hoàn tất.");
            if(x.BatchId==null){x.CustomerFee=Fee(input.CustomerFee);x.PartnerFee=Fee(input.PartnerFee);x.RefundIfNotFound=input.RefundIfNotFound;}
            else Need(x.CustomerFee==input.CustomerFee&&x.PartnerFee==input.PartnerFee&&x.RefundIfNotFound==input.RefundIfNotFound,"Không sửa mức phí đã gom lô.");
            var received=Money(input.CustomerReceived);var refunded=Money(input.CustomerRefunded);var paid=Money(input.PartnerPaid);
            Need(received>=x.CustomerReceived&&refunded>=x.CustomerRefunded&&paid>=x.PartnerPaid,"Sổ theo dõi chỉ nhập tổng đã thực hiện, không giảm số cũ.");
            Need(received<=(x.CustomerFee??0)&&refunded<=received&&paid<=(x.PartnerFee??0),"Khoản theo dõi vượt phí đã xác nhận.");
            Need(refunded==x.CustomerRefunded||x.ResultKind=="NotFound","Chỉ nhập hoàn phí khi đã có kết quả không tìm thấy.");
            Need(paid==x.PartnerPaid||x.SentAt.HasValue,"Chưa gửi tra cứu.");
            x.CustomerReceived=received;x.CustomerRefunded=refunded;x.PartnerPaid=paid;
            TouchLookup(db,x,u,"LookupFinanceReconciled");await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{x.Version});
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        g.MapPost("/{id:int}/cancel-draft",async(int id,LookupCancel input,AppDb db,ClaimsPrincipal u,IDataProtectionProvider dp)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var x=await LookupFind(db,u,id);if(x==null)return Results.NotFound();
            Version(x.Version,input.Version);
            Need((x.State is "Draft" or "Ready")&&x.BatchId==null&&x.SentAt==null&&x.CustomerReceived==0&&x.CustomerRefunded==0&&x.PartnerPaid==0,
                "Chỉ hủy hồ sơ chưa gửi, chưa gom lô và chưa phát sinh tiền.");
            x.State="Cancelled";
            x.ProtectedResult=Protector(dp).Protect(Required(input.Reason,500));
            TouchLookup(db,x,u,"LookupDraftCancelled");await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{x.Version,x.State});
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        g.MapPost("/{id:int}/complete",async(int id,LookupVersion input,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var x=await LookupFind(db,u,id);if(x==null)return Results.NotFound();
            Version(x.Version,input.Version);Need(x.State is "Found" or "NotFound","Chưa có kết quả.");
            Need(x.ResultKind!="NotFound"||!x.RefundIfNotFound||x.CustomerRefunded==x.CustomerReceived,"Còn khoản hoàn phí khách.");
            Need(x.PartnerPaid==(x.PartnerFee??0),"Còn phí đối tác chưa đối soát.");
            Need(x.ResultKind!="Found"||x.CustomerReceived==(x.CustomerFee??0),"Còn phí khách chưa đối soát.");
            x.State="Completed";TouchLookup(db,x,u,"LookupCompleted");
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{x.Version,x.State});
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin));
    }
}
