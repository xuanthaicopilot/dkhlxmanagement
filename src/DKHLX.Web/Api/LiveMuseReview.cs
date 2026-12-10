using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

internal static partial class LiveMuseReview
{
    private const string Taxonomy = "dkhlx-muse-v1";
    private static readonly string[] Tags = ["SERVICE_INTEREST", "PRICE_QUESTION", "DOCUMENT_QUESTION",
        "SCHEDULE_QUESTION", "LOCATION_UNKNOWN", "TRAVEL_CONFIRMATION_REQUIRED", "GENERAL_CHAT", "DO_NOT_CONTACT"];
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    internal static void MapLiveMuseReview(this WebApplication app)
    {
        if (!app.Configuration.GetValue<bool>("AI_TAGGING_ENABLED")) return;
        var group = app.MapGroup("/api/live/sessions/{sessionId:int}/muse")
            .RequireAuthorization(policy => policy.RequireRole(Roles.Admin));
        group.MapGet("/{batchId}", async (int sessionId, string batchId, AppDb db, CancellationToken ct) =>
        {
            if (!await IntelligenceSchema.Has(db, "LeadMuseBatchV1", ct)) return Results.StatusCode(503);
            var manifest = await ReadManifest(db, sessionId, batchId, ct);
            if (manifest is null) return Results.NotFound();
            var rows = await db.Database.SqlQuery<StoredResult>($"""
                SELECT LeadId, Payload, Status FROM LeadMuseResultV1 WHERE BatchId={batchId} ORDER BY LeadId
                """).ToListAsync(ct);
            return Results.Ok(new { expected = manifest.Count, received = rows.Count, results = rows.Select(x =>
                new { x.LeadId, x.Status, data = JsonSerializer.Deserialize<ResultRow>(x.Payload, Json) }) });
        });

        group.MapPost("", async (int sessionId, BatchInput input, AppDb db, ClaimsPrincipal user, CancellationToken ct) =>
        {
            if (!await IntelligenceSchema.Has(db, "LeadMuseBatchV1", ct)) return Results.StatusCode(503);
            if (input.LeadIds is not { Length: > 0 and <= 30 } ||
                input.LeadIds.Distinct().Count() != input.LeadIds.Length) return Results.BadRequest();
            if (!await db.LiveSessions.AnyAsync(s => s.Id == sessionId && s.EndedAt != null, ct))
                return Results.Conflict();
            var manifest = new List<Customer>();
            var package = new List<object>();
            foreach (var lead in input.LeadIds.Order())
            {
                var evidence = await db.LiveInteractions.AsNoTracking()
                    .Where(c => c.Kind == "Comment" && c.LiveSessionId == sessionId && c.LeadId == lead)
                    .OrderByDescending(c => c.OccurredAt).ThenByDescending(c => c.Id).Take(25)
                    .Select(c => new { c.Id, c.Content }).ToListAsync(ct);
                if (evidence.Count == 0) return Results.BadRequest(new { error = "Lead không có bình luận trong phiên." });
                var answers = await db.Database.SqlQuery<HostAnswer>($"""
                    SELECT l.CommentId,t.Id AS TranscriptId,t.Text
                    FROM LeadConversationLinkV1 l JOIN LeadTranscriptV1 t ON t.Id=l.TranscriptId
                    JOIN LeadIntelligenceReplayV1 r ON r.Id=t.ReplayId
                    JOIN LiveInteractions i ON i.Id=l.CommentId
                    WHERE l.Status='CONFIRMED' AND i.LeadId={lead} AND i.LiveSessionId={sessionId}
                        AND r.SessionId={sessionId}
                    ORDER BY i.OccurredAt DESC,t.Id LIMIT 30
                    """).ToListAsync(ct);
                var subject = Guid.NewGuid().ToString("N");
                var ids = evidence.Select(c => c.Id).ToArray();
                manifest.Add(new(subject, lead, ids));
                package.Add(new { subject, comments = evidence.Select(c => new { evidenceId = c.Id, text = Redact(c.Content) }),
                    hostAnswers = answers.Where(a => ids.Contains(a.CommentId)).Select(a =>
                        new { a.CommentId, a.TranscriptId, text = Redact(a.Text) }) });
            }
            var batchId = Guid.NewGuid().ToString("N");
            var content = JsonSerializer.Serialize(manifest, Json);
            var now = DateTime.UtcNow.ToString("O");
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO LeadMuseBatchV1(Id,SessionId,Manifest,CreatedAtUtc) VALUES ({batchId},{sessionId},{content},{now})
                """, ct);
            Audit(db, UserId(user), "PrepareMuseBatch", "LiveSession", sessionId);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return Results.Ok(new { batchId, taxonomy = Taxonomy, tags = Tags, customers = package,
                prompt = "Trả JSON có taxonomy và results. Mỗi kết quả có subject, tags và evidenceIds là ID bình luận của khách. Dùng lời người LIVE làm ngữ cảnh. Phân biệt lời tư vấn với điều khách đã xác nhận. Giữ trường hợp mơ hồ để nhân viên duyệt." });
        });

        group.MapPost("/{batchId}/preview", async (int sessionId, string batchId, ResultInput input, AppDb db, CancellationToken ct) =>
        {
            if (!await IntelligenceSchema.Has(db, "LeadMuseBatchV1", ct)) return Results.StatusCode(503);
            var manifest = await ReadManifest(db, sessionId, batchId, ct);
            if (manifest is null) return Results.NotFound();
            Validate(input, manifest);
            return Results.Ok(new { input.Results, missing = manifest.Select(x => x.Subject)
                .Except(input.Results.Select(x => x.Subject)) });
        });

        group.MapPost("/{batchId}", async (int sessionId, string batchId, ResultInput input, AppDb db,
            ClaimsPrincipal user, CancellationToken ct) =>
        {
            if (!await IntelligenceSchema.Has(db, "LeadMuseBatchV1", ct)) return Results.StatusCode(503);
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var manifest = await ReadManifest(db, sessionId, batchId, ct);
            if (manifest is null) return Results.NotFound();
            Validate(input, manifest);
            var added = 0;
            foreach (var row in input.Results)
            {
                var customer = manifest.Single(x => x.Subject == row.Subject);
                var payload = JsonSerializer.Serialize(row with { Tags = row.Tags.Order().ToArray(),
                    EvidenceIds = row.EvidenceIds.Order().ToArray() }, Json);
                var saved = await db.Database.SqlQuery<string>($"""
                    SELECT Payload AS Value FROM LeadMuseResultV1 WHERE BatchId={batchId} AND LeadId={customer.LeadId}
                    """).SingleOrDefaultAsync(ct);
                if (saved == payload) continue;
                if (saved is not null) return Results.Conflict(new { error = "Kết quả cho khách này đã được nhập." });
                added += await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO LeadMuseResultV1(BatchId,LeadId,Payload,Status) VALUES ({batchId},{customer.LeadId},{payload},'PENDING')
                    """, ct);
            }
            if (added > 0)
            {
                Audit(db, UserId(user), "ImportMuseResults", "LiveSession", sessionId);
                await db.SaveChangesAsync(ct);
            }
            var total = await db.Database.SqlQuery<int>($"""
                SELECT COUNT(*) AS Value FROM LeadMuseResultV1 WHERE BatchId={batchId}
                """).SingleAsync(ct);
            await tx.CommitAsync(ct);
            return Results.Ok(new { added, received = total, expected = manifest.Count, pending = manifest.Count - total });
        });

        group.MapPut("/{batchId}/{leadId:int}/review", async (int sessionId, string batchId, int leadId,
            ReviewInput input, AppDb db, ClaimsPrincipal user, CancellationToken ct) =>
        {
            if (!await IntelligenceSchema.Has(db, "LeadMuseBatchV1", ct)) return Results.StatusCode(503);
            if (input.Status is not ("APPROVED" or "REJECTED")) return Results.BadRequest();
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var changed = await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE LeadMuseResultV1 SET Status={input.Status}
                WHERE BatchId={batchId} AND LeadId={leadId} AND Status='PENDING'
                  AND EXISTS(SELECT 1 FROM LeadMuseBatchV1 WHERE Id={batchId} AND SessionId={sessionId})
                """, ct);
            if (changed == 0) return Results.Conflict();
            Audit(db, UserId(user), "ReviewMuseResult", "Lead", leadId);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return Results.Ok();
        });
    }

    private static async Task<List<Customer>?> ReadManifest(AppDb db, int sessionId, string batchId, CancellationToken ct)
    {
        var manifest = await db.Database.SqlQuery<string>($"""
            SELECT Manifest AS Value FROM LeadMuseBatchV1 WHERE Id={batchId} AND SessionId={sessionId}
            """).SingleOrDefaultAsync(ct);
        return manifest is null ? null : JsonSerializer.Deserialize<List<Customer>>(manifest, Json);
    }

    private static void Validate(ResultInput input, List<Customer> manifest)
    {
        Need(input.Taxonomy == Taxonomy && input.Results is { Length: > 0 and <= 30 }, "Sai phiên bản hoặc số lượng kết quả.");
        Need(input.Results.Select(x => x?.Subject).Distinct().Count() == input.Results.Length, "Khách bị lặp.");
        foreach (var row in input.Results)
        {
            Need(row is not null, "Thiếu kết quả.");
            var customer = manifest.SingleOrDefault(x => x.Subject == row!.Subject);
            Need(customer is not null, "Khách không thuộc batch.");
            Need(row!.Tags is { Length: > 0 and <= 8 } && row.Tags.All(Tags.Contains) &&
                row.Tags.Distinct().Count() == row.Tags.Length, "Nhãn ngoài danh mục hoặc bị lặp.");
            Need(row.EvidenceIds is { Length: > 0 and <= 25 } &&
                row.EvidenceIds.All(customer!.EvidenceIds.Contains) &&
                row.EvidenceIds.Distinct().Count() == row.EvidenceIds.Length, "Dẫn chứng sai phạm vi hoặc bị lặp.");
        }
    }

    private static string Redact(string value) => PersonalPatterns().Replace(value, "[ẩn]");

    [GeneratedRegex(@"[\w.+%-]+@[\w.-]+\.[a-zA-Z]{2,}|@\w+|\+?\d[\d\s.()\-]{6,}\d")]
    private static partial Regex PersonalPatterns();

    internal sealed record BatchInput(int[] LeadIds);
    internal sealed record Customer(string Subject, int LeadId, long[] EvidenceIds);
    internal sealed record HostAnswer(long CommentId, long TranscriptId, string Text);
    internal sealed record StoredResult(int LeadId, string Payload, string Status);
    internal sealed record ReviewInput(string Status);
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    internal sealed record ResultInput(string Taxonomy, ResultRow[] Results);
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    internal sealed record ResultRow(string Subject, string[] Tags, long[] EvidenceIds);
}

internal static class IntelligenceSchema
{
    internal static Task<bool> Has(AppDb db, string table, CancellationToken ct) =>
        db.Database.SqlQuery<int>($"""
            SELECT 1 AS Value FROM sqlite_master WHERE type='table' AND name={table}
            """).AnyAsync(ct);
}
