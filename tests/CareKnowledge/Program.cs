// Synthetic evidence and answers, NOT real GPLX information. No network calls.
using System.Text.Json;
using DKHLX.Web.Services;
var file = Path.GetTempFileName();
var moment = DateTimeOffset.Parse("2026-12-09T17:00:00Z");
var row = new Dictionary<string,object?> {
    ["aliases"]=new[]{"Câu hỏi mẫu"}, ["services"]=new[]{"DEMO"}, ["regions"]=new[]{"TEST"},
    ["articleStatus"]="Published", ["versionStatus"]="Published", ["claimStatus"]="Approved",
    ["effectiveFrom"]="2026-12-10", ["effectiveUntil"]="2026-12-11", ["customerFacing"]=true,
    ["evidenceVerified"]=true, ["dependenciesResolved"]=true, ["conflictFree"]=true, ["unconditional"]=true,
    ["provisionStatus"]="VerifiedEffective", ["itemId"]="demo", ["version"]="demo-v1", ["answer"]="Fixture only",
    ["claimId"]="demo-claim", ["sourceId"]="demo-source", ["sourceUrl"]="https://fixture.gov.vn/example", ["documentNumber"]="DEMO", ["provision"]="fixture"
};
void Save(params Dictionary<string,object?>[] items) =>
    File.WriteAllText(file,JsonSerializer.Serialize(new {schema="care-kb-v1",items}));
CareKnowledgeResult Get(string q="câu hỏi mẫu",string s="DEMO",string r="TEST",DateTimeOffset? at=null) =>
    CareKnowledgeReader.Lookup(file,q,s,r,at??moment);
void Check(bool ok,string name) { if (!ok) throw new Exception(name); Console.WriteLine("PASS "+name); }
try {
    Save(row); var hit=Get();
    Check(hit is { Status:"Draft",Version:"demo-v1",Provision:"fixture",ClaimId:"demo-claim",SourceId:"demo-source" }, "pin approved version at VN midnight");
    Check(Get(at:moment.AddSeconds(-1)).Answer is null && Get(at:moment.AddDays(1)).Answer is null, "date boundaries");
    Check(Get(r:"elsewhere").Answer is null && Get(s:"other").Answer is null && Get(r:"*").Answer is null, "no cross-scope");
    Check(Get(q:"Câu hỏi mẫu cùng điều kiện khác").Answer is null,"no fuzzy answer");
    foreach (var (k,v) in new (string,object?)[]{("articleStatus","Review"),("versionStatus","Quarantine"),
        ("claimStatus","DUNG"),("provisionStatus","PartiallyEffective"),("unconditional",false),
        ("conflictFree",false),("customerFacing",false),("evidenceVerified",false),("dependenciesResolved",false),
        ("sourceUrl","https://fixture.gov.vn.example.com/x"),("documentNumber"," "),("provision",""),
        ("claimId",null),("sourceId",""),("version",new string('v',129)),("answer",new string('a',3001)),("effectiveFrom","bad"),("effectiveUntil","2026-12-09")}) {
        Save(new Dictionary<string,object?>(row){[k]=v}); Check(Get().Answer is null,k+" rejected");
    }
    Save(row,row); Check(Get().Reason=="ambiguous","conflicting active answers");
    File.WriteAllText(file,"{"); Check(Get().Status=="NeedsReview","broken snapshot");
    Check(CareKnowledgeReader.Lookup(null,"question","service","region",moment).Answer is null,"no KB");
} finally { File.Delete(file); }
