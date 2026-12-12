using System.Text.Json;
using System.Text.RegularExpressions;
using DKHLX.Web.Data;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Services;

internal sealed partial class EulerLiveLifecycle(IConfiguration cfg, IHostEnvironment env, DirectLiveService direct, EulerChannelPolicy policy)
{
    private readonly SemaphoreSlim gate = new(1, 1);
    private readonly Dictionary<(int, string), DateTimeOffset> ended = new();
    private readonly Dictionary<(int, string), DateTimeOffset> started = new();
    private readonly Dictionary<(int, string, bool), DateTimeOffset> proofAttempts = new();

    internal static bool ValidHandle(string? value) => value!=null && Handle().IsMatch(value);

    internal async Task<IResult> AdminChangeAsync(Func<Task<IResult>> action, CancellationToken ct)
    {
        await gate.WaitAsync(ct);
        try { return await action(); }
        finally { gate.Release(); }
    }

    internal async Task<string> RouteAsync(JsonElement root, AppDb db, CancellationToken ct)
    {
        if (!cfg.GetValue<bool>("EulerWebhook:AutoConnect")) return "capture_only";
        if (!Api.LiveIntake.Open(cfg, env)) return "intake_disabled";
        var data = Child(root, "data");
        var roomInfo = Child(data, "room_info");
        // Euler's real and Test events can both contain descriptive _note fields.
        // Keep explicit diagnostics blocked; ambiguous notes are only hints, not proof.
        var notes = new[] { Child(roomInfo, "_note"), Child(Child(data, "raw"), "_note"),
            Child(Child(data, "user"), "_note") };
        if (HasNote(root) || HasNote(data) ||
            LooksLikeTest(Label(root, "newStateLabel")) || LooksLikeTest(Label(root, "previousStateLabel")) ||
            notes.Any(n => n.ValueKind == JsonValueKind.String && LooksLikeTest(n.GetString())))
            return "test_ignored";
        var noteContainers = new[] { roomInfo, Child(data, "raw"), Child(data, "user") };
        if (noteContainers.Any(n => n.ValueKind == JsonValueKind.Object &&
            n.EnumerateObject().Count(p => p.NameEquals("_note")) > 1)) return "test_ignored";
        var needsProof = notes.Any(n => n.ValueKind != JsonValueKind.Undefined);
        if (needsProof && (!cfg.GetValue<bool>("EulerWebhook:VerifyNotedEvents") ||
            notes.Any(n => n.ValueKind is not (JsonValueKind.String or JsonValueKind.Undefined))))
            return "test_ignored";

        var channelName = Label(data, "unique_id")?.Trim().TrimStart('@').ToLowerInvariant();
        var userName = Label(Child(data,"user"),"unique_id")?.Trim().TrimStart('@').ToLowerInvariant();
        var live = Child(roomInfo,"is_live").ValueKind;
        var room = Label(roomInfo,"id");
        if (channelName is null || !Handle().IsMatch(channelName) || (userName is not null && userName != channelName) ||
            live is not (JsonValueKind.True or JsonValueKind.False) || !HasTransition(root))
            return "event_unrecognized";
        if (room is null || !Room().IsMatch(room) || room.All(c => c=='0'))
            return live == JsonValueKind.False ? "stop_room_missing" : "event_unrecognized";

        if (needsProof && (userName != channelName || !CanonicalTransition(root, live == JsonValueKind.True)))
            return "event_unrecognized";

        // Two channels may transition simultaneously. Allow signed candidate
        // transitions to wait for one bounded proof before asking Euler to retry.
        var wait = needsProof ? TimeSpan.FromSeconds(7) : TimeSpan.Zero;
        if (!await gate.WaitAsync(wait, ct)) return "busy";
        try
        {
            var ids = await db.LiveChannels.AsNoTracking()
                .Where(c => c.Enabled && c.ArchivedAt == null && c.Username.ToLower() == channelName)
                .Select(c => c.Id).Take(2).ToListAsync(ct);
            if (ids.Count != 1) return "channel_not_enabled";
            var id = ids[0];
            if (!policy.Has(id, channelName)) return "channel_not_allowed";
            var now = DateTimeOffset.UtcNow;
            foreach (var key in ended.Where(p => p.Value < now.AddHours(-2)).Select(p => p.Key).ToArray()) ended.Remove(key);
            foreach (var key in started.Where(p => p.Value < now.AddHours(-2)).Select(p => p.Key).ToArray()) started.Remove(key);
            if (needsProof)
            {
                var goingLive = live == JsonValueKind.True;
                if (goingLive && started.ContainsKey((id,room))) return "already_active";
                if (ended.ContainsKey((id,room))) return goingLive ? "already_ended" : "stop_no_match";
                if (goingLive && await db.LiveSessions.AsNoTracking().AnyAsync(
                    s => s.LiveChannelId == id && s.ExternalRoomId == room && s.EndedAt != null, ct))
                    return "already_ended";
                foreach (var key in proofAttempts.Where(p => p.Value < now.AddSeconds(-15)).Select(p => p.Key).ToArray())
                    proofAttempts.Remove(key);
                var proofKey = (id, room, goingLive);
                if (proofAttempts.ContainsKey(proofKey) || proofAttempts.Count >= 16) return "room_unconfirmed";
                proofAttempts[proofKey] = now;
                if (!await direct.VerifyEulerRoomAsync(channelName, room, goingLive, ct)) return "room_unconfirmed";
                ct.ThrowIfCancellationRequested();
            }
            if (live == JsonValueKind.False)
            {
                if (ended.Count < 512) ended[(id,room)] = now;
                return await direct.EndFromEulerAsync(id, channelName, room, now.UtcDateTime, ct) ? "stop_requested" : "stop_no_match";
            }
            if (ended.ContainsKey((id,room)) || await db.LiveSessions.AsNoTracking().AnyAsync(
                s => s.LiveChannelId == id && s.ExternalRoomId == room && s.EndedAt != null, ct))
                return "already_ended";
            if (started.ContainsKey((id,room))) return "already_active";
            if (started.Count >= 512) return "busy";
            if (!await direct.ConnectFromEulerAsync(id, channelName, room, ct)) return "already_active";
            started[(id,room)] = now;
            return "start_requested";
        }
        finally { gate.Release(); }
    }

    private static bool HasNote(JsonElement item) =>
        item.ValueKind == JsonValueKind.Object && item.EnumerateObject().Any(p => p.NameEquals("_note"));

    private static bool CanonicalTransition(JsonElement root, bool live)
    {
        var before = Child(root, "previousState");
        var after = Child(root, "newState");
        if (!before.TryGetInt32(out var oldState) || !after.TryGetInt32(out var newState)) return false;
        var oldLabel = Label(root, "previousStateLabel")?.Trim().ToLowerInvariant();
        var newLabel = Label(root, "newStateLabel")?.Trim().ToLowerInvariant();
        static bool IsOnline(string? s) => s is "live" or "online";
        static bool IsOffline(string? s) => s is "offline" or "not live";
        return live
            ? oldState == 2 && newState == 1 && IsOffline(oldLabel) && IsOnline(newLabel)
            : oldState == 1 && newState == 2 && IsOnline(oldLabel) && IsOffline(newLabel);
    }

    private static bool HasTransition(JsonElement root)
    {
        var oldValue = Child(root, "previousState");
        var newValue = Child(root, "newState");
        return oldValue.ValueKind == JsonValueKind.Number && oldValue.TryGetInt32(out var oldState) &&
            newValue.ValueKind == JsonValueKind.Number && newValue.TryGetInt32(out var newState) && oldState != newState;
    }
    private static bool LooksLikeTest(string? label) => label is not null && TestLabel().IsMatch(label);

    private static JsonElement Child(JsonElement parent, string name)
    {
        if (parent.ValueKind != JsonValueKind.Object) return default;
        var found = false;
        JsonElement value = default;
        foreach (var p in parent.EnumerateObject())
        {
            if (!p.NameEquals(name)) continue;
            if (found) return default;
            found = true;
            value = p.Value;
        }
        return value;
    }
    private static string? Label(JsonElement parent, string field)
    {
        var value = Child(parent,field);
        return value.ValueKind == JsonValueKind.String ? value.GetString() : null;
    }

    [GeneratedRegex("^[a-z0-9._]{1,24}$")]
    private static partial Regex Handle();
    [GeneratedRegex("^[0-9]{5,32}$")]
    private static partial Regex Room();
    [GeneratedRegex(@"(^|[^a-z])(?:test|mock|demo|sample|dry.?run)([^a-z]|$)",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant)]
    private static partial Regex TestLabel();
}
