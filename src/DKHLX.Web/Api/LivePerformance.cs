using DKHLX.Web.Data;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal static class LivePerformance
{
    private const int MaxSessions = 5000;
    private const int PageSize = 24;
    private static readonly TimeSpan Vietnam = TimeSpan.FromHours(7);
    private static DateOnly LocalDay(DateTime utc) => DateOnly.FromDateTime(utc + Vietnam);
    private static DateTime UtcStart(DateOnly day) => day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc) - Vietnam;

    private sealed record SessionRow(int Id, int LiveChannelId, string Channel, DateTime StartedAt, DateTime? EndedAt,
        int Comments, int Commenters, int RepeatCommenters, int UnidentifiedComments, int GapCount,
        double? DurationMinutes, long RateComments, double RateMinutes, string Quality)
    {
        public double? CommentsPerMinute => RateMinutes <= 0 ? null : RateComments / RateMinutes;
        public double? RepeatRate => Commenters == 0 ? null : (double)RepeatCommenters / Commenters;
    }

    private static object Summary(IEnumerable<SessionRow> source)
    {
        var rows = source.ToArray();
        var minutes = rows.Sum(x => x.RateMinutes);
        var rateComments = rows.Sum(x => x.RateComments);
        var commenters = rows.Sum(x => (long)x.Commenters);
        var repeat = rows.Sum(x => (long)x.RepeatCommenters);
        return new
        {
            sessions = rows.Length, comments = rows.Sum(x => (long)x.Comments), commenters, repeatCommenters = repeat,
            unidentifiedComments = rows.Sum(x => (long)x.UnidentifiedComments),
            eligibleSessions = rows.Count(x => x.RateMinutes > 0), rateMinutes = minutes, rateComments,
            commentsPerMinute = minutes == 0 ? (double?)null : rateComments / minutes,
            repeatRate = commenters == 0 ? (double?)null : (double)repeat / commenters
        };
    }

    private static DateOnly Bucket(DateOnly day, string mode) => mode switch
    {
        "week" => day.AddDays(-(((int)day.DayOfWeek + 6) % 7)),
        "month" => new DateOnly(day.Year, day.Month, 1),
        _ => day
    };

    private static DateOnly Next(DateOnly start, string mode) => mode switch
    {
        "week" => start.AddDays(7),
        "month" => start.AddMonths(1),
        _ => start.AddDays(1)
    };

    internal static async Task<IResult> Read(AppDb db, DateOnly? from, DateOnly? to, int? channel, string? group, int? page, CancellationToken ct)
    {
        var end = to ?? LocalDay(DateTime.UtcNow);
        Need(end.Year is >= 2000 and < 9999, "Ngày kết thúc không hợp lệ.");
        var start = from ?? end.AddDays(-13);
        Need(start.Year >= 2000 && start <= end && end.DayNumber - start.DayNumber <= 365,
            "Chọn khoảng ngày hợp lệ, tối đa 366 ngày.");
        var mode = Choice(group ?? "day", ["day", "week", "month"]);
        Need(channel is null or > 0, "Kênh không hợp lệ.");
        var channels = await db.LiveChannels.AsNoTracking().OrderBy(x => x.DisplayName).ThenBy(x => x.Id)
            .Select(x => new { x.Id, x.DisplayName, x.Username, archived = x.ArchivedAt != null }).ToListAsync(ct);
        Need(channel == null || channels.Any(x => x.Id == channel), "Kênh không tồn tại.");
        var names = channels.ToDictionary(x => x.Id, x => string.IsNullOrWhiteSpace(x.DisplayName)
            ? (string.IsNullOrWhiteSpace(x.Username) ? $"Kênh #{x.Id}" : $"@{x.Username}") : x.DisplayName);
        var earliest = UtcStart(start);
        var exclusiveEnd = UtcStart(end.AddDays(1));
        var query = db.LiveSessions.AsNoTracking().Where(s =>
            s.StartedAt >= earliest && s.StartedAt < exclusiveEnd && (channel == null || s.LiveChannelId == channel));
        var sessions = await query.OrderByDescending(s => s.StartedAt).ThenByDescending(s => s.Id)
            .Take(MaxSessions + 1).ToListAsync(ct);
        Need(sessions.Count <= MaxSessions, "Có quá nhiều phiên. Hãy thu hẹp khoảng ngày hoặc chọn kênh.");
        var activity = await (from c in db.LiveComments.AsNoTracking()
                              join s in query on c.LiveSessionId equals s.Id
                              group new { c, s } by new { c.LiveSessionId, c.ExternalUserId } into g
                              select new
                              {
                                  g.Key.LiveSessionId, g.Key.ExternalUserId, Count = g.Count(),
                                  Timed = g.Sum(x => x.s.EndedAt != null && x.c.OccurredAt >= x.s.StartedAt && x.c.OccurredAt <= x.s.EndedAt ? 1 : 0)
                              }).ToListAsync(ct);
        var activityBySession = activity.ToLookup(x => x.LiveSessionId);
        var gaps = await db.LiveGaps.AsNoTracking().Where(x => query.Any(s => s.Id == x.LiveSessionId))
            .GroupBy(x => x.LiveSessionId).Select(g => new { Id = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Id, x => x.Count, ct);
        var rows = sessions.Select(s =>
        {
            var entries = activityBySession[s.Id];
            var comments = entries.Sum(x => x.Count);
            var people = entries.Where(x => !string.IsNullOrWhiteSpace(x.ExternalUserId)).ToArray();
            var gapCount = gaps.GetValueOrDefault(s.Id);
            var minutes = s.EndedAt > s.StartedAt ? (s.EndedAt.Value - s.StartedAt).TotalMinutes : (double?)null;
            var quality = s.EndedAt == null ? "open" : gapCount != 0 ? "gap" : minutes is null or < 1 ? "short" : "measured";
            return new SessionRow(s.Id, s.LiveChannelId, names.GetValueOrDefault(s.LiveChannelId, $"Kênh #{s.LiveChannelId}"),
                s.StartedAt, s.EndedAt, comments, people.Length, people.Count(x => x.Count >= 2),
                comments - people.Sum(x => x.Count), gapCount, minutes,
                quality == "measured" ? entries.Sum(x => (long)x.Timed) : 0,
                quality == "measured" ? minutes!.Value : 0, quality);
        }).ToArray();
        var buckets = rows.ToLookup(x => Bucket(LocalDay(x.StartedAt), mode));
        var periods = new List<object>();
        for (var current = Bucket(start, mode); current <= end; current = Next(current, mode))
        {
            var next = Next(current, mode);
            var periodEnd = next.AddDays(-1);
            periods.Add(new { start = current < start ? start : current, end = periodEnd > end ? end : periodEnd,
                partial = current < start || periodEnd > end, stats = Summary(buckets[current]) });
        }

        var pageCount = Math.Max(1, (rows.Length + PageSize - 1) / PageSize);
        var pageNumber = Math.Clamp(page ?? 1, 1, pageCount);
        return Results.Ok(new
        {
            from = start, to = end, group = mode, channel, channels, periods, totals = Summary(rows),
            total = rows.Length, page = pageNumber, size = PageSize, pageCount,
            // The connector persists comments, not a unique-viewer denominator.
            viewerCommentRate = (double?)null,
            rows = rows.Skip((pageNumber - 1) * PageSize).Take(PageSize)
        });
    }
}
