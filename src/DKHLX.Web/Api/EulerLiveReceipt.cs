using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using DKHLX.Web.Domain;
using DKHLX.Web.Data;
using DKHLX.Web.Services;

namespace DKHLX.Web.Api;

// Authenticate first. Routing is opt-in and independent from the receipt diagnostics.
internal static partial class EulerLiveReceipt
{
    private const int MaxBodyBytes = 64 * 1024;
    internal static bool Enabled(IConfiguration cfg) => cfg.GetValue<bool>("EulerWebhook:Enabled");

    private sealed record Receipt(DateTimeOffset ReceivedAt, string[] Fields, string Action);
    private sealed record Diagnostic(DateTimeOffset ReceivedAt, string Action, object Signals);
    private sealed record Rejection(DateTimeOffset ReceivedAt, string Code);

    internal static void MapEulerLiveReceipt(this WebApplication app)
    {
        if (!Enabled(app.Configuration)) return;
        var secret = app.Configuration["EulerWebhook:Secret"];
        var key = !string.IsNullOrWhiteSpace(secret) && secret.Length >= 16 &&
            secret != "DKHLX-DEMO-ONLY-local-2026" ? Encoding.UTF8.GetBytes(secret) : null;
        Receipt? receipt = null;
        Rejection? rejection = null;
        var compare = app.Configuration.GetValue<bool>("EulerWebhook:CompareReceipts");
        var diagnostics = new Queue<Diagnostic>(12);
        var diagnosticLock = new object();

        Diagnostic[]? ReadDiagnostics()
        {
            if (!compare) return null;
            var cutoff = DateTimeOffset.UtcNow.AddMinutes(-30);
            lock (diagnosticLock) return diagnostics.Where(d => d.ReceivedAt >= cutoff).ToArray();
        }

        app.MapGet("/api/admin/live/euler-receipt", () => Results.Ok(new
        {
            configured = key is not null,
            receipt = Volatile.Read(ref receipt),
            rejection = Volatile.Read(ref rejection),
            diagnostics = ReadDiagnostics()
        })).RequireAuthorization(policy => policy.RequireRole(Roles.Admin));

        IResult Reject(int status, string code)
        {
            Volatile.Write(ref rejection, new Rejection(DateTimeOffset.UtcNow, code));
            return Results.StatusCode(status);
        }

        app.MapPost("/api/intake/euler/live", async (HttpRequest request, AppDb db, EulerLiveLifecycle lifecycle, CancellationToken ct) =>
        {
            if (key is null) return Reject(503, "secret_not_configured");
            if (request.ContentLength > MaxBodyBytes) return Reject(413, "body_too_large");
            if (!request.HasJsonContentType()) return Reject(415, "content_type");
            if (!request.Headers.TryGetValue("x-webhook-signature", out var values) ||
                values.Count != 1 || values[0] is not { Length: 64 } signature || !Hex().IsMatch(signature))
                return Reject(401, "signature_missing_or_malformed");

            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
            deadline.CancelAfter(TimeSpan.FromSeconds(8));
            using var body = new MemoryStream();
            var buffer = new byte[4096];
            try
            {
                int read;
                while ((read = await request.Body.ReadAsync(buffer, deadline.Token)) != 0)
                {
                    if (body.Length + read > MaxBodyBytes) return Reject(413, "body_too_large");
                    body.Write(buffer, 0, read);
                }
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                return Reject(408, "body_timeout");
            }

            var bytes = body.GetBuffer().AsMemory(0, (int)body.Length);
            var expected = HMACSHA256.HashData(key, bytes.Span);
            if (!CryptographicOperations.FixedTimeEquals(expected, Convert.FromHexString(signature)))
                return Reject(401, "signature_mismatch");

            try
            {
                using var json = JsonDocument.Parse(bytes, new JsonDocumentOptions { MaxDepth = 16 });
                var root = json.RootElement;
                if (root.ValueKind != JsonValueKind.Object) return Reject(400, "json_shape");
                var receivedAt = DateTimeOffset.UtcNow;
                var fields = Shape(root).Take(40).ToArray();
                var action = await lifecycle.RouteAsync(root, db, ct);
                if (compare)
                {
                    var diagnostic = new Diagnostic(receivedAt, action, EulerLiveLifecycle.DescribeForDiagnostics(root));
                    lock (diagnosticLock)
                    {
                        if (diagnostics.Count == 12) diagnostics.Dequeue();
                        diagnostics.Enqueue(diagnostic);
                    }
                }
                if (action == "busy") return Reject(503, "busy");
                Volatile.Write(ref receipt, new Receipt(receivedAt, fields, action));
                return Results.Ok(new { status = "verified_capture", action });
            }
            catch (JsonException)
            {
                return Reject(400, "json_shape");
            }
        }).AllowAnonymous().RequireRateLimiting("euler-receipt");
    }

    private static IEnumerable<string> Shape(JsonElement item, string prefix = "", int depth = 0)
    {
        if (depth == 4 || item.ValueKind != JsonValueKind.Object) yield break;
        foreach (var field in item.EnumerateObject().Take(24))
        {
            if (!Field().IsMatch(field.Name)) continue;
            var path = prefix + field.Name;
            yield return path + " (" + field.Value.ValueKind + ")";
            foreach (var nested in Shape(field.Value, path + ".", depth + 1)) yield return nested;
        }
    }

    [GeneratedRegex("^[0-9a-fA-F]{64}$", RegexOptions.CultureInvariant)]
    private static partial Regex Hex();
    [GeneratedRegex("^[A-Za-z_][A-Za-z0-9_]{0,47}$", RegexOptions.CultureInvariant)]
    private static partial Regex Field();
}
