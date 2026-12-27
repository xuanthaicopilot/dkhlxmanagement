using System.Security.Cryptography;
using System.Text;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal record RoomInput(string ExternalRoomId, DateTime StartedAt);
internal record CloseRoom(DateTime EndedAt);
internal record GapInput(string ExternalId,DateTime StartedAt,DateTime EndedAt);
internal record EventInput(string SourceEventId, string? ExternalUserId, string? Username, string? DisplayName,
    string Kind, string? Content, DateTime OccurredAt, string Origin, string? AvatarUrl = null, bool SourceTimeKnown = true);
internal record LiveBatch(int SessionId, EventInput[] Events);
internal record InboundMessage(string ExternalConversationId, string Provider, string ExternalMessageId,
    string Content, DateTime OccurredAt, string Origin);
internal static class LiveIntake
{
    internal const string LiveScope = "live.events.write", MessageScope = "messaging.events.write", StatusScope = "integration.status.read";
    internal static bool NumericUserId(string? raw) => raw is { Length: > 0 and <= 40 } &&
        raw.All(c => c is >= '0' and <= '9') && raw.Any(c => c != '0');
    internal static string ValidUserId(string? raw, string? username) {
        var id = raw?.Trim() ?? "";
        return NumericUserId(id) && !string.Equals(id, username?.Trim(), StringComparison.OrdinalIgnoreCase) ? id : "";
    }
    internal static string SafeAvatar(string? raw) => raw is { Length: > 0 and <= 2048 } &&
        Uri.TryCreate(raw, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps && uri.UserInfo.Length == 0 ? raw : "";
    internal static string Hash(string key) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key)));
    internal static bool Sandbox(IConfiguration cfg, IHostEnvironment env) =>
        env.IsDevelopment() && cfg["Live:Mode"] == "Sandbox";
    internal static bool Open(IConfiguration cfg, IHostEnvironment env) =>
        Sandbox(cfg, env) || cfg["Live:Mode"] == "ApprovedImport";

    private static RouteGroupBuilder Gate(WebApplication app, string scope)
    {
        var group = app.MapGroup("/api/intake").RequireRateLimiting("live-intake");
        group.AddEndpointFilter(async (ctx, next) => {
            var http = ctx.HttpContext;
            if (!Open(app.Configuration, app.Environment)) return Results.StatusCode(503);
            if (!http.Request.IsHttps && !(app.Environment.IsDevelopment() && http.Connection.RemoteIpAddress is {} ip && System.Net.IPAddress.IsLoopback(ip)))
                return Results.StatusCode(403);
            var header = http.Request.Headers.Authorization.ToString();
            if (!header.StartsWith("Bearer ", StringComparison.Ordinal) || header.Length > 200) return Results.Unauthorized();
            var parts = header[7..].Split('.');
            if (parts.Length != 2 || parts[0].Length != 32 || parts[1].Length != 64) return Results.Unauthorized();
            var db = http.RequestServices.GetRequiredService<AppDb>();
            var client = await db.IntegrationClients.AsNoTracking().SingleOrDefaultAsync(x => x.Id == parts[0]);
            if (client == null || !client.Enabled || client.ExpiresAt <= DateTime.UtcNow ||
                !CryptographicOperations.FixedTimeEquals(Convert.FromHexString(client.KeyHash), Convert.FromHexString(Hash(parts[1])))) return Results.Unauthorized();
            if (!client.Scopes.Split(' ').Contains(scope)) return Results.StatusCode(403);
            if (!long.TryParse(http.Request.Headers["X-Request-Time"], out var ts) ||
                Math.Abs((decimal)DateTimeOffset.UtcNow.ToUnixTimeSeconds() - ts) > 300) return Results.Unauthorized();
            if (!await db.LiveChannels.AnyAsync(x => x.Id == client.LiveChannelId && x.Enabled && x.ArchivedAt == null)) return Results.StatusCode(403);
            http.Items["client"] = client;
            var used = await db.IntegrationClients.Where(x => x.Id == client.Id && x.Enabled)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.LastUsedAt, DateTime.UtcNow));
            if (used == 0) return Results.Unauthorized();
            return await next(ctx);
        });
        return group;
    }
    internal static IntegrationClient Client(HttpContext http) => (IntegrationClient)http.Items["client"]!;
    internal static void CheckOrigin(string origin, IConfiguration cfg, IHostEnvironment env) =>
        Need(origin == (Sandbox(cfg, env) ? "QA" : "Authorized"), "Nguồn sự kiện không thuộc phạm vi đã bật.");
    internal static DateTime EventTime(DateTime at)
    {
        Need(at.Kind != DateTimeKind.Unspecified, "Thời gian sự kiện cần có múi giờ.");
        var utc = Utc(at);
        Need(utc.Year >= 2020 && utc <= DateTime.UtcNow.AddMinutes(5), "Thời gian sự kiện không hợp lệ.");
        return utc;
    }
    internal static void MapLiveIntake(this WebApplication app)
    {
        var live = Gate(app, LiveScope);
        live.MapGet("/live/channel", async (HttpContext http, AppDb db) => {
            var channelId = Client(http).LiveChannelId;
            return Results.Ok(await db.LiveChannels.Where(c => c.Id == channelId)
                .Select(c => new { c.Id, c.Username }).SingleAsync());
        });
        live.MapPost("/live/sessions", async (RoomInput input, HttpContext http, AppDb db) => {
            var channel = Client(http).LiveChannelId;
            var room = Required(input.ExternalRoomId, 160);
            var start = EventTime(input.StartedAt);
            await using var tx = await db.Database.BeginTransactionAsync();
            var session = await db.LiveSessions.SingleOrDefaultAsync(x => x.LiveChannelId == channel && x.ExternalRoomId == room);
            if (session == null) {
                session = new() { LiveChannelId = channel, ExternalRoomId = room, StartedAt = start };
                db.LiveSessions.Add(session);
                await db.SaveChangesAsync();
            } else if (session.StartedAt != start) return Results.Conflict();
            await tx.CommitAsync();
            return Results.Ok(new { session.Id });
        });
        live.MapPost("/live/sessions/{id:int}/end", async (int id, CloseRoom input, HttpContext http, AppDb db) => {
            await using var tx = await db.Database.BeginTransactionAsync();
            var channel = Client(http).LiveChannelId;
            var s = await db.LiveSessions.SingleOrDefaultAsync(x => x.Id == id && x.LiveChannelId == channel);
            if (s == null) return Results.NotFound();
            var end = EventTime(input.EndedAt);
            Need(end >= s.StartedAt && !await db.LiveComments.AnyAsync(x => x.LiveSessionId == id && x.OccurredAt > end), "Thời gian kết thúc không hợp lệ.");
            if (s.EndedAt != null && s.EndedAt != end) return Results.Conflict();
            s.EndedAt = end;
            await db.SaveChangesAsync(); await tx.CommitAsync();
            return Results.Ok(new { s.Id });
        });
        live.MapPost("/live/sessions/{id:int}/gaps",async(int id,GapInput input,HttpContext http,AppDb db)=>{
            var channel=Client(http).LiveChannelId;
            await using var tx=await db.Database.BeginTransactionAsync();
            if(!await db.LiveSessions.AnyAsync(s=>s.Id==id && s.LiveChannelId==channel))return Results.NotFound();
            var key=Required(input.ExternalId,160);var start=EventTime(input.StartedAt);var end=EventTime(input.EndedAt);
            Need(end>=start,"Khoảng gián đoạn không hợp lệ.");
            var known=await db.LiveGaps.SingleOrDefaultAsync(x=>x.LiveSessionId==id && x.ExternalId==key);
            if(known!=null)return known.StartedAt==start && known.EndedAt==end?Results.Ok(new{duplicate=true}):Results.Conflict();
            db.LiveGaps.Add(new LiveGap{LiveSessionId=id,ExternalId=key,StartedAt=start,EndedAt=end});
            await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok(new{duplicate=false});
        });
        live.MapPost("/live/interactions/batch", async (LiveBatch input, HttpContext http, AppDb db) => {
            var client = Client(http);
            await using var tx = await db.Database.BeginTransactionAsync();
            if (!await db.IntegrationClients.AnyAsync(x => x.Id == client.Id && x.Enabled && x.KeyHash == client.KeyHash) ||
                !await db.LiveChannels.AnyAsync(x => x.Id == client.LiveChannelId && x.Enabled && x.ArchivedAt == null))
                return Results.StatusCode(403);
            var session = await db.LiveSessions.SingleOrDefaultAsync(x => x.Id == input.SessionId && x.LiveChannelId == client.LiveChannelId);
            if (session == null) return Results.NotFound();
            var result = await Enqueue(db, session, client, input.Events, app.Configuration, app.Environment);
            await tx.CommitAsync();
            return Results.Ok(result);
        });
        Gate(app, MessageScope).MapPost("/messaging/events", CustomerCare.Receive);
        Gate(app, StatusScope).MapGet("/status", (HttpContext http) => Results.Ok(new { channelId = Client(http).LiveChannelId, sendingEnabled = false }));
    }

    internal static async Task<object> Enqueue(AppDb db, LiveSession session, IntegrationClient client,
        EventInput[] events, IConfiguration cfg, IHostEnvironment env)
    {
        Need(events is { Length: > 0 and <= 100 }, "Mỗi lô gồm 1–100 sự kiện.");
        var keys = events.Select(e => Required(e?.SourceEventId, 160)).Distinct().ToArray();
        var known = await db.LiveInteractions.Where(x => x.LiveSessionId == session.Id && keys.Contains(x.SourceEventId)).ToDictionaryAsync(x => x.SourceEventId);
        var added = 0;
        var ignored = 0;
        foreach (var e in events) {
            CheckOrigin(e.Origin, cfg, env);
            var kind = Choice(e.Kind, ["Comment","Follow","Share","Like","Gift","Join"]);
            // Like is intentionally not a customer-intake event; preserve historical rows.
            if (kind == "Like") { ignored++; continue; }
            var when = EventTime(e.OccurredAt);
            Need(when >= session.StartedAt && (session.EndedAt == null || when <= session.EndedAt), "Sự kiện nằm ngoài phiên.");
            Need((e.Content?.Length ?? 0) <= 3000, "Nội dung quá dài.");
            var item = new LiveInteraction { LiveSessionId = session.Id, ClientId = client.Id, SourceEventId = Required(e.SourceEventId,160),
                ExternalUserId = ValidUserId(e.ExternalUserId,e.Username),
                Username = Text(e.Username,100), DisplayName = Text(e.DisplayName,160), AvatarUrl = SafeAvatar(e.AvatarUrl), Kind = kind,
                Content = e.Content ?? "", OccurredAt = when };
            if (kind == "Comment") Need(!string.IsNullOrWhiteSpace(item.Content), "Bình luận trống.");
            if (known.TryGetValue(item.SourceEventId, out var old)) {
                // Provider event ID is immutable; profile fields and arrival-time fallback are not.
                if (old.Kind != kind || old.ExternalUserId != item.ExternalUserId || old.Content != item.Content ||
                    (e.SourceTimeKnown && old.OccurredAt != when))
                    throw new ConflictException("ID sự kiện đã có nội dung khác.");
                continue;
            }
            known.Add(item.SourceEventId, item);
            db.LiveInteractions.Add(item);
            added++;
        }
        if (added > 0) {
            if (await db.LiveInteractions.CountAsync(x => x.State == "Pending") + added > 10000)
                throw new ConflictException("Hàng đợi đầy. Thử lại với cùng ID sự kiện.");
            await db.LiveChannels.Where(x => x.Id == session.LiveChannelId).ExecuteUpdateAsync(s => s.SetProperty(x => x.LastReceivedAt, DateTime.UtcNow));
            await db.SaveChangesAsync();
        }
        var duplicates = events.Length - added - ignored;
        if (ignored > 0) return new { accepted = added, duplicates, ignored };
        return new { accepted = added, duplicates };
    }
}
