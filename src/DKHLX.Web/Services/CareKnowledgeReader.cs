using System.Globalization;
using System.Security;
using System.Text;
using System.Text.Json;

namespace DKHLX.Web.Services;

public sealed record CareKnowledgeResult(string Status, string Reason, string? Answer = null,
    string? ItemId = null, string? Version = null, string? SourceUrl = null,
    string? DocumentNumber = null, string? Provision = null, string? ClaimId = null, string? SourceId = null) { public string? Proof {get;init;} public string? SourceRevision {get;init;} }

/// Reads only a private operator-configured offline export; never queries customers or external services.
public sealed class CareKnowledgeReader
{
    private static CareKnowledgeResult Hold(string why) => new("NeedsReview", why);

    public static CareKnowledgeResult Lookup(string? snapshotPath, string? question, string? service,
        string? region, DateTimeOffset now)
    {
        if (string.IsNullOrWhiteSpace(snapshotPath)) return Hold("not_configured");
        if (new[] { question, service, region }.Any(s => string.IsNullOrWhiteSpace(s) || s.Length > 512))
            return Hold("missing_context");
        try
        {
            using var stream = File.OpenRead(snapshotPath);
            if (stream.Length is 0 or > 2097152) return Hold("invalid_snapshot");
            using var doc = JsonDocument.Parse(stream, new JsonDocumentOptions { MaxDepth = 12 });
            var root = doc.RootElement;
            if (root.GetProperty("schema").GetString() != "care-kb-v1") return Hold("invalid_snapshot");
            var today = DateOnly.FromDateTime(now.ToOffset(TimeSpan.FromHours(7)).Date);
            CareKnowledgeResult? found = null;
            foreach (var row in root.GetProperty("items").EnumerateArray())
            {
                // Stable codes are explicit. "*" is valid in the projection only, never an input scope.
                if (!Matches(row,"aliases",question!) || !Scope(row,"services",service!) || !Scope(row,"regions",region!)) continue;
                if (Str(row,"articleStatus") != "Published" || Str(row,"versionStatus") != "Published") continue;
                if (!Day(Str(row,"effectiveFrom"),out var from)) return Hold("invalid_dates");
                var end = row.GetProperty("effectiveUntil");
                if (end.ValueKind != JsonValueKind.Null)
                {
                    if (!Day(end.GetString(),out var until) || until <= from) return Hold("invalid_dates");
                    if (today >= until) continue;
                }
                if (today < from) continue;
                if (Str(row,"claimStatus") != "Approved" || Str(row,"provisionStatus") != "VerifiedEffective" ||
                    !True(row,"customerFacing") || !True(row,"evidenceVerified") || !True(row,"dependenciesResolved") ||
                    !True(row,"conflictFree") || !True(row,"unconditional")) return Hold("claim_needs_review");
                var id = Str(row,"itemId"); var version = Str(row,"version"); var answer = Str(row,"answer");
                var claimId = Str(row,"claimId"); var sourceId = Str(row,"sourceId");
                var source = Str(row,"sourceUrl"); var number = Str(row,"documentNumber"); var provision = Str(row,"provision");
                if (new[] { id,version,claimId,sourceId,number,provision }.Any(s => string.IsNullOrWhiteSpace(s) || s.Length > 128) ||
                    string.IsNullOrWhiteSpace(answer) || answer.Length > 3000 ||
                    string.IsNullOrWhiteSpace(source) || source.Length > 2048 ||
                    !Uri.TryCreate(source,UriKind.Absolute,out var uri) || uri.Scheme != "https" ||
                    !uri.IsDefaultPort || uri.UserInfo.Length != 0 || !uri.IdnHost.EndsWith(".gov.vn",StringComparison.OrdinalIgnoreCase))
                    return Hold("invalid_evidence");
                if (found != null) return Hold("ambiguous");
                found = new("Draft","matched",answer,id,version,source,number,provision,claimId,sourceId);
            }
            return found ?? Hold("no_match");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or
            InvalidOperationException or KeyNotFoundException or ArgumentException or NotSupportedException or SecurityException)
        { return Hold("unavailable"); }
    }

    private static string? Str(JsonElement e,string key) => e.GetProperty(key).GetString();
    private static bool True(JsonElement e,string key) => e.GetProperty(key).ValueKind == JsonValueKind.True;
    private static bool Day(string? s,out DateOnly d) => DateOnly.TryParseExact(s,"yyyy-MM-dd",
        CultureInfo.InvariantCulture,DateTimeStyles.None,out d);
    private static string Key(string s) => string.Join(' ',s.Normalize(NormalizationForm.FormC).Trim()
        .ToLowerInvariant().Split((char[]?)null,StringSplitOptions.RemoveEmptyEntries));
    private static bool Matches(JsonElement e,string key,string input) => e.GetProperty(key).EnumerateArray()
        .Any(a => a.GetString() is string s && Key(s) == Key(input));
    private static bool Scope(JsonElement e,string key,string input) =>
        Key(input) != "*" && (Matches(e,key,input) || Matches(e,key,"*"));
}
