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
        // The verified Euler Test target includes _note in these objects. Never
        // treat a diagnostic body as LIVE even if the synthetic flag is true.
        if (Child(root, "_note").ValueKind != JsonValueKind.Undefined ||
            Child(data, "_note").ValueKind != JsonValueKind.Undefined ||
            Child(roomInfo, "_note").ValueKind != JsonValueKind.Undefined ||
            Child(Child(data, "raw"), "_note").ValueKind != JsonValueKind.Undefined ||
            Child(Child(data, "user"), "_note").ValueKind != JsonValueKind.Undefined ||
            LooksLikeTest(Label(root, "newStateLabel")) || LooksLikeTest(Label(root, "previousStateLabel")))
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

        if (!await gate.WaitAsync(0, ct)) return "busy";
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

    // Keep ambiguous events fail-closed; classify only fixed categories for
    // an opt-in, admin-only comparison of authentic Test and LIVE callbacks.
    internal static object DescribeForDiagnostics(JsonElement root)
    {
        var data = Child(root, "data");
        var roomInfo = Child(data, "room_info");
        var user = Child(data, "user");
        var channel = Label(data, "unique_id")?.Trim().TrimStart('@').ToLowerInvariant();
        var creator = Label(user, "unique_id")?.Trim().TrimStart('@').ToLowerInvariant();
        var room = Label(roomInfo, "id");
        return new
        {
            previousState = ReadState(root, "previousState"),
            newState = ReadState(root, "newState"),
            previousLabel = DescribeLabel(Label(root, "previousStateLabel")),
            newLabel = DescribeLabel(Label(root, "newStateLabel")),
            isLive = Child(roomInfo, "is_live").ValueKind switch
                { JsonValueKind.True => (bool?)true, JsonValueKind.False => false, _ => null },
            validRoom = room is not null && Room().IsMatch(room) && room.Any(c => c != '0'),
            validHandle = ValidHandle(channel),
            creatorMatches = creator is null || creator == channel,
            rootNote = DescribeNote(root),
            dataNote = DescribeNote(data),
            roomNote = DescribeNote(roomInfo),
            userNote = DescribeNote(user),
            rawNote = DescribeNote(Child(data, "raw"))
        };
    }

    private static int? ReadState(JsonElement root, string name)
    {
        var value = Child(root, name);
        // Keep only small state-enum values, never identifier-like integers.
        return value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var state)
            && state is >= -1 and <= 32 ? state : null;
    }

    private static string DescribeLabel(string? label) => label?.Trim().ToLowerInvariant() switch
    {
        null => "missing",
        "live" or "online" => "live_label",
        "offline" or "not live" => "offline_label",
        _ => LooksLikeTest(label) ? "test_word" : "other"
    };

    private static string DescribeNote(JsonElement parent) => Child(parent, "_note") switch
    {
        { ValueKind: JsonValueKind.Undefined } => "missing",
        { ValueKind: JsonValueKind.String } note => LooksLikeTest(note.GetString()) ? "test_word" : "other_text",
        _ => "non_text"
    };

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
