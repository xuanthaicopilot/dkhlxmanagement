using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Services;
internal sealed partial class LegalKnowledgeStore
{
    private static readonly Dictionary<string,int> Counts=new(){["DUNG"]=53,["GO_QUARANTINE"]=22,["HA_QUARANTINE"]=23,["SAI"]=1,["THIEU_DIEU_KIEN"]=3,["NGUON_YEU"]=16,["KHONG_KIEM_CHUNG_DUOC"]=55};
    internal async Task<object> Import(JsonObject package,bool dryRun,string actor,CancellationToken ct)
    {
        Need(S(package,"schema")=="dkhlx-legal-import-v1","invalid_schema");var m=package["manifest"] as JsonObject;
        var items=A(package,"items");var sources=A(package,"sources");var watch=A(package,"watchlist");var corrections=A(package,"corrections");
        Need(m!=null&&items.Count==173&&sources.Count==60&&new[]{"expectedCount","itemCount"}.All(k=>m[k]?.GetValue<int>()==173)&&m["sourceCount"]?.GetValue<int>()==60&&m["watchCount"]?.GetValue<int>()==watch.Count,"manifest_count_mismatch");
        var inputs=A(m,"inputs");var roles=new HashSet<string>();Need(inputs.Count>=3&&inputs.All(i=>S(i,"role")!=""&&roles.Add(S(i,"role"))&&S(i,"name")!=""&&Regex.IsMatch(S(i,"sha256"),"^[a-fA-F0-9]{64}$")),"missing_input_provenance");
        var seen=new HashSet<string>();foreach(var item in items)
        {
            var slug=S(item,"slug");Need(Id(slug)&&slug==item?["slug"]?.GetValue<string>()&&seen.Add(slug)&&S(item,"title")!=""&&S(item,"body")!=""&&Counts.ContainsKey(S(item,"verdict"))&&S(item,"priorStatus") is "review" or "quarantine"&&item?["sourceLocation"]!=null,"invalid_or_duplicate_item");
        }
        foreach(var item in items) if(item?["review"] is JsonObject r)Need(S(r,"slug")==S(item,"slug")&&S(r,"verdict")==S(item,"verdict")&&S(r,"original_status")==S(item,"priorStatus"),"review_join_mismatch");
        if(m!["correctionCount"] is not null)Need(m["correctionCount"]!.GetValue<int>()==corrections.Count,"correction_count_mismatch");
        var totals=items.GroupBy(i=>S(i,"verdict")).ToDictionary(g=>g.Key,g=>g.Count());
        Need(m!["verdictCounts"] is JsonObject histogram && histogram.Count==Counts.Count &&
            Counts.Keys.All(name=>histogram[name]?.GetValue<int>()==totals.GetValueOrDefault(name)),"verdict_count_mismatch");
        foreach(var (name,count) in new[]{("review",97),("quarantine",76)})Need(items.Count(i=>S(i,"priorStatus")==name)==count&&m!["priorCounts"]?[name]?.GetValue<int>()==count,"prior_count_mismatch");
        var sourceIds=new HashSet<string>();foreach(var s in sources){var id=S(s,"id");if(id=="")id=S(s,"documentNumber");Need(id!=""&&sourceIds.Add(id)&&S(s,"title")!="","invalid_or_duplicate_source");}
        var digest=Hash(package.ToJsonString());
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var prior=(await Rows("SELECT record FROM LegalKbPackages ORDER BY rowid DESC LIMIT 1",ct)).SingleOrDefault();
        var previous=prior is null ? null : JsonNode.Parse(S(prior,"record"));
        string SourceId(JsonNode? s)=>S(s,"id") is {Length:>0} id?id:S(s,"documentNumber");
        // This importer updates a fixed, exact-slug corpus, never silently replacing an existing identity.
        if(previous==null) Need(Counts.All(kv=>totals.GetValueOrDefault(kv.Key)==kv.Value),"baseline_verdict_count_mismatch");
        else {
            Need(seen.SetEquals(A(previous,"items").Select(i=>S(i,"slug"))),"item_identity_drift");
            Need(sourceIds.SetEquals(A(previous,"sources").Select(SourceId)),"source_identity_drift");
        }
        var lastItems=A(previous,"items").ToDictionary(i=>S(i,"slug"));
        var lastSources=A(previous,"sources").ToDictionary(SourceId);
        if(previous!=null) Need(items.All(i=>S(i,"priorStatus")==S(lastItems[S(i,"slug")],"priorStatus")),"prior_status_drift");
        var changedItems=items.Where(i=>lastItems.TryGetValue(S(i,"slug"),out var old)&&!JsonNode.DeepEquals(old,i)).Select(i=>S(i,"slug")).ToHashSet();
        var changedSources=sources.Where(s=>lastSources.TryGetValue(SourceId(s),out var old)&&!JsonNode.DeepEquals(old,s)).Select(SourceId).ToHashSet();
        if(dryRun)return new {dryRun,items=items.Count,sources=sources.Count,published=0,changedItems=changedItems.Count,changedSources=changedSources.Count};
        if((await Rows("SELECT digest FROM LegalKbImports WHERE digest=$p0",ct,digest)).Count>0){await tx.CommitAsync(ct);return new {dryRun=false,unchanged=true,published=0};}
        int created=0;foreach(var item in items)
        {
            var slug=S(item,"slug");var raw=item!.ToJsonString();var hash=Hash(raw);
            var rows=await Rows("SELECT version,digest FROM LegalKbVersions WHERE slug=$p0 ORDER BY version DESC",ct,slug);
            if(!changedItems.Contains(slug)&&rows.Any(r=>S(r,"digest")==hash))continue;
            // A correction or downgrade is an explicit reason to stop using even a previously attested answer.
            if(changedItems.Contains(slug)) {
                foreach(var pub in await Rows("SELECT version FROM LegalKbVersions WHERE slug=$p0 AND state='Published'",ct,slug)){
                    await Exec("UPDATE LegalKbVersions SET state='Suspended' WHERE slug=$p0 AND version=$p1",ct,slug,V(pub));
                    await Audit(slug,V(pub),"suspend",actor,"import_item_changed:"+digest,ct);
                }
                await CancelDrafts("articleId",slug,null,ct);
            }
            int v=rows.Count==0?1:V(rows[0])+1;
            var state=S(item,"verdict")=="DUNG"?"Review":"Quarantine";
            await Exec("INSERT INTO LegalKbVersions VALUES($p0,$p1,$p2,$p3,$p4,$p5,$p6,'[]',$p7,$p8)",ct,slug,v,S(item,"title"),S(item,"body"),S(item,"verdict"),S(item,"priorStatus"),raw,hash,state);
            await Audit(slug,v,"import",actor,digest,ct);created++;
        }
        foreach(var source in sources){var s=source!.DeepClone().AsObject();var id=S(s,"id");if(id=="")id=S(s,"documentNumber");
            s["id"]=id;s["status"]="Unverified";s["revision"]=Hash(source.ToJsonString());
            if(changedSources.Contains(id)){
                s["revision"]=Guid.NewGuid().ToString("N");
                await Exec("UPDATE LegalKbSources SET record=$p1 WHERE id=$p0",ct,id,s.ToJsonString());
                await SuspendForSource(id,actor,"import_source_changed:"+id,ct);
                await Audit("@source:"+id,0,"Unverified",actor,"import_source_changed:"+digest,ct);
            }else await Exec("INSERT INTO LegalKbSources VALUES($p0,$p1) ON CONFLICT(id) DO NOTHING",ct,id,s.ToJsonString());}
        await Exec("INSERT INTO LegalKbPackages VALUES($p0,$p1)",ct,digest,package.ToJsonString());
        await Exec("INSERT INTO LegalKbImports VALUES($p0,$p1,$p2,$p3)",ct,digest,m!.ToJsonString(),watch.ToJsonString(),corrections.ToJsonString());
        await tx.CommitAsync(ct);return new {dryRun=false,created,published=0};
    }
}
