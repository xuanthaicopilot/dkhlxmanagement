using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace DKHLX.Web.Services;

internal sealed record EulerAlertStatus(string State, string Message, bool Ready = false, bool Owned = false);

// Own only IDs returned by a successful Create call made by this installation.
internal sealed partial class EulerManagedAlerts
{
    private sealed record Entry(string Handle, long AccountId, long AlertId, long TargetId, bool Owned, string State);
    private sealed record Registry(int Version, Dictionary<int,Entry> Entries);
    private sealed class SyncException(string message) : Exception(message);

    private readonly IConfiguration cfg;
    private readonly IHttpClientFactory clients;
    private readonly string path;
    private Dictionary<int,Entry> entries = new();
    private readonly bool available = true;
    private readonly SemaphoreSlim gate = new(1,1);
    internal bool Enabled => cfg.GetValue<bool>("EulerAlerts:Manage");
    internal bool HasEntry(int id) => Volatile.Read(ref entries).ContainsKey(id);

    internal EulerManagedAlerts(string dataDir, IConfiguration cfg, IHttpClientFactory clients, ILogger<EulerManagedAlerts> log)
    {
        this.cfg=cfg; this.clients=clients; path=Path.Combine(dataDir,"euler-alerts.v1.json");
        if(!File.Exists(path)) return;
        try
        {
            if(new FileInfo(path).Length>128*1024)throw new InvalidDataException();
            var r=JsonSerializer.Deserialize<Registry>(File.ReadAllBytes(path));
            if(r?.Version!=1 || r.Entries is null || r.Entries.Count>500 ||
                r.Entries.Values.Any(e=>e is null || !EulerLiveLifecycle.ValidHandle(e.Handle) ||
                    e.AccountId<=0 || e.AlertId<0 || e.TargetId<0))
                throw new InvalidDataException();
            entries=r.Entries;
        }
        catch(Exception ex) when(ex is IOException or JsonException or UnauthorizedAccessException or InvalidDataException)
        {
            available=false;
            log.LogError("Euler alert registry unavailable. Remote mutations blocked.");
        }
    }

    internal EulerAlertStatus Status(int id)
    {
        if(!available)return new("blocked","Không đọc được sổ Alert Euler. Không sửa/xóa Alert từ DKHLX.");
        var e=Volatile.Read(ref entries).GetValueOrDefault(id);
        return e?.State switch {
            "ready" => new("ready","Alert và webhook đã đồng bộ.",true,true),
            "external" => new("external","Đang dùng Alert có sẵn; DKHLX không xóa Alert này.",true),
            "uncertain" => new("uncertain","Chưa rõ Euler đã tạo Alert hay chưa. Đồng bộ sẽ kiểm tra trước, không tự tạo bản trùng."),
            "target_pending" or "target_uncertain" => new("pending","Đã tạo Alert; chưa xác nhận được webhook đích.",false,true),
            _ => new("not_synced",Enabled?"Chưa đồng bộ Alert Euler.":"Quản lý Alert qua DKHLX đang tắt.")
        };
    }

    private void Save(int id,Entry? entry)
    {
        if(!available)throw new SyncException("Không đọc được sổ Alert Euler. Không thay đổi Alert.");
        var next=new Dictionary<int,Entry>(entries);
        if(entry is null)next.Remove(id);else next[id]=entry;
        if(next.Count>500)throw new SyncException("Sổ Alert đã đạt giới hạn an toàn.");
        var tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        try
        {
            using(var output=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None))
            {
                JsonSerializer.Serialize(output,new Registry(1,next));
                output.Flush(true);
            }
            File.Move(tmp,path,true);
            Volatile.Write(ref entries,next);
        }
        catch(Exception ex) when(ex is IOException or UnauthorizedAccessException)
        { throw new SyncException("Không ghi được sổ Alert Euler trong /data."); }
        finally { try { File.Delete(tmp); } catch(IOException) {} catch(UnauthorizedAccessException) {} }
    }

    internal async Task<T> ChangeAsync<T>(Func<Task<T>> change,CancellationToken ct)
    {
        await gate.WaitAsync(ct);
        try { return await change(); }
        finally { gate.Release(); }
    }

    // Caller holds the separate management gate, never a SQLite transaction
    // or the webhook routing gate while making remote calls.
    internal async Task<EulerAlertStatus> EnsureAsync(int id,string handle,CancellationToken ct)
    {
        if(!Enabled)return Status(id);
        try
        {
            if(!available)throw new SyncException("Không đọc được sổ Alert Euler.");
            if(!cfg.GetValue<bool>("EulerWebhook:Enabled") || (cfg["EulerWebhook:Secret"]?.Length??0)<16)
                throw new SyncException("Bật bộ nhận webhook và cấu hình Webhook Secret trước khi tạo Alert.");
            if(!EulerLiveLifecycle.ValidHandle(handle))throw new SyncException("Username kênh TikTok không hợp lệ.");
            using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(18));
            ct=timeout.Token;
            var (account,limit)=await AccountAsync(ct,verifyWebhookSecret:true);
            var address=Callback();
            var root=$"/accounts/{account}/alerts";
            var entry=entries.GetValueOrDefault(id);
            if(entry is not null && (entry.AccountId!=account || entry.Handle!=handle))
                throw new SyncException("Kênh hoặc tài khoản Euler không khớp sổ hiện có.");
            if(entry?.AlertId>0)
            {
                var existing=await CallAsync(HttpMethod.Get,$"{root}/{entry.AlertId}/retrieve",null,ct,true);
                if(existing is null)throw new SyncException("Alert đã nối không còn trên Euler. Kiểm tra sổ Alert trước khi cấp lại.");
                VerifyAlert(existing.Value,entry.AlertId,handle);
            }
            else
            {
                var (matches,count)=await FindAsync(root,handle,ct);
                if(matches.Count>1)throw new SyncException("Euler có nhiều Alert cho kênh này. Không tự chọn hoặc xóa.");
                if(matches.Count==1)
                {
                    var existing=matches[0];
                    if(existing.ReadOnly)throw new SyncException("Kênh đã có Alert read-only. Kiểm tra và gỡ Alert đó trong Euler trước khi đồng bộ.");
                    var targets=await TargetsAsync(root,existing.Id,ct);
                    var same=targets.Where(t=>t.Url==address).ToList();
                    if(same.Count!=1)throw new SyncException("Alert có sẵn chưa trỏ đúng webhook DKHLX. Không sửa Alert ngoài DKHLX.");
                    Save(id,new(handle,account,existing.Id,same[0].Id,false,"external"));
                    return Status(id);
                }
                if(entry is not null)throw new SyncException("Lượt tạo trước chưa xác định kết quả. Kiểm tra Euler trước; DKHLX không gửi lệnh tạo lại vì có thể bị trùng.");
                if(limit is not null && count>=limit)throw new SyncException("Đã hết suất Alert theo tài khoản Euler. Không tạo thêm hoặc nâng gói.");
                // Journal before making the non-idempotent upstream call.
                Save(id,new(handle,account,0,0,false,"uncertain"));
                JsonElement? created;
                try { created=await CallAsync(HttpMethod.Put,$"{root}/create",new {unique_id=handle},ct); }
                catch(SyncException ex) when(ex.Data.Contains("definitive_no_write"))
                {
                    Save(id,null);
                    throw;
                }
                var alert=Id(Obj(created!.Value,"alert"));
                if(alert<=0)throw new SyncException("Euler không trả ID Alert có thể xác nhận; không thử tạo lại.");
                entry=new(handle,account,alert,0,true,"target_pending");
                Save(id,entry);
            }
            var list=await TargetsAsync(root,entry.AlertId,ct);
            var exact=list.Where(t=>t.Url==address).ToList();
            if(exact.Count>1)throw new SyncException("Alert có nhiều Target cùng địa chỉ. Kiểm tra Euler trước.");
            if(!entry.Owned)
            {
                if(exact.Count!=1)throw new SyncException("Target của Alert bên ngoài đã đổi. DKHLX không tự chỉnh.");
                return Status(id);
            }
            long targetId;
            if(exact.Count==1)targetId=exact[0].Id;
            else
            {
                if(entry.State=="target_uncertain")throw new SyncException("Lượt tạo Target trước chưa rõ kết quả. Không tự tạo Target trùng.");
                Save(id,entry with {State="target_uncertain"});
                JsonElement? made;
                try { made=await CallAsync(HttpMethod.Put,$"{root}/{entry.AlertId}/targets/create",new {url=address},ct); }
                catch(SyncException ex) when(ex.Data.Contains("definitive_no_write")) { Save(id,entry);throw; }
                targetId=Id(Obj(made!.Value,"target"));
                if(targetId<=0)throw new SyncException("Chưa xác nhận được ID đích. Đồng bộ lại để kiểm tra trước khi tạo thêm.");
            }
            Save(id,entry with { TargetId=targetId,State="ready" });
            return Status(id);
        }
        catch(Exception ex) when(ex is SyncException or HttpRequestException or OperationCanceledException or JsonException)
        {
            return new("error",Safe(ex),false,Status(id).Owned);
        }
    }

    internal async Task<string?> RemoveAsync(int id,string handle,CancellationToken ct)
    {
        if(!available)throw new ConflictException("Không đọc được sổ Alert; chưa xóa kênh.");
        var entry=entries.GetValueOrDefault(id);
        if(entry is null)return null;
        if(entry.State=="uncertain")throw new ConflictException("Chưa biết Alert cũ có được tạo hay chưa; đồng bộ và kiểm tra Euler trước khi xóa.");
        if(!entry.Owned) return "Alert có sẵn ngoài DKHLX vẫn giữ nguyên.";
        try
        {
            if(!Enabled)throw new SyncException("Bật lại quản lý Euler để xóa Alert đã tạo trước đó.");
            using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(18));
            ct=timeout.Token;
            var (account,_)=await AccountAsync(ct);
            if(account!=entry.AccountId || handle!=entry.Handle)throw new SyncException("Tài khoản Euler hoặc username không khớp; không xóa Alert.");
            var root=$"/accounts/{account}/alerts";
            var detail=await CallAsync(HttpMethod.Get,$"{root}/{entry.AlertId}/retrieve",null,ct,true);
            if(detail is not null)
            {
                VerifyAlert(detail.Value,entry.AlertId,handle);
                var targets=await TargetsAsync(root,entry.AlertId,ct);
                if(targets.Any(t=>t.Id!=entry.TargetId || t.Url!=Callback()))
                    throw new SyncException("Alert có Target ngoài dự kiến. Không xóa để tránh ảnh hưởng hệ thống khác.");
                await CallAsync(HttpMethod.Delete,$"{root}/{entry.AlertId}/delete",null,ct,true);
                if(await CallAsync(HttpMethod.Get,$"{root}/{entry.AlertId}/retrieve",null,ct,true) is not null)
                    throw new SyncException("Euler chưa xác nhận Alert đã xóa; kênh vẫn còn.");
            }
            return null;
        }
        catch(Exception ex) when(ex is SyncException or HttpRequestException or OperationCanceledException or JsonException)
        { throw new ConflictException(Safe(ex)+" Kênh DKHLX chưa được lưu trữ."); }
    }

    internal void Forget(int id) { if(HasEntry(id))Save(id,null); }

    private async Task<(long Id,long? Limit)> AccountAsync(CancellationToken ct,bool verifyWebhookSecret=false)
    {
        var me=await CallAsync(HttpMethod.Get,"/accounts/me",null,ct);
        var account=Obj(me!.Value,"account");
        var id=Id(account);
        if(id<=0) id=Number(Obj(account,"account_id"));
        if(id<=0)throw new SyncException("Không xác nhận được Account ID từ API Key Euler.");
        var wanted=cfg["EulerAlerts:AccountId"];
        if(!string.IsNullOrWhiteSpace(wanted) && (!long.TryParse(wanted,out var w) || w!=id))
            throw new SyncException("API Key không thuộc Account ID Euler đã cấu hình.");
        if(verifyWebhookSecret && String(Obj(account,"webhook_secret")) is { Length: >=16 } secret &&
            !secret.Contains('*') && !CryptographicOperations.FixedTimeEquals(
                Encoding.UTF8.GetBytes(secret),Encoding.UTF8.GetBytes(cfg["EulerWebhook:Secret"]??"")))
            throw new SyncException("API Key và Webhook Secret không thuộc cùng cấu hình Euler.");
        var max=Obj(account,"max_alerts");
        return (id,max.ValueKind is JsonValueKind.Number or JsonValueKind.String ? Number(max) : null);
    }

    private record AlertRef(long Id,bool ReadOnly);
    private record TargetRef(long Id,string Url);
    private async Task<(List<AlertRef> Matches,int Count)> FindAsync(string root,string handle,CancellationToken ct)
    {
        var seen=new HashSet<long>();
        var matches=new List<AlertRef>();
        for(var page=0;page<6;page++)
        {
            var result=await CallAsync(HttpMethod.Get,$"{root}/list?page={page}",null,ct);
            var rows=Obj(result!.Value,"alerts");
            if(rows.ValueKind!=JsonValueKind.Array)throw new SyncException("Euler trả danh sách Alert sai định dạng.");
            if(rows.GetArrayLength()==0)return (matches,seen.Count);
            foreach(var row in rows.EnumerateArray())
            {
                var id=Id(row);
                if(id<=0 || !seen.Add(id) || seen.Count>80)throw new SyncException("Không xác nhận được toàn bộ danh sách Alert; không tự tạo.");
                var name=Handle(row);
                var item=row;
                if(name is null)
                {
                    var detail=await CallAsync(HttpMethod.Get,$"{root}/{id}/retrieve",null,ct);
                    item=Obj(detail!.Value,"alert");
                    if(Id(item)!=id)throw new SyncException("Không xác nhận được ID Alert từ Euler.");
                    name=Handle(item) ?? Handle(detail.Value);
                }
                if(name is null)throw new SyncException("Có Alert không xác minh được username; không tự tạo bản trùng.");
                if(name==handle)matches.Add(new(id,Obj(item,"read_only").ValueKind==JsonValueKind.True));
            }
            var total=Number(Obj(result.Value,"total"));
            if(Obj(result.Value,"hasMore").ValueKind==JsonValueKind.False || (total>0 && seen.Count>=total))return (matches,seen.Count);
        }
        throw new SyncException("Danh sách Alert còn trang chưa kiểm chứng.");
    }
    private async Task<List<TargetRef>> TargetsAsync(string root,long id,CancellationToken ct)
    {
        var result=await CallAsync(HttpMethod.Get,$"{root}/{id}/targets/list",null,ct);
        var rows=Obj(result!.Value,"targets");
        if(rows.ValueKind!=JsonValueKind.Array)throw new SyncException("Không đọc được danh sách Target Euler.");
        var list=new List<TargetRef>();
        foreach(var row in rows.EnumerateArray())
        {
            var tid=Id(row);var url=String(Obj(row,"url"));
            if(tid<=0 || url is null || list.Count>=80)throw new SyncException("Target Euler sai định dạng.");
            list.Add(new(tid,url));
        }
        return list;
    }
    private static void VerifyAlert(JsonElement detail,long id,string handle)
    {
        var alert=Obj(detail,"alert");
        if(Id(alert)!=id || (Handle(alert) ?? Handle(detail))!=handle || Obj(alert,"read_only").ValueKind!=JsonValueKind.False)
            throw new SyncException("Không xác nhận được Alert có thể quản lý cho đúng kênh.");
    }

    private async Task<JsonElement?> CallAsync(HttpMethod method,string route,object? body,CancellationToken ct,bool allowMissing=false)
    {
        var key=cfg["EulerAlerts:ApiKey"];
        if(string.IsNullOrWhiteSpace(key))throw new SyncException("Chưa cấu hình Euler API Key trên máy chủ.");
        var client=clients.CreateClient("euler-alert-manager");
        using var msg=new HttpRequestMessage(method,route);
        msg.Headers.Add("X-Api-Key",key);
        msg.Headers.Accept.ParseAdd("application/json");
        if(body is not null)msg.Content=new StringContent(JsonSerializer.Serialize(body),Encoding.UTF8,"application/json");
        using var response=await client.SendAsync(msg,HttpCompletionOption.ResponseHeadersRead,ct);
        if(allowMissing && response.StatusCode==HttpStatusCode.NotFound)return null;
        if(!response.IsSuccessStatusCode)
        {
            var code=(int)response.StatusCode;
            var error=new SyncException(code switch{
                401 or 403=>"Euler từ chối API Key hoặc Alert đang read-only.",
                409=>"Euler báo trùng Alert hoặc không còn suất; không tự nâng gói.",
                429=>"Euler giới hạn API. Chờ rồi mới thử lại.",
                _=>$"Euler trả HTTP {code}."
            });
            if(code is 400 or 401 or 403 or 409 or 429)error.Data["definitive_no_write"]=true;
            throw error;
        }
        if (response.StatusCode==HttpStatusCode.NoContent)return default(JsonElement);
        await response.Content.LoadIntoBufferAsync(128*1024,ct);
        using var doc=JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(ct));
        var root=doc.RootElement;
        if(root.ValueKind!=JsonValueKind.Object)throw new SyncException("Euler trả dữ liệu ngoài hợp đồng API.");
        if(root.TryGetProperty("code",out var codeElement) && long.TryParse(codeElement.ToString(),out var inner) && (inner<0 || inner>=400))
            throw new SyncException("Euler báo lỗi trong phản hồi API.");
        return root.Clone();
    }

    private string Callback()
    {
        var url=cfg["EulerAlerts:WebhookUrl"] ?? "https://managed.daotaolaixe.ggff.net/api/intake/euler/live";
        if(!Uri.TryCreate(url,UriKind.Absolute,out var target) || target.Scheme!="https" ||
            target.AbsolutePath!="/api/intake/euler/live" || target.Query.Length!=0 ||
            target.Fragment.Length!=0 || target.UserInfo.Length!=0 ||
            target.Host.EndsWith(".trycloudflare.com",StringComparison.OrdinalIgnoreCase))
            throw new SyncException("Webhook Euler phải là URL HTTPS cố định của DKHLX, không dùng tunnel tạm.");
        return target.AbsoluteUri;
    }
    private static string Safe(Exception ex)=>ex is SyncException?ex.Message:
        ex is OperationCanceledException?"Hết thời gian chờ Euler; kiểm tra trạng thái trước khi thử lại.":"Không đọc được phản hồi Euler; kiểm tra trạng thái trước khi thử lại.";
    private static JsonElement Obj(JsonElement obj,string key) => obj.ValueKind==JsonValueKind.Object && obj.TryGetProperty(key,out var value)?value:default;
    private static long Number(JsonElement v)=>v.ValueKind is JsonValueKind.Number or JsonValueKind.String && long.TryParse(v.ToString(),out var n)?n:0;
    private static long Id(JsonElement obj)=>Number(Obj(obj,"id"));
    private static string? String(JsonElement obj)=>obj.ValueKind==JsonValueKind.String?obj.GetString():null;
    private static string? Handle(JsonElement item)
    {
        foreach(var node in new[]{item,Obj(item,"creator"),Obj(item,"user"),Obj(item,"alert_creator")})
            foreach(var key in new[]{"alert_creator_username","unique_id","uniqueId","username","user_name","handle"})
            {
                var s=String(Obj(node,key))?.Trim().TrimStart('@').ToLowerInvariant();
                if(EulerLiveLifecycle.ValidHandle(s))return s;
            }
        return null;
    }
}
