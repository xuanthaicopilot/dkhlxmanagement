using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using DKHLX.Web.Api;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Services;

internal sealed record DirectChannelState(
    int ChannelId,
    string UniqueId,
    string Status,
    string RoomId,
    string Error,
    DateTime UpdatedAt,
    string EulerRoom = "",
    string ConnectionId = "");

internal sealed class DirectLiveService(
    IServiceScopeFactory scopes,
    IConfiguration cfg,
    IHostEnvironment env,
    ILogger<DirectLiveService> log) : IHostedService, IAsyncDisposable
{
    private readonly ConcurrentDictionary<string, DirectChannelState> _states = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentQueue<string> _logs = new();
    private readonly SemaphoreSlim _controlLock = new(1, 1);
    private readonly SemaphoreSlim _procLock = new(1, 1);
    private readonly CancellationTokenSource _shutdownCts = new();
    private Process? _process;
    private StreamWriter? _stdin;
    private Task? _stdoutTask;
    private Task? _stderrTask;

    internal static string NormalizeHandle(string? raw)
    {
        var value = (raw ?? "").Trim();
        value = Regex.Replace(value, @"^.*tiktok\.com/@?", "", RegexOptions.IgnoreCase);
        value = value.TrimStart('@');
        value = Regex.Replace(value, @"/.*$", "");
        value = value.Trim().ToLowerInvariant();
        Need(Regex.IsMatch(value, @"^[a-z0-9._]{1,24}$"), "Nhập đúng @username hoặc link kênh TikTok LIVE.");
        return value;
    }

    public Task StartAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public async Task StopAsync(CancellationToken cancellationToken)
    {
        _shutdownCts.Cancel();
        await StopProcessAsync();
    }

    public async ValueTask DisposeAsync()
    {
        _shutdownCts.Cancel();
        await StopProcessAsync();
        _shutdownCts.Dispose();
        _procLock.Dispose();
    }

    internal bool IsCollectingChannel(int channelId) => _states.Values.Any(s=>s.ChannelId==channelId && s.Status!="idle");
    internal bool IsCollecting(int channelId,string room) => _states.Values.Any(s=>s.ChannelId==channelId
        && (s.RoomId==room || s.RoomId.Length==0) && s.Status is "connecting" or "connected" or "disconnected");
    private static Task<bool> ManuallyClosed(AppDb db, int sessionId, CancellationToken ct) =>
        db.AuditLogs.AnyAsync(a=>a.Entity=="LiveSession" && a.RecordId==sessionId.ToString() && a.Action=="ConfirmLiveEnd",ct);
    internal object GetSnapshot()
    {
        var channels = _states.Values
            .OrderByDescending(x => x.UpdatedAt)
            .Select(x => new
            {
                x.ChannelId,
                x.UniqueId,
                x.Status,
                x.RoomId,
                x.Error,
                x.UpdatedAt
            })
            .ToArray();
        var active = channels.FirstOrDefault(x => x.Status is "connected" or "connecting" or "disconnected")
                     ?? channels.FirstOrDefault();
        return new
        {
            enabled = LiveIntake.Open(cfg, env),
            active,
            channels,
            logs = _logs.ToArray()
        };
    }

    internal async Task<DirectChannelState> ConnectAsync(int channelId, string rawUniqueId, CancellationToken ct = default)
    {
        await _controlLock.WaitAsync(ct);
        try { return await ConnectCoreAsync(channelId, rawUniqueId, "", ct); }
        finally { _controlLock.Release(); }
    }

    // Invoked only after a signed event has passed channel and room checks.
    // A short, isolated Node invocation cannot open/close a collector or access app secrets.
    internal async Task<bool> VerifyEulerRoomAsync(string uniqueId, string room, bool live, CancellationToken ct)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct, _shutdownCts.Token);
        deadline.CancelAfter(TimeSpan.FromSeconds(6));
        Process? proc = null;
        try
        {
            var script = ResolveWorkerScript();
            var psi = new ProcessStartInfo("node")
            {
                WorkingDirectory = Path.GetDirectoryName(script)!,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            foreach (var arg in new[] { script, "--verify-room", uniqueId, room }) psi.ArgumentList.Add(arg);
            var platform = new[] { "PATH", "SystemRoot", "WINDIR", "HOME", "USERPROFILE", "TMP", "TEMP" };
            foreach (var k in psi.Environment.Keys.ToArray())
                if (!platform.Contains(k, StringComparer.OrdinalIgnoreCase)) psi.Environment.Remove(k);
            proc = Process.Start(psi);
            if (proc is null) return false;
            var output = proc.StandardOutput.ReadToEndAsync(deadline.Token);
            var errors = proc.StandardError.ReadToEndAsync(deadline.Token);
            await Task.WhenAll(output, errors, proc.WaitForExitAsync(deadline.Token));
            return proc.ExitCode == 0 && string.Equals(output.Result.Trim(), live ? "live" : "ended", StringComparison.Ordinal);
        }
        catch (Exception ex) when (ex is OperationCanceledException or System.ComponentModel.Win32Exception
            or RuleException or IOException or InvalidOperationException)
        {
            return false;
        }
        finally
        {
            if (proc is not null)
            {
                try
                {
                    if (!proc.HasExited) proc.Kill();
                }
                catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException) { }
                proc.Dispose();
            }
        }
    }

    internal async Task<bool> ConnectFromEulerAsync(int channelId, string uniqueId, string room, CancellationToken ct)
    {
        await _controlLock.WaitAsync(ct);
        try
        {
            if (_states.Values.Any(x=>x.ChannelId==channelId &&
                (x.Status is "connecting" or "connected" or "disconnected" ||
                 (x.Status=="error" && x.EulerRoom==room)))) return false;
            // Recheck the persisted channel before creating a worker. No upsert here.
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDb>();
            if (!await db.LiveChannels.AsNoTracking().AnyAsync(x=>x.Id==channelId && x.Enabled &&
                x.ArchivedAt==null && x.Username.ToLower()==uniqueId, ct)) return false;
            await ConnectCoreAsync(channelId, uniqueId, room, ct);
            return true;
        }
        finally { _controlLock.Release(); }
    }

    internal async Task<bool> EndFromEulerAsync(int channelId, string uniqueId, string room, DateTime endedAt, CancellationToken ct)
    {
        await _controlLock.WaitAsync(ct);
        try
        {
            if (!_states.TryGetValue(uniqueId, out var state) || state.ChannelId!=channelId ||
                state.EulerRoom!=room || state.Status=="idle") return false;
            _states[uniqueId] = state with { Status="idle", Error="", UpdatedAt=DateTime.UtcNow };
            if (_process is { HasExited: false })
                await SendCommandAsync(new { cmd="disconnect", uniqueId, endRoom=room, endedAt, connectionId=state.ConnectionId }, ct);
            AppendLog($"Euler báo kết thúc LIVE @{uniqueId}.");
        }
        finally { _controlLock.Release(); }
        await EndSessionAsync(uniqueId, room, endedAt, ct, channelId);
        return true;
    }

    private async Task<DirectChannelState> ConnectCoreAsync(int channelId, string rawUniqueId, string expectedRoom, CancellationToken ct)
    {
        Need(LiveIntake.Open(cfg, env), "Chức năng thu thập TikTok LIVE đang tắt.");
        var uniqueId = NormalizeHandle(rawUniqueId);
        var state = new DirectChannelState(channelId, uniqueId, "connecting", "", "", DateTime.UtcNow, expectedRoom,
            expectedRoom.Length==0 ? "" : Guid.NewGuid().ToString("N"));
        _states[uniqueId] = state;
        AppendLog($"Đang kết nối @{uniqueId}...");

        try
        {
            await SendCommandAsync(new { cmd = "connect", uniqueId, expectedRoom, connectionId=state.ConnectionId }, ct);
            return _states.GetValueOrDefault(uniqueId, state);
        }
        catch (Exception ex)
        {
            var errState = state with { Status = "error", Error = ex.Message, UpdatedAt = DateTime.UtcNow };
            _states[uniqueId] = errState;
            AppendLog($"Lỗi khởi chạy kết nối @{uniqueId}: {ex.Message}");
            throw;
        }
    }

    internal async Task StopAutomaticChannelAsync(int channelId, string handle, CancellationToken ct)
    {
        await _controlLock.WaitAsync(ct);
        try
        {
            if (_states.TryGetValue(handle, out var state) && state.ChannelId==channelId && state.EulerRoom.Length>0 &&
                state.Status!="idle") await DisconnectCoreAsync(handle,ct);
        }
        finally { _controlLock.Release(); }
    }

    internal async Task DisconnectAsync(string? rawUniqueId = null, CancellationToken ct = default)
    {
        await _controlLock.WaitAsync(ct);
        try { await DisconnectCoreAsync(rawUniqueId, ct); }
        finally { _controlLock.Release(); }
    }

    private async Task DisconnectCoreAsync(string? rawUniqueId, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(rawUniqueId))
        {
            var activeKeys = _states.Values
                .Where(x => x.Status is "connecting" or "connected" or "disconnected" or "error")
                .Select(x => x.UniqueId)
                .ToArray();
            foreach (var key in activeKeys)
            {
                if (_states.TryGetValue(key, out var cur))
                    _states[key] = cur with { Status = "idle", Error = "", UpdatedAt = DateTime.UtcNow };
            }
            if (_process is { HasExited: false })
                await SendCommandAsync(new { cmd = "disconnect", uniqueId = "" }, ct);
            AppendLog("Đã ngắt kết nối tất cả kênh TikTok LIVE.");
            return;
        }

        var uniqueId = NormalizeHandle(rawUniqueId);
        if (_states.TryGetValue(uniqueId, out var current))
            _states[uniqueId] = current with { Status = "idle", Error = "", UpdatedAt = DateTime.UtcNow };

        if (_process is { HasExited: false })
            await SendCommandAsync(new { cmd = "disconnect", uniqueId }, ct);
        AppendLog($"Đã gửi lệnh ngắt kết nối @{uniqueId}.");
    }

    internal async Task RemoveChannelAsync(int channelId)
    {
        foreach (var state in _states.Values.Where(s => s.ChannelId == channelId).ToArray())
        {
            await DisconnectAsync(state.UniqueId);
            _states.TryRemove(state.UniqueId, out _);
        }
    }

    private string ResolveWorkerScript()
    {
        if (env.IsDevelopment())
        {
            var overridePath = cfg["Live:WorkerScript"];
            if (!string.IsNullOrWhiteSpace(overridePath))
            {
                var full = Path.GetFullPath(overridePath);
                if (File.Exists(full)) return full;
                throw new RuleException("Không tìm thấy worker script thử nghiệm.");
            }
        }

        string[] dirs = [
            Path.Combine(AppContext.BaseDirectory, "live-worker"),
            Path.GetFullPath(Path.Combine(env.ContentRootPath, "live-worker")),
            Path.GetFullPath(Path.Combine(env.ContentRootPath, "..", "..", "live-worker"))
        ];
        var ready = dirs.FirstOrDefault(d =>
            File.Exists(Path.Combine(d, "index.mjs")) &&
            Directory.Exists(Path.Combine(d, "node_modules", "tiktok-live-connector")));
        if (ready != null) return Path.Combine(ready, "index.mjs");

        var fallback = dirs.FirstOrDefault(d => File.Exists(Path.Combine(d, "index.mjs")));
        if (fallback != null)
            throw new RuleException("Chưa cài thư viện tiktok-live-connector trong live-worker (chạy npm install).");
        throw new RuleException("Không tìm thấy module live-worker/index.mjs.");
    }

    private void EnsureProcessStarted()
    {
        if (_process is { HasExited: false } && _stdin != null) return;

        var script = ResolveWorkerScript();
        var workDir = Path.GetDirectoryName(script)!;
        var psi = new ProcessStartInfo
        {
            FileName = "node",
            Arguments = $"\"{script}\"",
            WorkingDirectory = workDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardInputEncoding = new UTF8Encoding(false),
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };

        psi.Environment.Remove("EulerWebhook__Secret");
        psi.Environment.Remove("EulerAlerts__ApiKey");
        Process proc;
        try
        {
            proc = Process.Start(psi) ?? throw new RuleException("Không khởi động được tiến trình Node.js live-worker.");
        }
        catch (Exception ex) when (ex is not RuleException)
        {
            throw new RuleException("Máy chủ chưa cài Node.js hoặc không khởi chạy được live-worker.");
        }

        _process = proc;
        _stdin = proc.StandardInput;
        _stdin.AutoFlush = true;
        _stdoutTask = Task.Run(() => ReadStdoutLoopAsync(proc, _shutdownCts.Token), CancellationToken.None);
        _stderrTask = Task.Run(() => ReadStderrLoopAsync(proc, _shutdownCts.Token), CancellationToken.None);
    }

    private async Task SendCommandAsync(object payload, CancellationToken ct)
    {
        await _procLock.WaitAsync(ct);
        try
        {
            EnsureProcessStarted();
            var json = JsonSerializer.Serialize(payload);
            await _stdin!.WriteLineAsync(json.AsMemory(), ct);
            await _stdin.FlushAsync(ct);
        }
        finally
        {
            _procLock.Release();
        }
    }

    private async Task StopProcessAsync()
    {
        await _procLock.WaitAsync(CancellationToken.None);
        try
        {
            var proc = _process;
            var stdin = _stdin;
            _process = null;
            _stdin = null;

            if (stdin != null)
            {
                try { await stdin.WriteLineAsync("{\"cmd\":\"stop\"}"); await stdin.FlushAsync(); } catch { }
                try { stdin.Close(); } catch { }
            }
            if (proc != null)
            {
                try
                {
                    if (!proc.HasExited)
                    {
                        using var waitCts = new CancellationTokenSource(TimeSpan.FromSeconds(3));
                        try { await proc.WaitForExitAsync(waitCts.Token); } catch { }
                        if (!proc.HasExited) proc.Kill(entireProcessTree: true);
                    }
                }
                catch { }
                finally { proc.Dispose(); }
            }
            if (_stdoutTask != null) { try { await _stdoutTask; } catch { } }
            if (_stderrTask != null) { try { await _stderrTask; } catch { } }
        }
        finally
        {
            _procLock.Release();
        }
    }

    private async Task ReadStdoutLoopAsync(Process proc, CancellationToken ct)
    {
        try
        {
            while (!ct.IsCancellationRequested)
            {
                var line = await proc.StandardOutput.ReadLineAsync(ct);
                if (line == null) break;
                if (string.IsNullOrWhiteSpace(line)) continue;
                try
                {
                    using var doc = JsonDocument.Parse(line);
                    await HandleWorkerMessageAsync(doc.RootElement, ct);
                }
                catch (Exception ex) when (!ct.IsCancellationRequested)
                {
                    log.LogWarning("DirectLive worker message error ({Type})", ex.GetType().Name);
                }
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex)
        {
            log.LogWarning("DirectLive stdout reader stopped ({Type})", ex.GetType().Name);
        }
        finally
        {
            if (!ct.IsCancellationRequested)
            {
                foreach (var kv in _states.ToArray())
                {
                    if (kv.Value.Status is "connecting" or "connected" or "disconnected")
                    {
                        _states.TryUpdate(kv.Key, kv.Value with
                        {
                            Status = "error",
                            Error = "Tiến trình kết nối LIVE đã dừng đột ngột.",
                            UpdatedAt = DateTime.UtcNow
                        }, kv.Value);
                    }
                }
            }
        }
    }

    private async Task ReadStderrLoopAsync(Process proc, CancellationToken ct)
    {
        try
        {
            while (!ct.IsCancellationRequested)
            {
                var line = await proc.StandardError.ReadLineAsync(ct);
                if (line == null) break;
                if (!string.IsNullOrWhiteSpace(line))
                    AppendLog("[worker] " + line.Trim());
            }
        }
        catch (OperationCanceledException) { }
        catch { }
    }

    private async Task HandleWorkerMessageAsync(JsonElement root, CancellationToken ct)
    {
        if (!root.TryGetProperty("t", out var typeEl)) return;
        var msgType = typeEl.GetString() ?? "";
        var uniqueId = root.TryGetProperty("uniqueId", out var uEl) ? (uEl.GetString() ?? "").Trim().ToLowerInvariant() : "";

        var connectionId = root.TryGetProperty("connectionId", out var cid) ? (cid.GetString() ?? "") : "";
        switch (msgType)
        {
            case "log":
            {
                var msg = root.TryGetProperty("message", out var mEl) ? mEl.GetString() : "";
                if (!string.IsNullOrWhiteSpace(msg)) AppendLog(msg);
                break;
            }
            case "status":
            {
                var status = root.TryGetProperty("status", out var sEl) ? (sEl.GetString() ?? "idle") : "idle";
                var roomId = root.TryGetProperty("roomId", out var rEl) ? (rEl.GetString() ?? "") : "";
                var error = root.TryGetProperty("error", out var eEl) ? (eEl.GetString() ?? "") : "";
                if (!_states.TryGetValue(uniqueId, out var cur) || cur.ConnectionId != connectionId) return;
                if (cur.Status == "idle" && status != "idle") return;
                if (cur.EulerRoom.Length>0 && status=="connected" && roomId!=cur.EulerRoom) return;
                var next = cur with
                {
                    Status = status,
                    RoomId = string.IsNullOrEmpty(roomId) ? cur.RoomId : roomId,
                    Error = error,
                    UpdatedAt = DateTime.UtcNow
                };
                if (!_states.TryUpdate(uniqueId, next, cur)) return;

                if (status == "connected" && !string.IsNullOrWhiteSpace(next.RoomId))
                {
                    DateTime? startTime = ParseOptionalStartTime(root);
                    await EnsureSessionAsync(next.ChannelId, uniqueId, next.RoomId, startTime, ct, connectionId);
                }
                break;
            }
            case "event":
            {
                if (_states.TryGetValue(uniqueId, out var state) && state.Status != "idle" && state.ConnectionId==connectionId &&
                    root.TryGetProperty("kind", out var kind) && kind.GetString() is ("Comment" or "Join" or "Gift" or "Follow" or "Share"))
                    await IngestEventAsync(root, uniqueId, ct, connectionId);
                break;
            }
            case "end":
            {
                var roomId = root.TryGetProperty("roomId", out var rEl) ? (rEl.GetString() ?? "") : "";
                var endedAt = root.TryGetProperty("endedAt", out var eEl) && DateTime.TryParse(eEl.GetString(), CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal, out var dt)
                    ? dt
                    : DateTime.UtcNow;
                if (!_states.TryGetValue(uniqueId, out var current) || current.ConnectionId!=connectionId ||
                    (current.EulerRoom.Length>0 && current.EulerRoom!=roomId)) return;
                await EndSessionAsync(uniqueId, roomId, endedAt, ct, current.ChannelId);
                break;
            }
        }
    }

    private static DateTime? ParseOptionalStartTime(JsonElement root)
    {
        if (!root.TryGetProperty("startTime", out var stEl) || stEl.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
            return null;
        long raw = 0;
        if (stEl.ValueKind == JsonValueKind.Number && stEl.TryGetInt64(out var n)) raw = n;
        else if (stEl.ValueKind == JsonValueKind.String && long.TryParse(stEl.GetString(), out var s)) raw = s;
        if (raw <= 0) return null;
        var ms = raw < 1_000_000_000_000L ? raw * 1000L : raw;
        try
        {
            var dt = DateTimeOffset.FromUnixTimeMilliseconds(ms).UtcDateTime;
            return dt.Year >= 2020 && dt <= DateTime.UtcNow.AddMinutes(5) ? dt : null;
        }
        catch { return null; }
    }

    private async Task EnsureSessionAsync(int channelId, string uniqueId, string roomId, DateTime? startTime, CancellationToken ct, string connectionId)
    {
        if (!LiveIntake.Open(cfg, env)) return;
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (connectionId.Length>0 && !CurrentEulerConnection(uniqueId, roomId, connectionId)) return;
        var channel = await ResolveChannelAsync(db, channelId, uniqueId, ct);
        if (channel == null || !channel.Enabled) return;

        var existing = await db.LiveSessions.SingleOrDefaultAsync(s => s.LiveChannelId == channel.Id && s.ExternalRoomId == roomId, ct);
        if (existing != null) return;

        var start = startTime ?? DateTime.UtcNow;
        if (start > DateTime.UtcNow) start = DateTime.UtcNow;
        db.LiveSessions.Add(new LiveSession
        {
            LiveChannelId = channel.Id,
            ExternalRoomId = Required(roomId, 160),
            StartedAt = start
        });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    private bool CurrentEulerConnection(string uniqueId, string roomId, string connectionId) =>
        _states.TryGetValue(uniqueId, out var state) && state.Status!="idle" &&
        state.ConnectionId==connectionId && state.EulerRoom==roomId;

    private async Task IngestEventAsync(JsonElement root, string uniqueId, CancellationToken ct, string connectionId)
    {
        if (!LiveIntake.Open(cfg, env)) return;
        var roomId = root.TryGetProperty("roomId", out var rEl) ? (rEl.GetString() ?? "").Trim() : "";
        if (string.IsNullOrEmpty(roomId)) roomId = "room-" + uniqueId;

        var curChannelId = _states.TryGetValue(uniqueId, out var cur) ? cur.ChannelId : 0;

        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        await using var tx = await db.Database.BeginTransactionAsync(ct);

        if (connectionId.Length>0 && !CurrentEulerConnection(uniqueId, roomId, connectionId)) return;
        var channel = await ResolveChannelAsync(db, curChannelId, uniqueId, ct);
        if (channel == null || !channel.Enabled) return;

        var clientId = "direct/" + channel.Id;
        var client = await db.IntegrationClients.FindAsync([clientId], ct);
        if (client == null)
        {
            client = new IntegrationClient
            {
                Id = clientId,
                LiveChannelId = channel.Id,
                Name = "Kết nối trực tiếp TikTok LIVE",
                Enabled = false,
                ExpiresAt = DateTime.UtcNow
            };
            db.IntegrationClients.Add(client);
        }

        var session = await db.LiveSessions.SingleOrDefaultAsync(s => s.LiveChannelId == channel.Id && s.ExternalRoomId == roomId, ct);
        if (session == null)
        {
            session = new LiveSession
            {
                LiveChannelId = channel.Id,
                ExternalRoomId = Required(roomId, 160),
                StartedAt = DateTime.UtcNow
            };
            db.LiveSessions.Add(session);
            await db.SaveChangesAsync(ct);
        }

        var occurredAt = root.TryGetProperty("occurredAt", out var oEl) &&
                         DateTime.TryParse(oEl.GetString(), CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal, out var parsed)
            ? parsed
            : DateTime.UtcNow;
        if (occurredAt > DateTime.UtcNow) occurredAt = DateTime.UtcNow;
        if (occurredAt < session.StartedAt) occurredAt = session.StartedAt;
        if (session.EndedAt != null && occurredAt > session.EndedAt) {
            if (connectionId.Length>0) return;
            if (await ManuallyClosed(db, session.Id, ct)) return;
            session.EndedAt = null;
        }

        var ev = new EventInput(
            SourceEventId: root.GetProperty("sourceEventId").GetString() ?? "",
            ExternalUserId: root.TryGetProperty("externalUserId", out var eu) ? eu.GetString() : null,
            Username: root.TryGetProperty("username", out var un) ? un.GetString() : null,
            DisplayName: root.TryGetProperty("displayName", out var dn) ? dn.GetString() : null,
            Kind: root.TryGetProperty("kind", out var k) ? k.GetString() ?? "" : "",
            Content: root.TryGetProperty("content", out var co) ? co.GetString() : "",
            OccurredAt: occurredAt,
            Origin: LiveIntake.Sandbox(cfg, env) ? "QA" : "Authorized",
            AvatarUrl: root.TryGetProperty("avatarUrl", out var av) ? av.GetString() : null,
            SourceTimeKnown: root.TryGetProperty("sourceTimeKnown", out var st) && st.ValueKind == JsonValueKind.True
        );

        await LiveIntake.Enqueue(db, session, client, [ev], cfg, env);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    private async Task EndSessionAsync(string uniqueId, string roomId, DateTime endedAt, CancellationToken ct, int curChannelId)
    {
        if (!LiveIntake.Open(cfg, env) || string.IsNullOrWhiteSpace(roomId)) return;

        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        var channel = await ResolveChannelAsync(db, curChannelId, uniqueId, ct);
        if (channel == null) return;

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var session = await db.LiveSessions.SingleOrDefaultAsync(s => s.LiveChannelId == channel.Id && s.ExternalRoomId == roomId, ct);
        if (session == null || session.EndedAt != null) return;

        var maxEvent = await db.LiveComments
            .Where(x => x.LiveSessionId == session.Id)
            .MaxAsync(x => (DateTime?)x.OccurredAt, ct);
        var end = endedAt > DateTime.UtcNow ? DateTime.UtcNow : endedAt;
        if (end < session.StartedAt) end = session.StartedAt;
        if (maxEvent.HasValue && end < maxEvent.Value) end = maxEvent.Value;
        session.EndedAt = end;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    private static async Task<LiveChannel?> ResolveChannelAsync(AppDb db, int channelId, string uniqueId, CancellationToken ct)
    {
        if (channelId > 0)
        {
            var byId = await db.LiveChannels.FindAsync([channelId], ct);
            if (byId != null) return byId;
        }
        if (string.IsNullOrWhiteSpace(uniqueId)) return null;
        return await db.LiveChannels.FirstOrDefaultAsync(
            c => c.Username.ToLower() == uniqueId || c.ChannelExternalId.ToLower() == uniqueId, ct);
    }

    private void AppendLog(string message)
    {
        var line = $"[{DateTimeOffset.Now.ToOffset(TimeSpan.FromHours(7)):HH:mm:ss}] {message}";
        _logs.Enqueue(line);
        while (_logs.Count > 40) _logs.TryDequeue(out _);
    }
}
