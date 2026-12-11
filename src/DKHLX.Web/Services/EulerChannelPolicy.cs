using System.Text.Json;

namespace DKHLX.Web.Services;

// One DKHLX instance, same durable DataDir as SQLite. Separate versioned file
// avoids a schema migration; no secrets or webhook contents belong here.
internal sealed class EulerChannelPolicy
{
    private sealed record FileModel(int Version, Dictionary<int,string> Channels);
    private readonly string path;
    private Dictionary<int,string> entries = new();
    internal bool Available { get; private set; } = true;

    internal EulerChannelPolicy(string dataDir, ILogger<EulerChannelPolicy> log)
    {
        path=Path.Combine(dataDir,"euler-channels.v1.json");
        if (!File.Exists(path)) return;
        try
        {
            if(new FileInfo(path).Length > 32768) throw new InvalidDataException();
            var model=JsonSerializer.Deserialize<FileModel>(File.ReadAllBytes(path));
            if(model?.Version!=1 || model.Channels is null || model.Channels.Count>100 ||
                model.Channels.Any(x=>x.Key<=0 || !EulerLiveLifecycle.ValidHandle(x.Value)))
                throw new InvalidDataException();
            entries=model.Channels;
        }
        catch(Exception ex) when(ex is IOException or UnauthorizedAccessException or JsonException or InvalidDataException)
        {
            Available=false;
            log.LogError("Không đọc được danh sách kênh Euler; tự kết nối đã đóng an toàn.");
        }
    }

    internal bool Has(int id,string? handle) => Available &&
        Volatile.Read(ref entries).TryGetValue(id,out var current) &&
        string.Equals(current,handle,StringComparison.OrdinalIgnoreCase);

    // Writes are serialized with lifecycle and Admin operations by EulerLiveLifecycle.
    internal void Set(int id,string? handle)
    {
        if (!Available) throw new ConflictException("Không đọc được cấu hình Euler đã lưu. Giữ nguyên tự kết nối ở trạng thái tắt.");
        var next=new Dictionary<int,string>(entries);
        if (handle is null)
        {
            if (!next.Remove(id)) return;
        }
        else
        {
            if (next.TryGetValue(id,out var old) && old==handle) return;
            next[id]=handle;
        }
        if(next.Count>100) throw new ConflictException("Danh sách kênh tự động đã đạt giới hạn an toàn.");
        var temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        try
        {
            using(var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None))
            {
                JsonSerializer.Serialize(stream,new FileModel(1,next));
                stream.Flush(flushToDisk:true);
            }
            File.Move(temp,path,overwrite:true);
            Volatile.Write(ref entries,next);
        }
        catch(Exception ex) when(ex is IOException or UnauthorizedAccessException)
        {
            throw new ConflictException("Không ghi được cấu hình kênh Euler. Kiểm tra quyền ghi và dung lượng /data.");
        }
        finally
        {
            try { File.Delete(temp); }
            catch(Exception ex) when(ex is IOException or UnauthorizedAccessException) { }
        }
    }
}
