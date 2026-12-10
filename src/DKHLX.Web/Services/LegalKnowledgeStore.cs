using System.Data.Common;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using DKHLX.Web.Data;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace DKHLX.Web.Services;

internal sealed partial class LegalKnowledgeStore(AppDb db)
{
    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    internal static string S(JsonNode? obj,string key) => obj?[key]?.GetValue<string>()?.Trim() ?? "";
    internal static JsonArray A(JsonNode? obj,string key) => obj?[key] as JsonArray ?? [];
    internal static void Need(bool ok,string why) { if(!ok) throw new InvalidDataException(why); }
    internal static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value))).ToLowerInvariant();
    internal static bool Id(string s) => Regex.IsMatch(s,@"^[\p{L}\p{N}][\p{L}\p{N}._:/-]{0,159}$");
    private async Task<DbCommand> Command(string sql,CancellationToken ct,params object?[] args)
    {
        if(db.Database.GetDbConnection().State!=System.Data.ConnectionState.Open) await db.Database.OpenConnectionAsync(ct);
        var c=db.Database.GetDbConnection().CreateCommand(); c.Transaction=db.Database.CurrentTransaction?.GetDbTransaction();
        c.CommandText=sql;
        for(int i=0;i<args.Length;i++){var p=c.CreateParameter();p.ParameterName="$p"+i;p.Value=args[i]??DBNull.Value;c.Parameters.Add(p);}
        return c;
    }
    private async Task Exec(string sql,CancellationToken ct,params object?[] args)
    { await using var cmd=await Command(sql,ct,args); await cmd.ExecuteNonQueryAsync(ct); }
    private async Task<List<JsonObject>> Rows(string sql,CancellationToken ct,params object?[] args)
    {
        await using var cmd=await Command(sql,ct,args); await using var r=await cmd.ExecuteReaderAsync(ct);
        var rows=new List<JsonObject>();while(await r.ReadAsync(ct)){var row=new JsonObject();
        for(int i=0;i<r.FieldCount;i++) row[r.GetName(i)]=r.IsDBNull(i)?null:JsonSerializer.SerializeToNode(r.GetValue(i));
        rows.Add(row);}return rows;
    }
    internal async Task Init(CancellationToken ct) => await Exec("""
        CREATE TABLE IF NOT EXISTS LegalKbVersions(slug TEXT NOT NULL, version INTEGER NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,verdict TEXT NOT NULL,priorStatus TEXT NOT NULL,raw TEXT NOT NULL,claims TEXT NOT NULL,digest TEXT NOT NULL,state TEXT NOT NULL,PRIMARY KEY(slug,version));
        CREATE UNIQUE INDEX IF NOT EXISTS LegalKbOnePublication ON LegalKbVersions(slug) WHERE state='Published';
        CREATE TABLE IF NOT EXISTS LegalKbSources(id TEXT PRIMARY KEY,record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS LegalKbAudit(seq INTEGER PRIMARY KEY,slug TEXT NOT NULL,version INTEGER NOT NULL,action TEXT NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,atUtc TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS LegalKbPackages(digest TEXT PRIMARY KEY,record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS LegalKbAttestations(slug TEXT NOT NULL, version INTEGER NOT NULL, phase TEXT NOT NULL, digest TEXT NOT NULL, actor TEXT NOT NULL, atUtc TEXT NOT NULL, PRIMARY KEY(slug,version,phase));
        CREATE TABLE IF NOT EXISTS LegalKbImports(digest TEXT PRIMARY KEY,manifest TEXT NOT NULL,watchlist TEXT NOT NULL,corrections TEXT NOT NULL);
        """,ct);
    private Task Audit(string slug,int v,string action,string actor,string why,CancellationToken ct) =>
        Exec("INSERT INTO LegalKbAudit(slug,version,action,actor,reason,atUtc) VALUES($p0,$p1,$p2,$p3,$p4,$p5)",ct,slug,v,action,actor,why,DateTimeOffset.UtcNow.ToString("O"));
    private const string Axes = """
        ,CASE state WHEN 'Quarantine' THEN 'Quarantine' WHEN 'Review' THEN 'Review' ELSE 'Reviewed' END AS workflowStatus,
        CASE state WHEN 'Quarantine' THEN 'Unverified' WHEN 'Review' THEN 'Unverified' WHEN 'Suspended' THEN 'NeedsReverification' ELSE 'Verified' END AS verificationStatus,
        CASE state WHEN 'Published' THEN 'Published' WHEN 'Superseded' THEN 'Superseded' WHEN 'Suspended' THEN 'Suspended' ELSE 'Unpublished' END AS publicationStatus
        """;
    private async Task CancelDrafts(string field,string value,string? version,CancellationToken ct)
    {
        Need(field is "articleId" or "sourceId","invalid_draft_scope");
        // Bind both message id and exact provenance/correlation. Ordinary drafts are never affected.
        await Exec($"""
            UPDATE Messages SET State='Cancelled' WHERE State='Draft' AND Direction='Outbound' AND EXISTS(
                SELECT 1 FROM CareHistory h WHERE h.Kind='KnowledgeDraft' AND json_valid(h.Detail)
                AND json_extract(h.Detail,'$.messageId')=Messages.Id
                AND json_extract(h.Detail,'$.correlationId')=Messages.ExternalId
                AND json_extract(h.Detail,'$.{field}')=$p0
                AND ($p1 IS NULL OR json_extract(h.Detail,'$.articleVersionId')=$p1)
            )
            """,ct,value,version);
    }
    internal async Task<object> List(CancellationToken ct) => new {items=await Rows("SELECT slug,title,version,state,verdict,priorStatus"+Axes+" FROM LegalKbVersions v WHERE version=(SELECT MAX(version) FROM LegalKbVersions WHERE slug=v.slug) ORDER BY slug",ct)};
    internal async Task<object> Sources(CancellationToken ct) => new {sources=(await Rows("SELECT record FROM LegalKbSources ORDER BY id",ct)).Select(x=>JsonNode.Parse(S(x,"record")))};
    internal async Task<object> RegistryNotes(CancellationToken ct)
    {
        var rows=await Rows("SELECT record FROM LegalKbPackages ORDER BY rowid DESC LIMIT 1",ct);
        if(rows.Count==0)return new {watchlist=new JsonArray(),corrections=new JsonArray(),sourceUpdates=new JsonArray()};
        var p=JsonNode.Parse(S(rows[0],"record"));return new {manifest=p?["manifest"],watchlist=A(p,"watchlist"),corrections=A(p,"corrections"),sourceUpdates=A(p,"sourceUpdates")};
    }
    private async Task<JsonObject> Latest(string slug,CancellationToken ct) =>
        (await Rows("SELECT *"+Axes+" FROM LegalKbVersions WHERE slug=$p0 ORDER BY version DESC LIMIT 1",ct,slug)).FirstOrDefault()??throw new KeyNotFoundException();
    internal async Task<object> Detail(string slug,CancellationToken ct)
    {
        var r=await Latest(slug,ct);foreach(var k in new[]{"claims","raw"}) r[k]=JsonNode.Parse(S(r,k));
        r["attestations"]=JsonSerializer.SerializeToNode(await Rows("SELECT version,phase,actor,digest,atUtc FROM LegalKbAttestations WHERE slug=$p0 ORDER BY version DESC",ct,slug));
        r["history"]=JsonSerializer.SerializeToNode(await Rows("SELECT version,action,actor,reason,atUtc FROM LegalKbAudit WHERE slug=$p0 ORDER BY seq DESC",ct,slug));
        r["versions"]=JsonSerializer.SerializeToNode(await Rows("SELECT version,state,title FROM LegalKbVersions WHERE slug=$p0 ORDER BY version DESC",ct,slug));return r;
    }
    private static bool Https(string url) => Uri.TryCreate(url,UriKind.Absolute,out var u)&&u.Scheme=="https"&&u.IsDefaultPort&&u.UserInfo==""&&new[]{"gov.vn","chinhphu.vn","vbpl.vn"}.Any(host=>u.IdnHost.Equals(host,StringComparison.OrdinalIgnoreCase)||u.IdnHost.EndsWith("."+host,StringComparison.OrdinalIgnoreCase));
    private static bool Day(string s,out DateOnly d) => DateOnly.TryParseExact(s,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out d);
    private static bool Active(JsonNode src,DateOnly today) => S(src,"status")=="VerifiedEffective" && Https(S(src,"url")) && S(src,"documentNumber")!=""&&Day(S(src,"effectiveFrom"),out var from)&&from<=today&&
        (S(src,"effectiveTo")==""||(Day(S(src,"effectiveTo"),out var to)&&today<to));
    internal async Task<object> Source(JsonObject obj,string actor,CancellationToken ct)
    {
        var id=S(obj,"id");var status=S(obj,"status");Need(Id(id)&&S(obj,"reason")!=""&&S(obj,"title")!="","invalid_source");
        Need(status is "Unverified" or "VerifiedEffective" or "Expired" or "Withdrawn" or "PartiallyEffective" or "Draft","invalid_source_status");
        if(status=="VerifiedEffective")Need(Https(S(obj,"url"))&&S(obj,"documentNumber")!=""&&Day(S(obj,"effectiveFrom"),out var start)&&(S(obj,"effectiveTo")==""||(Day(S(obj,"effectiveTo"),out var end)&&start<end))&&S(obj,"body").Length>=10,"incomplete_source_evidence");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        // A source edit invalidates all previous attestations even if the content is reverted.
        obj["revision"]=Guid.NewGuid().ToString("N");
        await Exec("INSERT INTO LegalKbSources VALUES($p0,$p1) ON CONFLICT(id) DO UPDATE SET record=excluded.record",ct,id,obj.ToJsonString());
        await SuspendForSource(id,actor,"source_changed:"+id,ct);
        await Audit("@source:"+id,0,status,actor,S(obj,"reason"),ct);await tx.CommitAsync(ct);return new {id,status};
    }
    private async Task SuspendForSource(string id,string actor,string reason,CancellationToken ct){
        var affected=await Rows("""
            SELECT slug,version FROM LegalKbVersions v WHERE state='Published' AND EXISTS(
                SELECT 1 FROM json_each(v.claims) c WHERE json_extract(c.value,'$.sourceId')=$p0)
            """,ct,id);
        foreach(var r in affected){
            await Exec("UPDATE LegalKbVersions SET state='Suspended' WHERE slug=$p0 AND version=$p1",ct,S(r,"slug"),V(r));
            await Audit(S(r,"slug"),V(r),"suspend",actor,reason,ct);
            await CancelDrafts("articleId",S(r,"slug"),V(r).ToString(),ct);
        }
        await CancelDrafts("sourceId",id,null,ct);
    }
    private static int V(JsonNode row)=>int.Parse(row["version"]!.ToString(),CultureInfo.InvariantCulture);
    private async Task<JsonNode?> Src(string id,CancellationToken ct) {var rows=await Rows("SELECT record FROM LegalKbSources WHERE id=$p0",ct,id);return rows.Count==1?JsonNode.Parse(S(rows[0],"record")):null;}
    private static bool Clear(JsonNode c,string key)=>c[key] is null || c[key] is JsonArray {Count:0};
    private static bool Safe(JsonNode c,JsonNode src,DateOnly today) =>
        Active(src,today)&&Day(S(c,"effectiveFrom"),out var cf)&&cf<=today&&(S(c,"effectiveTo")==""||(Day(S(c,"effectiveTo"),out var ce)&&today<ce))&&Id(S(c,"id"))&&S(c,"text").Length is >0 and <=3000&&S(c,"question").Length is >0 and <=512&&
        S(c,"service").Length>0&&S(c,"region").Length>0&&S(c,"provision").Length is >0 and <=128&&
        S(c,"quote").Length>=10&&S(src,"body").Contains(S(c,"quote"),StringComparison.Ordinal)&&S(c,"sourceRevision")==S(src,"revision")&&
        (S(c,"documentNumber")==""||S(c,"documentNumber")==S(src,"documentNumber"))&&
        new[]{"conditions","dependencies","conflicts","exceptions"}.All(k=>Clear(c,k))&&S(c,"sourceRevision")!="";
    internal async Task<object> Act(string slug,string action,JsonObject obj,string actor,CancellationToken ct)
    {
        var why=S(obj,"reason");Need(why.Length is >0 and <=2000,"reason_required");
        await using var tx=await db.Database.BeginTransactionAsync(ct);var latest=await Latest(slug,ct);
        int version=obj["version"]?.GetValue<int>()??0;
        var row=action=="unpublish"?(await Rows("SELECT * FROM LegalKbVersions WHERE slug=$p0 AND version=$p1",ct,slug,version)).SingleOrDefault()??throw new KeyNotFoundException():latest;
        Need(version==V(row),"stale_version");var state=S(row,"state");
        if(action=="review")
        {
            var claims=obj["claims"] as JsonArray;Need(claims is {Count:>0 and <=100}&&S(obj,"title")!=""&&S(obj,"body")!="","review_requires_claims");
            var ids=new HashSet<string>();foreach(var claim in claims!){Need(claim is JsonObject&&ids.Add(S(claim,"id"))&&Id(S(claim,"id")),"duplicate_or_invalid_claim");
            var src=await Src(S(claim,"sourceId"),ct);Need(src!=null,"unknown_source");claim!["sourceRevision"]=S(src,"revision");}
            version++;state="Review";await Exec("INSERT INTO LegalKbVersions VALUES($p0,$p1,$p2,$p3,$p4,$p5,$p6,$p7,$p8,$p9)",ct,slug,version,S(obj,"title"),S(obj,"body"),S(row,"verdict"),S(row,"priorStatus"),S(row,"raw"),claims.ToJsonString(),Hash(obj.ToJsonString()),state);
        }
        else
        {
            var next=(state,action) switch {("Review","verify")=>"Verified",("Verified","approve")=>"Approved",("Approved","publish")=>"Published",("Published","unpublish")=>"Unpublished",_=>""};
            Need(next!="","invalid_transition");
            var digest=Hash(S(row,"digest")+"|"+S(row,"claims"));
            if(action is "approve" or "publish"){
                var prev=await Rows("SELECT actor,digest FROM LegalKbAttestations WHERE slug=$p0 AND version=$p1 AND phase=$p2",ct,slug,version,action=="approve"?"verify":"approve");
                Need(prev.Count==1&&S(prev[0],"digest")==digest,"stale_attestation");
                if(action=="approve")Need(S(prev[0],"actor")!=actor,"independent_approver_required");
            }
            if(action!="unpublish"){var claims=JsonNode.Parse(S(row,"claims"))!.AsArray();Need(claims.Count>0,"missing_claims");
            foreach(var c in claims){var src=await Src(S(c,"sourceId"),ct);Need(c!=null&&src!=null&&Safe(c,src,DateOnly.FromDateTime(DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(7)).Date)),"unverified_or_conditional_claim");}}
            if(action is "verify" or "approve")await Exec("INSERT INTO LegalKbAttestations VALUES($p0,$p1,$p2,$p3,$p4,$p5)",ct,slug,version,action,digest,actor,DateTimeOffset.UtcNow.ToString("O"));
            if(action=="unpublish")await CancelDrafts("articleId",slug,version.ToString(),ct);
            if(action=="publish")await CancelDrafts("articleId",slug,null,ct);
            if(action=="publish")await Exec("UPDATE LegalKbVersions SET state='Superseded' WHERE slug=$p0 AND state='Published'",ct,slug);
            await Exec("UPDATE LegalKbVersions SET state=$p2 WHERE slug=$p0 AND version=$p1",ct,slug,version,next);state=next;
        }
        await Audit(slug,version,action,actor,why,ct);await tx.CommitAsync(ct);return new {slug,version,state};
    }
    internal static async Task<CareKnowledgeResult> LookupAsync(AppDb db,string? question,string? service,string? region,DateTimeOffset now,CancellationToken ct)
    {
        var hold=new CareKnowledgeResult("NeedsReview","no_verified_match");
        if(new[]{question,service,region}.Any(s=>string.IsNullOrWhiteSpace(s)||s.Length>512||s=="*"))return hold;
        var store=new LegalKnowledgeStore(db);CareKnowledgeResult? match=null;
        try {foreach(var row in await store.Rows("SELECT slug,version,claims FROM LegalKbVersions WHERE state='Published'",ct))
        foreach(var c in JsonNode.Parse(S(row,"claims"))!.AsArray()){
            if(c==null||!string.Equals(S(c,"question"),question!.Trim(),StringComparison.OrdinalIgnoreCase)||
                !(S(c,"service")=="*"||S(c,"service")==service)||!(S(c,"region")=="*"||S(c,"region")==region))continue;
            var src=await store.Src(S(c,"sourceId"),ct);if(src==null||!Safe(c,src,DateOnly.FromDateTime(now.ToOffset(TimeSpan.FromHours(7)).Date))||match!=null)return hold;
            match=new("Draft","verified_claim",S(c,"text"),S(row,"slug"),V(row).ToString(),S(src,"url"),S(src,"documentNumber"),S(c,"provision"),S(c,"id"),S(c,"sourceId")) { SourceRevision=S(src,"revision") };
        }}catch(Exception ex) when(ex is SqliteException or JsonException or InvalidOperationException or FormatException){return hold;}
        return match??hold;
    }
}
