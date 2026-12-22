using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Services;

// An explicit allowlist from the case evidence is required. No personal data belongs in source code.
internal static class LegacyServiceReclassification
{
    private const string AuditAction = "ReclassifyImportedService";
    private const string Old = "Khác";
    private static readonly Regex ImportReference = new(@"^imp[\p{L}0-9_.\- ]+(cm|tra)$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking);
    private sealed record Request(int Id, string Code, string Service, long Cost);
    private sealed record Candidate(Request Target, Enrollment Enrollment, Lead? Lead, EnrollmentDeal? Deal,
        int MatchedCount, int[] EvidenceIds, string State);
    private sealed record Stamped(string Before, string After, long? BeforeCost, long NewCost,
        long? BeforeDealCost, int EvidenceCount);

    internal static async Task<int> Run(string[] args, string dbPath)
    {
        if (args.Length == 3 && args[1] == "audit")
            return await AuditCohort(dbPath, ParseIds(args[2]).ToArray());
        if (args.Length is not (4 or 6) || args[1] is not ("plan" or "apply")
            || ((args[1] == "apply") != (args.Length == 6)))
            throw new ArgumentException("reclassify-import-services plan <cm-ids-or-dash> <tra-ids-or-dash> | apply <cm-ids-or-dash> <tra-ids-or-dash> <plan-digest> <new-backup-file>");
        if (!File.Exists(dbPath)) throw new InvalidOperationException("Missing database.");
        var targets = Targets(args[2], args[3]);
        var apply = args[1] == "apply";
        if (apply)
        {
            if (args[4].Length != 64 || args[4].Any(c => !Uri.IsHexDigit(c)))
                throw new InvalidOperationException("A fresh preview digest is required.");
            BackupTool.Run(["backup", args[5]], dbPath);
        }
        var cs = new SqliteConnectionStringBuilder
        {
            DataSource = dbPath, ForeignKeys = true, Pooling = false, DefaultTimeout = 8,
            Mode = apply ? SqliteOpenMode.ReadWrite : SqliteOpenMode.ReadOnly
        };
        await using var connection = new SqliteConnection(cs.ToString());
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await using var tx = connection.BeginTransaction(deferred: !apply);
        await db.Database.UseTransactionAsync(tx);
        if (await db.Schema.Where(x => x.Id == 1).Select(x => x.Version).SingleOrDefaultAsync() != SchemaInfo.CurrentVersion)
            throw new InvalidOperationException("Unsupported schema; no data changed.");
        var candidates = await Evaluate(db, targets);
        var report = candidates.Select(x => new { x.Target.Id, x.Target.Service, x.State, x.MatchedCount });
        var digest = Digest(candidates.Select(x => new
        {
            x.Target, x.State, x.EvidenceIds, x.Enrollment.Version, x.Enrollment.Service, x.Enrollment.BaseCostAgreed,
            Lead = x.Lead?.Version, LeadService = x.Lead?.Service, DealCost = x.Deal?.ServiceCost
        }));
        var blocked = candidates.Any(x => x.State is not ("ready" or "already-applied"));
        Console.WriteLine(JsonSerializer.Serialize(new { digest, blocked, rows = report }));
        if (!apply) return blocked ? 2 : 0;
        if (blocked || !string.Equals(digest, args[4], StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Preview is stale or contains a discrepancy; no data changed.");
        if (candidates.Any(x => x.State == "ready")
            && !await TemplatesReady(db, candidates.Where(x => x.State == "ready").Select(x => x.Target.Service).Distinct().ToArray()))
            throw new InvalidOperationException("The two service templates must be installed before applying.");
        var beforeLedger = await Ledger(db);
        var changed = 0;
        foreach (var x in candidates.Where(x => x.State == "ready"))
        {
            var entry = new Stamped(x.Enrollment.Service, x.Target.Service, x.Enrollment.BaseCostAgreed,
                x.Target.Cost, x.Deal?.ServiceCost, x.MatchedCount);
            x.Enrollment.Service = x.Target.Service;
            x.Enrollment.BaseCostAgreed = x.Target.Cost;
            x.Enrollment.Version = Guid.NewGuid();
            if (x.Deal != null) x.Deal.ServiceCost = x.Target.Cost;
            Audit(db, "Enrollment", x.Target.Id, entry);
            if (x.Lead?.Service == Old)
            {
                x.Lead.Service = x.Target.Service;
                x.Lead.Version = Guid.NewGuid();
                Audit(db, "Lead", x.Lead.Id, entry);
            }
            changed++;
        }
        await db.SaveChangesAsync();
        if (beforeLedger != await Ledger(db)) throw new InvalidOperationException("Payment ledger invariance failed; rolled back.");
        await tx.CommitAsync();
        Console.WriteLine(JsonSerializer.Serialize(new { applied = changed, ledgerUnchanged = true }));
        return 0;
    }

    private static async Task<bool> TemplatesReady(AppDb db, string[] names) =>
        await db.Templates.Where(x => x.Active && names.Contains(x.Service))
            .Select(x => x.Service).Distinct().CountAsync() == names.Length;

    private static Request[] Targets(string cm, string tra)
    {
        var output = ParseIds(cm).Select(id => new Request(id, "cm", "Cấp mất GPLX", 700_000))
            .Concat(ParseIds(tra).Select(id => new Request(id, "tra", "Tra cứu GPLX", 70_000)))
            .OrderBy(x => x.Id).Take(101).ToArray();
        if (output.Length is < 1 or > 100 || output.Select(x => x.Id).Distinct().Count() != output.Length)
            throw new ArgumentException("A unique allowlist of 1–100 records is required.");
        return output;
    }

    private static IEnumerable<int> ParseIds(string raw)
    {
        if (raw == "-") yield break;
        foreach (var piece in raw.Split(','))
            if (int.TryParse(piece, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture,
                out var id) && id > 0) yield return id;
            else throw new ArgumentException("Allowlist entries must be positive numeric record IDs.");
    }

    // Separate read-only check: aggregates only, no printed receipt references or owner identities.
    private static async Task<int> AuditCohort(string dbPath, int[] ids)
    {
        if (!File.Exists(dbPath) || ids.Length is < 1 or > 100 || ids.Distinct().Count() != ids.Length)
            throw new ArgumentException("An existing database and 1–100 unique cohort IDs are required.");
        var cs = new SqliteConnectionStringBuilder
        { DataSource = dbPath, ForeignKeys = true, Pooling = false, DefaultTimeout = 8, Mode = SqliteOpenMode.ReadOnly };
        await using var connection = new SqliteConnection(cs.ToString());
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await using var tx = connection.BeginTransaction(deferred: true);
        await db.Database.UseTransactionAsync(tx);
        var a = await db.Enrollments.AsNoTracking().Where(x => ids.Contains(x.Id))
            .Select(x => new { x.Id, x.OwnerId, x.Service }).ToArrayAsync();
        var visible = a.Select(x => x.Id).ToArray();
        var p = await db.Payments.AsNoTracking().Where(x => visible.Contains(x.EnrollmentId))
            .Select(x => new { x.EnrollmentId, x.Kind, x.Amount, x.Reference, x.Recipient, x.CreatedBy }).ToArrayAsync();
        var receipts = p.Where(x => x.Kind == "TuitionReceipt" && x.Recipient == "DKHLX").ToArray();
        Console.WriteLine(JsonSerializer.Serialize(new
        {
            requested = ids.Length, enrollments = a.Length,
            tuitionReceiptCount = receipts.Length, tuitionReceiptAmount = receipts.Sum(x => x.Amount),
            refundCount = p.Count(x => x.Kind.EndsWith("Refund", StringComparison.Ordinal)),
            duplicateReceiptReferences = receipts.Where(x => !string.IsNullOrWhiteSpace(x.Reference))
                .GroupBy(x => (x.EnrollmentId, Code: x.Reference.Trim().ToLowerInvariant())).Count(g => g.Count() > 1),
            withoutAssignedOwner = a.Count(x => string.IsNullOrWhiteSpace(x.OwnerId)),
            recorderDifferentFromCurrentOwner = p.Count(x => x.CreatedBy != a.Single(r => r.Id == x.EnrollmentId).OwnerId),
            byService = a.GroupBy(x => x.Service).Select(g => new { name = g.Key, count = g.Count() })
        }));
        return a.Length == ids.Length ? 0 : 2;
    }

    private static async Task<List<Candidate>> Evaluate(AppDb db, Request[] targets)
    {
        var ids = targets.Select(x => x.Id).ToArray();
        var rows = await db.Enrollments.Where(x => ids.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
        var leadIds = rows.Values.Where(x => x.LeadId.HasValue).Select(x => x.LeadId!.Value).Distinct().ToArray();
        var leads = await db.Leads.Where(x => leadIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
        var deals = await db.EnrollmentDeals.Where(x => ids.Contains(x.EnrollmentId)).ToDictionaryAsync(x => x.EnrollmentId);
        var payments = (await db.Payments.Where(x => ids.Contains(x.EnrollmentId) && x.Kind == "TuitionReceipt")
            .Select(x => new { x.EnrollmentId, x.Id, x.Reference }).ToListAsync()).ToLookup(x => x.EnrollmentId);
        var events = (await db.AuditLogs.Where(x => x.Action == AuditAction && x.Entity == "Enrollment")
            .Select(x => x.RecordId).ToListAsync()).ToHashSet();
        var output = new List<Candidate>();
        foreach (var item in targets)
        {
            if (!rows.TryGetValue(item.Id, out var row))
            {
                output.Add(new(item, new Enrollment { Version = Guid.Empty }, null, null, 0, [], "missing-or-archived"));
                continue;
            }
            var hits = payments[item.Id].Select(x => (x.Id, Match: ImportReference.Match(x.Reference.Trim())))
                .Where(x => x.Match.Success).Select(x => (x.Id, Code: x.Match.Groups[1].Value.ToLowerInvariant())).ToArray();
            var evidence = hits.Where(x => x.Code == item.Code).Select(x => x.Id).Order().ToArray();
            var deal = deals.GetValueOrDefault(item.Id);
            var lead = row.LeadId.HasValue ? leads.GetValueOrDefault(row.LeadId.Value) : null;
            string state;
            if (evidence.Length == 0) state = "missing-payment-evidence";
            // A replacement can include a lookup receipt. An enrollment with
            // replacement evidence cannot be reclassified as lookup-only.
            else if (item.Code == "tra" && hits.Any(x => x.Code == "cm")) state = "conflicting-payment-evidence";
            else if (row.CourseId != null || row.RequestedCourseId != null || row.Status == "Cancelled"
                || (row.HandoverStatus is "Sent" or "Accepted") || deal is not null && deal.Procedure != "Standard")
                state = "protected-workflow";
            else if (row.LeadId.HasValue && (lead == null || lead.ContactId != row.ContactId
                || (lead.Service != Old && lead.Service != item.Service)))
                state = "linked-lead-mismatch";
            else if (row.Service == item.Service && events.Contains(item.Id.ToString()) && row.BaseCostAgreed == item.Cost
                && (deal == null || deal.ServiceCost == item.Cost) && (lead == null || lead.Service == item.Service))
                state = "already-applied";
            else if (row.Service != Old) state = "unexpected-existing-service";
            else state = "ready";
            output.Add(new(item, row, lead, deal, evidence.Length, evidence, state));
        }
        return output;
    }

    private static string Digest<T>(T source) => Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(source)));
    private static async Task<string> Ledger(AppDb db) =>
        Digest(await db.Payments.AsNoTracking().OrderBy(x => x.Id).ToListAsync());

    private static void Audit(AppDb db, string entity, int id, Stamped change) =>
        db.AuditLogs.Add(new AuditLog
        {
            ActorId = "system:approved-import-reclassification", Entity = entity, Action = AuditAction,
            RecordId = id.ToString(), Detail = JsonSerializer.Serialize(change)
        });
}
