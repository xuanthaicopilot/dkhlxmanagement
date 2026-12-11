using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using DKHLX.Web.Api;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;
namespace DKHLX.Web.Services;

internal sealed class PostLiveAssessmentWorker(IServiceScopeFactory scopes,IConfiguration cfg,
    ILogger<PostLiveAssessmentWorker> log) : BackgroundService
{
    private static readonly ClaimsPrincipal Actor=new(new ClaimsIdentity([new(ClaimTypes.NameIdentifier,"system/post-live-ai"),new(ClaimTypes.Role,Roles.Admin)],"system"));
    private sealed record Pair(int SessionId,int LeadId);
    private sealed record Checkpoint(string Fingerprint,string Status,int Attempts,string UpdatedAtUtc);
    private static bool LocalModel(string? name) => name is {Length:>0 and <=120} &&
        Regex.IsMatch(name,@"^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$") && !name.Contains("cloud",StringComparison.OrdinalIgnoreCase);
    private int sessionCursor, leadCursor;
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        var raw=cfg["PostLiveAI:StartUtc"];
        if(raw is null || !raw.EndsWith("Z",StringComparison.Ordinal) ||
           !DateTimeOffset.TryParse(raw,CultureInfo.InvariantCulture,DateTimeStyles.AssumeUniversal,out var from) ||
           !LocalModel(cfg["PostLiveAI:Model"]) ||
           cfg.GetValue("PostLiveAI:Port",11434) is <1 or >65535)
        { log.LogWarning("Post-LIVE AI disabled: explicit UTC start boundary, local model and valid port required.");return; }
        while(!ct.IsCancellationRequested)
        {
            try
            {
                using var scope=scopes.CreateScope();
                await Tick(scope.ServiceProvider.GetRequiredService<AppDb>(),from.UtcDateTime,ct);
            }
            catch(OperationCanceledException) when(ct.IsCancellationRequested){return;}
            catch(Exception e){log.LogWarning("Post-LIVE assessment paused ({Code}).",e.GetType().Name);}
            await Task.Delay(TimeSpan.FromSeconds(10),ct);
        }
    }
    internal async Task Tick(AppDb db,DateTime from,CancellationToken ct)
    {
        if(!await IntelligenceSchema.Has(db,"PostLiveAssessmentV1",ct))return;
        // A lead whose last linked comment was reassigned disappears from discovery.
        // Clear its obsolete review payload rather than keeping private quotations on that lead.
        var stamp=DateTime.UtcNow.ToString("O");
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE PostLiveAssessmentV1 AS a SET Status='REVIEW',Reason='STALE_EVIDENCE',Fingerprint='stale',
              ResultJson='null',ScoreJson='null',UpdatedAtUtc={stamp}
            WHERE Reason!='STALE_EVIDENCE' AND NOT EXISTS(SELECT 1 FROM LiveInteractions i
              JOIN LiveSessions s ON s.Id=i.LiveSessionId WHERE i.LiveSessionId=a.SessionId AND i.LeadId=a.LeadId
              AND i.Kind='Comment' AND i.State='Processed' AND i.OccurredAt<=s.EndedAt)
            """,ct);
        var cutoff=DateTime.UtcNow.AddSeconds(-30);
        var pairs=await db.Database.SqlQuery<Pair>($"""
            SELECT DISTINCT i.LiveSessionId SessionId,i.LeadId LeadId FROM LiveInteractions i
            JOIN LiveSessions s ON s.Id=i.LiveSessionId WHERE s.EndedAt>={from} AND s.EndedAt<={cutoff}
            AND i.Kind='Comment' AND i.State='Processed' AND i.LeadId IS NOT NULL AND i.OccurredAt<=s.EndedAt
            AND NOT EXISTS(SELECT 1 FROM LiveInteractions p WHERE p.LiveSessionId=s.Id AND p.State='Pending')
            AND (s.Id>{sessionCursor} OR (s.Id={sessionCursor} AND i.LeadId>{leadCursor}))
            ORDER BY SessionId,LeadId LIMIT 20
            """).ToListAsync(ct);
        int calls=0;
        foreach(var pair in pairs)
        {
            calls+=await Process(db,pair,ct); sessionCursor=pair.SessionId;leadCursor=pair.LeadId;
            if(calls>=2)return;
        }
        if(pairs.Count<20){sessionCursor=0;leadCursor=0;}
    }
    static async Task<PostLiveComment[]> Read(AppDb db,Pair p,CancellationToken ct) =>
        (await db.LiveInteractions.AsNoTracking().Where(x=>x.LiveSessionId==p.SessionId && x.LeadId==p.LeadId && x.Kind=="Comment"
            && x.State=="Processed" && db.LiveSessions.Any(s=>s.Id==p.SessionId && x.OccurredAt<=s.EndedAt))
            .OrderBy(x=>x.OccurredAt).ThenBy(x=>x.Id).Select(x=>new PostLiveComment(x.Id,x.Content,x.OccurredAt,
                db.LiveChannels.Any(c=>db.LiveSessions.Any(s=>s.Id==p.SessionId && s.LiveChannelId==c.Id)
                    && ((x.Username!="" && c.Username!="" && x.Username.ToLower()==c.Username.ToLower())
                        || (x.ExternalUserId!="" && c.ChannelExternalId!="" && x.ExternalUserId==c.ChannelExternalId))))).Take(201).ToListAsync(ct))
            .Select(r=>r with {Text=PostLiveInference.Redact(r.Text)}).ToArray();

    async Task<int> Process(AppDb db,Pair p,CancellationToken ct)
    {
        var policy=await LeadScoreConfiguration.Resolve(db,cfg,ct);
        var model=cfg["PostLiveAI:Model"]!;
        var apply=cfg.GetValue<bool>("PostLiveAI:Apply");
        var lead=await db.Leads.AsNoTracking().Where(l=>l.Id==p.LeadId).Select(l=>new {l.Service,l.Status}).SingleAsync(ct);
        var rows=await Read(db,p,ct);
        string Hash(PostLiveComment[] items)=>Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new {v=1,model,policy.Version,lead,apply,items})));
        var fp=Hash(rows);
        var state=await db.Database.SqlQuery<Checkpoint>($"""
            SELECT Fingerprint,Status,Attempts,UpdatedAtUtc FROM PostLiveAssessmentV1 WHERE SessionId={p.SessionId} AND LeadId={p.LeadId}
            """).SingleOrDefaultAsync(ct);
        int attempts=state?.Fingerprint==fp?state.Attempts:0;
        if(state?.Fingerprint==fp && (state.Status!="RETRY" || DateTimeOffset.Parse(state.UpdatedAtUtc).AddMinutes(Math.Pow(2,attempts))>DateTimeOffset.UtcNow))return 0;
        string status="REVIEW",reason="";
        PostLiveExtraction result=new([]);LeadIntelligenceScores.Score? score=null;
        int calls=0;
        string lease=Guid.NewGuid().ToString("N");
        if(lead.Status is "Lost" or "Converted")reason="CLOSED_LEAD";
        else if(rows.Any(r=>r.Host))reason="VERIFY_SPEAKER";
        else if(rows.Length==0 || rows.Length>200 || rows.Sum(r=>r.Text.Length)>12000)reason="EVIDENCE_LIMIT";
        else
        {
            try
            {
                var now=DateTimeOffset.UtcNow.ToUnixTimeSeconds();
                var day=DateTime.UtcNow.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture);
                int budget=Math.Clamp(cfg.GetValue("PostLiveAI:MaxCallsPerDay",100),0,1000);
                if(budget==0)return 0;
                await using(var claim=await db.Database.BeginTransactionAsync(ct))
                {
                    var locked=await db.Database.ExecuteSqlInterpolatedAsync($"""
                        INSERT INTO PostLiveAILeaseV1(SessionId,LeadId,Token,UntilUnix) VALUES({p.SessionId},{p.LeadId},{lease},{now+120})
                        ON CONFLICT(SessionId,LeadId) DO UPDATE SET Token=excluded.Token,UntilUnix=excluded.UntilUnix
                        WHERE UntilUnix<={now}
                        """,ct);
                    if(locked==0)return 0;
                    // Avoid a redundant request if another worker has just committed after our first read.
                    var existing=await db.Database.SqlQuery<Checkpoint>($"""
                        SELECT Fingerprint,Status,Attempts,UpdatedAtUtc FROM PostLiveAssessmentV1 WHERE SessionId={p.SessionId} AND LeadId={p.LeadId}
                        """).SingleOrDefaultAsync(ct);
                    if(existing!=state)return 0;
                    var reserved=await db.Database.ExecuteSqlInterpolatedAsync($"""
                        INSERT INTO PostLiveAIBudgetV1(DayUtc,Calls) VALUES({day},1)
                        ON CONFLICT(DayUtc) DO UPDATE SET Calls=Calls+1 WHERE Calls<{budget}
                        """,ct);
                    if(reserved==0)return 0;
                    await claim.CommitAsync(ct);
                }
                calls=1;
                var candidate=await PostLiveInference.Extract(model,cfg.GetValue("PostLiveAI:Port",11434),rows,ct);
                if(!PostLiveInference.Valid(candidate,rows))reason="INVALID_EVIDENCE";
                else result=candidate;
            }
            catch(Exception e) when(!ct.IsCancellationRequested && e is HttpRequestException or JsonException or InvalidDataException or KeyNotFoundException or InvalidOperationException or ArgumentException or OperationCanceledException)
            {reason="PROVIDER_FAILURE";status=attempts<2?"RETRY":"REVIEW";}
            if(reason=="")
            {
                var facts=result.Facts.ToDictionary(f=>f.Field);
                string? Get(string k)=>facts.GetValueOrDefault(k)?.Value;
                var service=LiveConversationMatching.Normalize(lead.Service);
                var kind=service switch {"cap doi gplx"=>"exchange","cap mat gplx" or "cap lai gplx"=>"loss","a1" or "a" or "b tu dong" or "b so san" or "c1"=>"training",_=>null};
                var signals=rows.Select(r=>LiveSessionAnalysis.Detect(r.Id,r.Text)).ToArray();
                bool TrainingVariant()
                {
                    if(kind!="training" || service is not ("b tu dong" or "b so san"))return true;
                    string expected=service=="b tu dong"?"tu dong":"so san";
                    return result.Facts.Where(f=>f.Field is "license" or "service")
                        .Any(f=>LiveConversationMatching.Normalize(f.Quote).Contains(expected,StringComparison.Ordinal));
                }
                if(signals.Any(s=>s.Tags.Contains("DO_NOT_CONTACT")))reason="CONTACT_REVIEW";
                else if(signals.Any(s=>s.Ambiguous))reason="UNCLEAR_NEED";
                else if(signals.Any(s=>s.Tags.Contains("LICENSE_LOSS")) && Get("service")!="loss" ||
                    signals.Any(s=>s.Tags.Contains("LICENSE_EXCHANGE")) && Get("service")!="exchange" || !TrainingVariant())reason="VERIFY_SERVICE";
                else if(Get("review")!=null || Get("intent")==null || Get("service")==null)reason="UNCLEAR_NEED";
                else if(kind!=Get("service") || kind=="training" && Get("license") is string license &&
                    !service.Split(' ')[0].Equals(license,StringComparison.OrdinalIgnoreCase))reason="VERIFY_SERVICE";
                else
                {
                    int? days=DateOnly.TryParseExact(Get("timing"),"yyyy-MM-dd",out var d)?d.DayNumber-DateOnly.FromDateTime(DateTime.UtcNow.AddHours(7)).DayNumber:null;
                    if(days is <0 or >36500)reason="VERIFY_TIMING";
                    else
                    {
                        var intent=Get("intent") switch {"registering"=>4,"requesting"=>3,"considering"=>2,_=>1};
                        var readiness=Get("readiness") switch {"documents_ready"=>3,"ready"=>2,"preparing"=>1,_=>0};
                        var input=new LeadIntelligenceScores.ScoreInput(facts["intent"].CommentId,intent,readiness,days,Get("area"),false,false);
                        if(await LeadIntelligenceScores.Calculate(p.LeadId,true,input,Actor,db,cfg,ct,policy) is IValueHttpResult {Value:LeadIntelligenceScores.Score s})
                        { score=s;status="PROPOSED"; } else reason="NO_VALID_SCORE";
                    }
                }
            }
        }
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        if(calls!=0 && await db.Database.ExecuteSqlInterpolatedAsync($"""
            DELETE FROM PostLiveAILeaseV1 WHERE SessionId={p.SessionId} AND LeadId={p.LeadId} AND Token={lease}
            """,ct)!=1)return calls;
        if(Hash(await Read(db,p,ct))!=fp || await db.LiveInteractions.AnyAsync(i=>i.LiveSessionId==p.SessionId && i.State=="Pending",ct)
           || !await db.LiveSessions.AnyAsync(s=>s.Id==p.SessionId && s.EndedAt!=null,ct)
           || !await db.Leads.AnyAsync(l=>l.Id==p.LeadId && l.Service==lead.Service && l.Status==lead.Status,ct)
           || (await LeadScoreConfiguration.Resolve(db,cfg,ct)).Version!=policy.Version)return calls;
        var stamp=DateTime.UtcNow.ToString("O");
        bool SupportedForApply()
        {
            if (score is null) return false;
            var fs=result.Facts.ToDictionary(f=>f.Field);
            string Q(string field)=>LiveConversationMatching.Normalize(fs[field].Quote);
            var service=fs["service"].Value;
            var serviceSignal=LiveSessionAnalysis.Detect(fs["service"].CommentId,fs["service"].Quote);
            bool grounded=service switch {"loss"=>serviceSignal.Tags.Contains("LICENSE_LOSS"),
                "exchange"=>serviceSignal.Tags.Contains("LICENSE_EXCHANGE"),
                _=>Regex.IsMatch(Q("service"),@"\b(hoc|thi|dang ky)\b") && fs.ContainsKey("license")
                    && Regex.IsMatch(Q("license"),@"\b"+fs["license"].Value.ToLowerInvariant()+@"\b")};
            // The confidence to infer a topic is not confidence to apply a score. Richer intent or
            // readiness requires explicit language, not a price/eligibility question cited as commitment.
            return grounded && (score.Input.Intent<2 || Regex.IsMatch(Q("intent"),
                score.Input.Intent==4?@"\b(em|toi|minh) (muon|can|xin) (dang ky|ghi danh)\b":
                score.Input.Intent==3?@"\b(em|toi|minh) (can|muon|xin) (tu van|lien he|dang ky)\b":
                @"\b(em|toi|minh) (can|muon|dang tim hieu|quan tam)\b"))
                && (!fs.ContainsKey("readiness") || Regex.IsMatch(Q("readiness"),@"\b(da chuan bi|da co du|san sang)\b"));
        }
        if(apply && score!=null && !SupportedForApply())reason="VERIFY_BEFORE_APPLY";
        if(apply && score!=null && reason=="" && score.Eligibility=="ELIGIBLE" && !score.DoNotContact)
        {
            // Recompute against current contact/consent inside the write transaction; insert only if NO prior score exists.
            if(await LeadIntelligenceScores.Calculate(p.LeadId,true,score.Input,Actor,db,cfg,ct,policy) is IValueHttpResult {Value:LeadIntelligenceScores.Score fresh}
               && !fresh.DoNotContact && fresh.Eligibility=="ELIGIBLE")
            {
                score=fresh;
                var saved=JsonSerializer.Serialize(score,PostLiveInference.Json);
                int inserted=await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO LeadIntelligenceScoreV1(LeadId,EvidenceId,Payload,Total,CreatedAtUtc)
                    SELECT {p.LeadId},{score.Input.EvidenceId},{saved},{score.Total},{stamp}
                    WHERE NOT EXISTS(SELECT 1 FROM LeadIntelligenceScoreV1 WHERE LeadId={p.LeadId})
                    """,ct);
                if(inserted==1){status="APPLIED";Rules.Audit(db,Rules.UserId(Actor),"ApplyPostLiveScore","Lead",p.LeadId);await db.SaveChangesAsync(ct);}
                else reason="EXISTING_SCORE_PRESERVED";
            }
        }
        var jr=JsonSerializer.Serialize(result,PostLiveInference.Json);var js=JsonSerializer.Serialize(score,PostLiveInference.Json);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO PostLiveAssessmentV1(SessionId,LeadId,Fingerprint,Status,Reason,ResultJson,ScoreJson,UpdatedAtUtc,Attempts)
            VALUES ({p.SessionId},{p.LeadId},{fp},{status},{reason},{jr},{js},{stamp},{attempts+calls})
            ON CONFLICT(SessionId,LeadId) DO UPDATE SET Fingerprint=excluded.Fingerprint,Status=excluded.Status,Reason=excluded.Reason,
            ResultJson=excluded.ResultJson,ScoreJson=excluded.ScoreJson,UpdatedAtUtc=excluded.UpdatedAtUtc,Attempts=excluded.Attempts
            """,ct);
        await tx.CommitAsync(ct);return calls;
    }
}
