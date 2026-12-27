using System.Security.Claims;
using System.Security.Cryptography;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal record IdentityBinding(int ContactId,int ChannelId,string ExternalUserId,string Evidence);
internal record ChannelInput(string ChannelExternalId,string Username,string DisplayName);
internal record SwitchInput(bool Enabled);
internal record ChannelEditInput(string Username,string DisplayName);
internal record ClientInput(int ChannelId,string Name,string[] Scopes,int Days);
internal record DirectConnectInput(string UniqueId);
internal record DirectDisconnectInput(string? UniqueId);
internal record LiveImportInput(int ClientChannelId,string ExternalRoomId,DateTime StartedAt,EventInput[] Events);
internal static class LiveCenter
{
    private static string Rotate(IntegrationClient client)
    {
        var secret=Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        client.KeyHash=LiveIntake.Hash(secret);
        return client.Id+"."+secret;
    }
    internal static void MapLiveCenter(this WebApplication app)
    {
        app.MapPostLiveAssessmentViews();
        var admin=app.MapGroup("/api").RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        admin.MapLiveQuarantine();
        admin.MapGet("/integrations/connector-kit", ConnectorKit.Download);
        admin.MapGet("/integrations/status",async (AppDb db)=>Results.Ok(new {
            mode=LiveIntake.Sandbox(app.Configuration,app.Environment)?"Sandbox":LiveIntake.Open(app.Configuration,app.Environment)?"ApprovedImport":"Disabled",
            eulerReceiptEnabled=EulerLiveReceipt.Enabled(app.Configuration),
            eulerAlertManage=app.Configuration.GetValue<bool>("EulerAlerts:Manage"),
            eulerAutoEnabled=EulerLiveReceipt.Enabled(app.Configuration) && app.Configuration.GetValue<bool>("EulerWebhook:AutoConnect"),
            sendingEnabled=false, pending=await db.LiveInteractions.CountAsync(x=>x.State=="Pending"),
            failed=await db.LiveInteractions.CountAsync(x=>x.State=="DeadLetter"),
            clients=await db.IntegrationClients.Where(x=>db.LiveChannels.Any(c=>c.Id==x.LiveChannelId && c.ArchivedAt==null)).OrderByDescending(x=>x.CreatedAt).Take(100).Select(x=>new {x.Id,x.Name,x.LiveChannelId,x.Scopes,x.Enabled,x.CreatedAt,x.LastUsedAt,x.ExpiresAt}).ToListAsync() }));
        admin.MapPost("/integrations/clients",async(ClientInput input,AppDb db,ClaimsPrincipal user)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            Need(await db.LiveChannels.AnyAsync(x=>x.Id==input.ChannelId && x.ArchivedAt==null),"Chọn kênh đã đăng ký.");
            Need(input.Days is >0 and <=365 && input.Scopes is { Length: >0 and <=3 },"Scope hoặc thời hạn không hợp lệ.");
            var scopes=input.Scopes.Select(x=>Choice(x,[LiveIntake.LiveScope,LiveIntake.MessageScope,LiveIntake.StatusScope])).Distinct();
            var client=new IntegrationClient {Id=Guid.NewGuid().ToString("N"),LiveChannelId=input.ChannelId,Name=Required(input.Name,120),
                Scopes=string.Join(" ",scopes),ExpiresAt=DateTime.UtcNow.AddDays(input.Days)};
            var token=Rotate(client); db.IntegrationClients.Add(client); Audit(db,UserId(user),"Issue","IntegrationClient",client.Id);
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new {client.Id,token});
        });
        admin.MapPost("/integrations/clients/{id}/{action}",async(string id,string action,AppDb db,ClaimsPrincipal user)=>{
            var client=await db.IntegrationClients.SingleOrDefaultAsync(x=>x.Id==id && db.LiveChannels.Any(c=>c.Id==x.LiveChannelId && c.ArchivedAt==null)); if(client==null)return Results.NotFound();
            string? token=null;
            if(action=="revoke")client.Enabled=false;
            else if(action=="rotate" && client.Enabled && client.ExpiresAt>DateTime.UtcNow)token=Rotate(client);
            else return Results.BadRequest();
            Audit(db,UserId(user),action,"IntegrationClient",id); await db.SaveChangesAsync();return Results.Ok(new {token});
        });
        admin.MapPost("/live/identities",async(IdentityBinding input,AppDb db,ClaimsPrincipal u)=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            if(!await db.Contacts.AnyAsync(x=>x.Id==input.ContactId) || !await db.LiveChannels.AnyAsync(c=>c.Id==input.ChannelId))return Results.NotFound();
            var ext=Required(input.ExternalUserId,160);Need(LiveIntake.NumericUserId(ext),"Cần TikTok user ID số, không nhập username.");var scope="global/user-id";var evidence=Required(input.Evidence,500);
            if(await db.SocialIdentities.AnyAsync(x=>x.Provider=="TikTokLIVE" && x.ExternalUserId==ext && x.ContactId!=input.ContactId))
                return Results.Conflict();
            var known=await db.SocialIdentities.SingleOrDefaultAsync(x=>x.Provider=="TikTokLIVE" && x.IdScope==scope && x.ExternalUserId==ext);
            if(known!=null)return known.ContactId==input.ContactId?Results.Ok(new{known.Id}):Results.Conflict();
            var identity=new SocialIdentity{Provider="TikTokLIVE",IdScope=scope,ExternalUserId=ext,ContactId=input.ContactId,
                FirstSeenAt=DateTime.UtcNow,LastSeenAt=DateTime.MinValue,VerificationEvidence=evidence};
            db.SocialIdentities.Add(identity);Audit(db,UserId(u),"VerifyLiveIdentity","Contact",input.ContactId);
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{identity.Id});
        });
        admin.MapGet("/live/channels",async(AppDb db,EulerChannelPolicy policy,EulerManagedAlerts alerts)=>{
            var rows=await db.LiveChannels.AsNoTracking().Where(x=>x.ArchivedAt==null).OrderBy(x=>x.Id)
                .Select(x=>new {x.Id,x.DisplayName,x.Username,x.ChannelExternalId,x.Enabled,x.LastReceivedAt}).ToListAsync();
            return rows.Select(x=>new {x.Id,x.DisplayName,x.Username,x.ChannelExternalId,x.Enabled,x.LastReceivedAt,
                eulerAuto=policy.Has(x.Id,x.Username),eulerPolicyAvailable=policy.Available,eulerAlert=alerts.Status(x.Id)});
        });
        admin.MapPost("/live/channels",async(ChannelInput input,AppDb db,ClaimsPrincipal user,EulerChannelPolicy policy,
            EulerLiveLifecycle lifecycle,EulerManagedAlerts alerts,CancellationToken ct)=>await alerts.ChangeAsync(async()=>{
            var externalId=Required(input.ChannelExternalId,160);
            var username=DirectLiveService.NormalizeHandle(input.Username);
            var savedId=0;
            var local=await lifecycle.AdminChangeAsync(async()=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var channel=await db.LiveChannels.SingleOrDefaultAsync(x=>x.ChannelExternalId==externalId);
            if(channel!=null && channel.ArchivedAt==null)return Results.Conflict();
            var currentId=channel?.Id??0;
            if(await db.LiveChannels.AnyAsync(x=>x.ArchivedAt==null && x.Username.ToLower()==username && x.Id!=currentId,ct))return Results.Conflict(new {error="Username TikTok đã có trong danh sách."});
            var action=channel==null?"Create":"Restore";
            if(channel==null){
                channel=new LiveChannel {ChannelExternalId=externalId};
                db.LiveChannels.Add(channel);
            }
            if(channel.Id!=0){
                if(alerts.HasEntry(channel.Id))return Results.Conflict(new {error="Kênh cũ vẫn có sổ Alert Euler cần kiểm tra."});
                if(!string.Equals(channel.Username,username,StringComparison.OrdinalIgnoreCase) &&
                    await db.LiveSessions.AnyAsync(x=>x.LiveChannelId==channel.Id,ct))
                    return Results.Conflict(new {error="Dùng ID kênh mới nếu đổi sang tài khoản khác; lịch sử cũ được giữ nguyên."});
                policy.Set(channel.Id,null);
            }
            channel.Username=username;
            channel.DisplayName=Required(input.DisplayName,160);
            channel.ArchivedAt=null;
            Audit(db,UserId(user),action,"LiveChannel",externalId);
            await db.SaveChangesAsync(ct);await tx.CommitAsync(ct);
            savedId=channel.Id;
            return Results.Ok(new {channel.Id});
            },ct);
            if(savedId==0 || !alerts.Enabled)return local;
            var result=await alerts.EnsureAsync(savedId,username,ct);
            return Results.Ok(new {id=savedId,eulerAlert=result});
        },ct));

        admin.MapPost("/live/channels/{id:int}/euler-alert",async(int id,AppDb db,EulerManagedAlerts alerts,CancellationToken ct)
            =>await alerts.ChangeAsync(async()=>{
            var channel=await db.LiveChannels.AsNoTracking().SingleOrDefaultAsync(x=>x.Id==id && x.ArchivedAt==null,ct);
            if(channel is null)return Results.NotFound();
            return alerts.Enabled?Results.Ok(await alerts.EnsureAsync(id,channel.Username,ct)):
                Results.Conflict(new {error="Quản lý Alert qua DKHLX đang tắt."});
        },ct));

        admin.MapPut("/live/channels/{id:int}/details",async(int id,ChannelEditInput input,AppDb db,
            EulerChannelPolicy policy,EulerLiveLifecycle lifecycle,DirectLiveService direct,EulerManagedAlerts alerts,ClaimsPrincipal user,CancellationToken ct)
            =>await alerts.ChangeAsync(()=>lifecycle.AdminChangeAsync(async()=>{
            var row=await db.LiveChannels.SingleOrDefaultAsync(x=>x.Id==id && x.ArchivedAt==null,ct);
            if(row is null)return Results.NotFound();
            var handle=DirectLiveService.NormalizeHandle(input.Username);
            if(!string.Equals(row.Username,handle,StringComparison.OrdinalIgnoreCase)){
                if(alerts.HasEntry(id))return Results.Conflict(new {error="Kênh đã gắn Alert Euler. Dùng kênh mới nếu đổi tài khoản; tên hiển thị vẫn sửa được."});
                if(direct.IsCollectingChannel(id) || await db.LiveSessions.AnyAsync(x=>x.LiveChannelId==id,ct) ||
                    await db.IntegrationClients.AnyAsync(x=>x.LiveChannelId==id && x.Enabled,ct) ||
                    await db.SocialIdentities.AnyAsync(x=>x.IdScope=="channel/"+id,ct))
                    return Results.Conflict(new {error="Kênh đã có kết nối, lịch sử hoặc liên kết khách. Chỉ sửa tên hiển thị; muốn dùng tài khoản khác hãy thêm kênh mới."});
                if(await db.LiveChannels.AnyAsync(x=>x.Id!=id && x.ArchivedAt==null &&
                    (x.Username.ToLower()==handle || x.ChannelExternalId.ToLower()==handle),ct))
                    return Results.Conflict(new {error="Username TikTok đã có trong danh sách."});
                policy.Set(id,null);
                row.Username=handle;
            }
            row.DisplayName=Required(input.DisplayName,160);
            Audit(db,UserId(user),"EditLiveChannel","LiveChannel",id);
            await db.SaveChangesAsync(ct);
            return Results.Ok();
        },ct),ct));

        admin.MapPut("/live/channels/{id:int}/euler",async(int id,SwitchInput input,AppDb db,EulerChannelPolicy policy,
            EulerLiveLifecycle lifecycle,DirectLiveService direct,EulerManagedAlerts alerts,ClaimsPrincipal user,CancellationToken ct)
            =>await lifecycle.AdminChangeAsync(async()=>{
            var row=await db.LiveChannels.AsNoTracking().SingleOrDefaultAsync(x=>x.Id==id && x.ArchivedAt==null,ct);
            if(row is null)return Results.NotFound();
            if (input.Enabled)
            {
                Need(EulerLiveReceipt.Enabled(app.Configuration) && app.Configuration.GetValue<bool>("EulerWebhook:AutoConnect"),
                    "Bộ tự kết nối Euler chưa được bật trên máy chủ.");
                Need(row.Enabled,"Hãy bật Cho phép nhận cho kênh trước.");
                Need(!alerts.Enabled || alerts.Status(id).Ready,"Hãy đồng bộ Alert Euler cho kênh trước.");
                Need(EulerLiveLifecycle.ValidHandle(row.Username),"Username TikTok của kênh chưa hợp lệ.");
                if(await db.LiveChannels.AnyAsync(x=>x.Id!=id && x.ArchivedAt==null && x.Enabled &&
                    x.Username.ToLower()==row.Username.ToLower(),ct))
                    return Results.Conflict(new {error="Có hai kênh trùng username. Hãy xử lý trước."});
            }
            policy.Set(id,input.Enabled?row.Username:null);
            if(!input.Enabled)await direct.StopAutomaticChannelAsync(id,row.Username,ct);
            Audit(db,UserId(user),input.Enabled?"EnableEulerAuto":"DisableEulerAuto","LiveChannel",id);
            await db.SaveChangesAsync(ct);
            return Results.Ok();
        },ct));

        admin.MapPut("/live/channels/{id:int}",async(int id,SwitchInput input,AppDb db,DirectLiveService direct,ClaimsPrincipal user,
            EulerLiveLifecycle lifecycle,CancellationToken ct)=>await lifecycle.AdminChangeAsync(async()=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var c=await db.LiveChannels.SingleOrDefaultAsync(x=>x.Id==id && x.ArchivedAt==null);
            if(c==null)return Results.NotFound();c.Enabled=input.Enabled;
            if(!input.Enabled)await direct.DisconnectAsync(c.Username);
            Audit(db,UserId(user),input.Enabled?"StartIntake":"StopIntake","LiveChannel",id);
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();
        },ct));
        admin.MapDelete("/live/channels/{id:int}",async(int id,AppDb db,DirectLiveService direct,ClaimsPrincipal user,
            EulerChannelPolicy policy,EulerLiveLifecycle lifecycle,EulerManagedAlerts alerts,CancellationToken ct)=>await alerts.ChangeAsync(async()=>{
            var snapshot=await db.LiveChannels.AsNoTracking().SingleOrDefaultAsync(x=>x.Id==id,ct);
            if(snapshot==null)return Results.NotFound();
            if(snapshot.ArchivedAt!=null){alerts.Forget(id);return Results.NoContent();}
            await alerts.RemoveAsync(id,snapshot.Username,ct);
            return await lifecycle.AdminChangeAsync(async()=>{
            await using var tx=await db.Database.BeginTransactionAsync();
            var channel=await db.LiveChannels.FindAsync(id);
            if(channel==null)return Results.NotFound();
            if(channel.ArchivedAt!=null)return Results.NoContent();
            policy.Set(id,null);
            await direct.RemoveChannelAsync(id);
            channel.Enabled=false;
            channel.ArchivedAt=DateTime.UtcNow;
            await db.IntegrationClients.Where(x=>x.LiveChannelId==id && x.Enabled)
                .ExecuteUpdateAsync(set=>set.SetProperty(x=>x.Enabled,false));
            Audit(db,UserId(user),"ArchiveConnection","LiveChannel",id);
            await db.SaveChangesAsync();await tx.CommitAsync();
            alerts.Forget(id);
            return Results.NoContent();
            },ct);
        },ct));
        admin.MapGet("/live/direct-status",(DirectLiveService direct)=>Results.Ok(direct.GetSnapshot()));
        admin.MapPost("/live/connect",async(DirectConnectInput input,AppDb db,DirectLiveService direct,ClaimsPrincipal user)=>{
            if(!LiveIntake.Open(app.Configuration,app.Environment))
                return Results.Json(new { error = "Chức năng thu thập TikTok LIVE đang tắt (Live:Mode chưa bật Sandbox hoặc ApprovedImport)." }, statusCode: 503);
            var handle=DirectLiveService.NormalizeHandle(input.UniqueId);
            await using var tx=await db.Database.BeginTransactionAsync();
            var channel=await db.LiveChannels.Where(x=>x.Username.ToLower()==handle)
                .OrderBy(x=>x.ArchivedAt!=null).ThenBy(x=>x.Id).FirstOrDefaultAsync();
            if(channel==null){
                channel=new LiveChannel {ChannelExternalId=handle,Username=handle,DisplayName="@"+handle,Enabled=true};
                db.LiveChannels.Add(channel);
                await db.SaveChangesAsync();
                Audit(db,UserId(user),"Create","LiveChannel",channel.ChannelExternalId);
            }else{
                if(channel.ArchivedAt!=null)Audit(db,UserId(user),"Restore","LiveChannel",channel.Id);
                channel.ArchivedAt=null;
                channel.Enabled=true;
            }
            var clientId="direct/"+channel.Id;
            if(await db.IntegrationClients.FindAsync(clientId)==null){
                db.IntegrationClients.Add(new IntegrationClient {Id=clientId,LiveChannelId=channel.Id,Name="Kết nối trực tiếp TikTok LIVE",Enabled=false,ExpiresAt=DateTime.UtcNow});
            }
            Audit(db,UserId(user),"DirectConnect","LiveChannel",channel.Id);
            await db.SaveChangesAsync();
            DirectChannelState state;
            try { state=await direct.ConnectAsync(channel.Id,handle); }
            finally { await tx.CommitAsync(); }
            return Results.Ok(new { channelId=channel.Id, uniqueId=state.UniqueId, status=state.Status, roomId=state.RoomId });
        });
        admin.MapPost("/live/disconnect",async(DirectDisconnectInput? input,AppDb db,DirectLiveService direct,ClaimsPrincipal user)=>{
            await direct.DisconnectAsync(input?.UniqueId);
            Audit(db,UserId(user),"DirectDisconnect","LiveChannel",input?.UniqueId ?? "all");
            await db.SaveChangesAsync();
            return Results.Ok(new { status="idle" });
        });
        admin.MapPost("/live/import",async(LiveImportInput input,AppDb db,ClaimsPrincipal user)=>{
            if(!LiveIntake.Open(app.Configuration,app.Environment))return Results.StatusCode(503);
            await using var tx=await db.Database.BeginTransactionAsync();
            var ch=await db.LiveChannels.SingleOrDefaultAsync(x=>x.Id==input.ClientChannelId && x.Enabled && x.ArchivedAt==null);
            if(ch==null)return Results.NotFound();
            var internalId="import/"+ch.Id;
            var client=await db.IntegrationClients.FindAsync(internalId);
            if(client==null){
                client=new IntegrationClient {Id=internalId,LiveChannelId=ch.Id,Name="Nhập tệp nội bộ",Enabled=false,ExpiresAt=DateTime.UtcNow};
                db.IntegrationClients.Add(client);
            }
            var room=Required(input.ExternalRoomId,160);var start=LiveIntake.EventTime(input.StartedAt);
            var session=await db.LiveSessions.SingleOrDefaultAsync(s=>s.LiveChannelId==ch.Id && s.ExternalRoomId==room);
            if(session==null){session=new LiveSession{LiveChannelId=ch.Id,ExternalRoomId=room,StartedAt=start};db.LiveSessions.Add(session);}
            else if(session.StartedAt!=start)return Results.Conflict();
            await db.SaveChangesAsync();
            var result=await LiveIntake.Enqueue(db,session,client,input.Events,app.Configuration,app.Environment);
            Audit(db,UserId(user),"ImportBatch","LiveSession",session.Id);await db.SaveChangesAsync();await tx.CommitAsync();
            return Results.Ok(new {session.Id,result});
        });
        admin.MapGet("/live/sessions",async(AppDb db,int? page)=>await db.LiveSessions.OrderByDescending(x=>x.StartedAt).ThenByDescending(x=>x.Id)
            .Skip((Math.Clamp(page??1,1,100000)-1)*30).Take(30).Select(s=>new{s.Id,s.LiveChannelId,channelName=db.LiveChannels.Where(c=>c.Id==s.LiveChannelId).Select(c=>c.DisplayName).FirstOrDefault(),s.ExternalRoomId,s.StartedAt,s.EndedAt,
                comments=db.LiveComments.Count(x=>x.LiveSessionId==s.Id),
                contacts=db.LiveInteractions.Where(x=>x.LiveSessionId==s.Id && x.ContactId!=null).Select(x=>x.ContactId).Distinct().Count(),
                newLeads=db.LiveComments.Count(x=>x.LiveSessionId==s.Id && x.CreatedLead)}).ToListAsync());
        admin.MapGet("/live/sessions/{id:int}",async(int id,int? page,AppDb db)=>{
            var s=await db.LiveSessions.FindAsync(id);if(s==null)return Results.NotFound();
            var q=db.LiveInteractions.Where(x=>x.LiveSessionId==id);
            return Results.Ok(new {session=s,postLiveAIEnabled=PostLiveAssessmentViews.Enabled(app.Configuration),replayEnabled=app.Configuration.GetValue<bool>("LIVE_REPLAY_IMPORT_ENABLED"),
                transcriptionEnabled=app.Configuration.GetValue<bool>("TRANSCRIPTION_ENABLED"),
                matchingEnabled=app.Configuration.GetValue<bool>("CONVERSATION_MATCHING_ENABLED"),
                museEnabled=app.Configuration.GetValue<bool>("AI_TAGGING_ENABLED"),
                gaps=await db.LiveGaps.Where(x=>x.LiveSessionId==id).OrderByDescending(x=>x.StartedAt).Take(30).Select(x=>new{x.StartedAt,x.EndedAt}).ToListAsync(),comments=await q.CountAsync(x=>x.Kind=="Comment"),eventCounts=await q.GroupBy(x=>x.Kind).Select(g=>new{kind=g.Key,count=g.Count()}).ToListAsync(),pending=await q.CountAsync(x=>x.State=="Pending"),
                failed=await q.CountAsync(x=>x.State=="DeadLetter"),rows=await q.OrderByDescending(x=>x.OccurredAt).ThenByDescending(x=>x.Id)
                .Skip((Math.Clamp(page??1,1,100000)-1)*50).Take(50).Select(x=>new{x.Id,x.OccurredAt,x.Content,x.DisplayName,x.State,x.Reason,x.LeadId,x.Answered,x.Kind,x.ErrorCode,x.ContactId,identityLinked=x.SocialIdentityId!=null}).ToListAsync()});
        });
        admin.MapGet("/live/sessions/{id:int}/leads",async(int id,AppDb db,int? page)=>await db.Leads.Where(l=>db.LiveComments.Any(x=>x.LiveSessionId==id && x.LeadId==l.Id))
            .OrderBy(l=>l.Id).Skip((Math.Clamp(page??1,1,100000)-1)*100).Take(100).Select(l=>new{l.Id,l.Contact.Name,l.Service,l.Score,l.Grade}).ToListAsync());
        admin.MapPost("/live/interactions/{id:long}/{action}",async(long id,string action,AppDb db,ClaimsPrincipal user)=>{
            var ev=await db.LiveInteractions.SingleOrDefaultAsync(x=>x.Id==id);if(ev==null)return Results.NotFound();
            if(action=="answered" && ev.Kind=="Comment")ev.Answered=true;
            else if(action=="retry" && ev.State=="DeadLetter"){ev.State="Pending";ev.NextAttemptAt=DateTime.UtcNow;ev.Attempts=0;}
            else return Results.BadRequest();
            Audit(db,UserId(user),action,"LiveInteraction",id);await db.SaveChangesAsync();return Results.Ok();
        });
        admin.MapGet("/live/analytics",Analytics);
        admin.MapGet("/live/performance",LivePerformance.Read);
    }
    private static async Task<IResult> Analytics(AppDb db,int? channel,int? session,string? service,string? owner)
    {
        var events=from ev in db.LiveInteractions join s in db.LiveSessions on ev.LiveSessionId equals s.Id
            where (!channel.HasValue || s.LiveChannelId==channel) && (!session.HasValue || s.Id==session) select ev;
        if(!string.IsNullOrEmpty(service) || !string.IsNullOrEmpty(owner))
            events=events.Where(x=>db.Leads.Any(l=>l.Id==x.LeadId && (service==null || l.Service==service) && (owner==null || l.OwnerId==owner)));
        var contacts=db.Contacts.Where(c=>events.Any(e=>e.ContactId==c.Id));
        var leads=db.Leads.Where(l=>events.Any(e=>e.LeadId==l.Id));
        var messages=from m in db.Messages join c in db.Conversations on m.ConversationId equals c.Id where leads.Any(l=>l.Id==c.LeadId) select new {m.Direction,m.State,m.PhoneReview,c.ContactId};
        return Results.Ok(new { sessions=await db.LiveSessions.CountAsync(s=>(channel==null || s.LiveChannelId==channel) && (session==null || s.Id==session)),
            comments=await events.CountAsync(x=>x.Kind=="Comment"),uniqueContacts=await contacts.CountAsync(),
            returning=await events.Where(x=>x.ContactId!=null).GroupBy(x=>x.ContactId).CountAsync(g=>g.Select(x=>x.LiveSessionId).Distinct().Count()>1),
            leads=await leads.CountAsync(),newLeads=await events.CountAsync(x=>x.CreatedLead),withPhone=await leads.CountAsync(x=>x.Contact.Phone!=""),withoutPhone=await leads.CountAsync(x=>x.Contact.Phone==""),
            hot=await leads.CountAsync(x=>x.Grade=="Hot" || x.Grade=="ReadyToRegister"),
            permitted=await contacts.CountAsync(x=>db.ContactPermissions.Any(p=>p.ContactId==x.Id && p.State=="Granted" && p.Purpose=="Consultation")),
            replies=await messages.Where(x=>x.Direction=="Inbound").Select(x=>x.ContactId).Distinct().CountAsync(),sent=await messages.CountAsync(x=>x.State=="Delivered"),
            phonesCaptured=await messages.CountAsync(x=>x.PhoneReview=="SelfReported" || x.PhoneReview=="Verified"),
            appointments=await db.Activities.CountAsync(x=>x.Kind=="Appointment" && leads.Any(l=>l.Id==x.LeadId)),
            converted=await db.Enrollments.CountAsync(e=>leads.Any(l=>l.Id==e.LeadId)) });
    }
}
