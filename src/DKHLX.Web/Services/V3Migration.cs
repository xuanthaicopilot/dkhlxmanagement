using System.Data;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Services;

internal static class V3Migration
{
    private const int Source = SchemaInfo.LegacyVersion;
    private const int Target = SchemaInfo.CurrentVersion;
    private sealed record SchemaObject(string Type, string Name, string Table, string Sql);
    private static readonly Lazy<SchemaObject[]> Expected = new(DescribeModel);

    // v8 verification hashes the original seed catalog. Later business additions must not change that stamp.
    internal static bool IsAdditionalService(string code) => code is Rules.ReplacementService or Rules.LicenseLookupService or Rules.LicenseCorrectionService or Rules.LicenseRenewalService;
    internal static IEnumerable<ServiceDefinition> Services => Rules.ServiceCodes.Where(code => !IsAdditionalService(code)).Select(Definition);
    internal static IEnumerable<ServiceDefinition> ServiceAdditions => Rules.ServiceCodes.Where(IsAdditionalService).Select(Definition);

    private static ServiceDefinition Definition(string code) => new()
    {
        Code = code switch
        {
            "B tự động" => "B-AUTO", "B số sàn" => "B-MANUAL", "Nâng hạng" => "UPGRADE",
            "Cấp đổi GPLX" => "RENEWAL", Rules.ReplacementService => "REPLACEMENT", Rules.LicenseLookupService => "LICENSE-LOOKUP", Rules.LicenseCorrectionService => "LICENSE-CORRECTION", Rules.LicenseRenewalService => "LICENSE-RENEWAL", "Bổ túc tay lái" => "REFRESHER", "Xe nâng" => "FORKLIFT", "Khác" => "OTHER",
            _ => code
        },
        LegacyCode = code, Name = code,
        Category = code switch
        {
            "Nâng hạng" => "Upgrade", "Cấp đổi GPLX" or Rules.ReplacementService or Rules.LicenseLookupService or Rules.LicenseCorrectionService or Rules.LicenseRenewalService => "Procedure", "Bổ túc tay lái" => "Refresher",
            "Xe nâng" => "Vocational", "Khác" => "Other", _ => "Training"
        }
    };

    private static string Hash => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(
        string.Join("\n", Expected.Value.Select(o => o.Sql)) + "\n" + JsonSerializer.Serialize(Services))));

    internal static V3SchemaHistory Stamp(int from) => new()
    {
        FromVersion = from, ToVersion = Target, ScriptHash = Hash,
        Build = typeof(V3Migration).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()!
            .InformationalVersion,
        AppliedAt = DateTime.UtcNow
    };

    internal static void VerifyShape(string file)
    {
        using var connection = Open(file, SqliteOpenMode.ReadOnly);
        using var command = connection.CreateCommand();
        VerifyShape(command);
    }

    internal static void Run(string[] args, string file)
    {
        if (args.Length != 3 || args[2] != "--confirm-offline")
            throw new ArgumentException("migrate-v3 <new-backup-file> --confirm-offline");
        NoLinks(file);
        if (!File.Exists(file) || HasSidecars(file))
            throw new InvalidOperationException("An existing offline SQLite database with no sidecars is required.");

        using var connection = Open(file, SqliteOpenMode.ReadWrite);
        using var transaction = connection.BeginTransaction(deferred: false);
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        // SQLite may open its own WAL/SHM when a clean WAL-mode database is opened.
        // The immediate transaction excludes other writers until verification and commit.
        command.CommandText = "SELECT Version FROM Schema WHERE Id=1";
        var version = command.ExecuteScalar();
        if (Equals(version, (long)Target))
        {
            VerifyShape(command);
            Integrity(command);
            Console.WriteLine($"Schema {Target} already verified.");
            return;
        }
        if (!Equals(version, (long)Source))
            throw new InvalidOperationException($"Expected schema {Source}. Apply historical upgrades in order.");

        var backup = Path.GetFullPath(args[1]);
        NoLinks(backup);
        var directory = Path.GetDirectoryName(backup)!;
        if (!Directory.Exists(directory) || File.Exists(backup) || HasSidecars(backup)
            || string.Equals(file, backup, OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal)
            || !string.Equals(Path.GetExtension(backup), ".db", StringComparison.OrdinalIgnoreCase)
            || Within(Path.Combine(AppContext.BaseDirectory, "wwwroot"), backup)
            || Within(Path.Combine(Directory.GetCurrentDirectory(), "wwwroot"), backup))
            throw new InvalidOperationException("Use a new .db file in an existing private backup directory.");
        var dataDrive = new DriveInfo(Path.GetPathRoot(file)!);
        var backupDrive = new DriveInfo(Path.GetPathRoot(backup)!);
        var size = new FileInfo(file).Length;
        if (dataDrive.AvailableFreeSpace < checked(3 * size + 1024 * 1024)
            || backupDrive.AvailableFreeSpace < checked(2 * size + 1024 * 1024))
            throw new InvalidOperationException("Insufficient disk space for a verified backup and SQLite journal.");

        Integrity(command);
        var original = LegacyObjects(command);
        if (original.Any(x => x.Name.StartsWith("V3", StringComparison.Ordinal)))
            throw new InvalidOperationException("Unexpected partial V3 schema.");
        var before = Fingerprint(command, original);
        BackupTool.Run(["backup", backup], file);
        using (var backupConnection = Open(new Uri(backup).AbsoluteUri + "?immutable=1", SqliteOpenMode.ReadOnly))
        using (var backupCommand = backupConnection.CreateCommand())
        {
            Integrity(backupCommand);
            if (before != Fingerprint(backupCommand, LegacyObjects(backupCommand)))
                throw new InvalidOperationException("Backup contents did not reconcile.");
        }

        foreach (var item in Expected.Value) Execute(command, item.Sql);
        foreach (var service in Services)
            Execute(command, "INSERT INTO V3Services(Code,LegacyCode,Name,Category,Active) VALUES($code,$legacy,$name,$category,1)",
                ("$code", service.Code), ("$legacy", service.LegacyCode), ("$name", service.Name), ("$category", service.Category));
        var stamp = Stamp(Source);
        Execute(command, "INSERT INTO V3SchemaHistory(Id,FromVersion,ToVersion,ScriptHash,Build,AppliedAt) VALUES(1,$from,$to,$hash,$build,$at)",
            ("$from", Source), ("$to", Target), ("$hash", stamp.ScriptHash), ("$build", stamp.Build), ("$at", stamp.AppliedAt));
        if (before != Fingerprint(command, LegacyObjects(command)))
            throw new InvalidOperationException("Legacy SQLite tables did not reconcile.");
        VerifyShape(command);
        Integrity(command);
        Execute(command, "UPDATE Schema SET Version=8 WHERE Id=1 AND Version=7");
        transaction.Commit();

        using var reopened = Open(file, SqliteOpenMode.ReadOnly);
        using var check = reopened.CreateCommand();
        VerifyShape(check);
        Integrity(check);
        if (before != Fingerprint(check, LegacyObjects(check)))
            throw new InvalidOperationException("Reopened SQLite tables did not reconcile.");
        using var stream = File.OpenRead(backup);
        Console.WriteLine(JsonSerializer.Serialize(new
        {
            from = Source, to = Target, legacyTables = original.Count(x => x.Type == "table"),
            integrity = "ok", foreignKeyViolations = 0, legacyReconciliation = "exact",
            backupSha256 = Convert.ToHexString(SHA256.HashData(stream)), migrationSha256 = stamp.ScriptHash
        }));
    }

    internal static void Inspect(string[] args, string file)
    {
        if (args.Length != 1) throw new ArgumentException("inspect-schema");
        var version = BackupTool.ReadSchemaVersion(file);
        using var connection = Open(new Uri(file).AbsoluteUri + "?immutable=1", SqliteOpenMode.ReadOnly);
        using var command = connection.CreateCommand();
        Integrity(command);
        command.CommandText = "SELECT sqlite_version()";
        var engine = command.ExecuteScalar();
        var tables = ReadObjects(command, "type='table' AND name NOT LIKE 'sqlite_%'");
        Console.WriteLine(JsonSerializer.Serialize(new
        {
            provider = "SQLite", engine, version, objects = tables,
            indexNames = ReadObjects(command, "type='index' AND sql IS NOT NULL").Select(x => x.Name),
            integrity = "ok", foreignKeyViolations = 0
        }));
    }

    private static SchemaObject[] DescribeModel()
    {
        using var connection = Open(":memory:", SqliteOpenMode.Memory);
        var options = new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options;
        using var model = new AppDb(options);
        model.Database.EnsureCreated();
        using var command = connection.CreateCommand();
        return ReadObjects(command, "substr(tbl_name,1,2)='V3' AND sql IS NOT NULL");
    }

    private static SchemaObject[] LegacyObjects(SqliteCommand command) =>
        ReadObjects(command, "substr(tbl_name,1,2)<>'V3' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL");

    private static SchemaObject[] ReadObjects(SqliteCommand command, string predicate)
    {
        command.Parameters.Clear();
        command.CommandText = "SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE " + predicate
            + " ORDER BY CASE WHEN type='table' THEN 0 ELSE 1 END, name";
        using var reader = command.ExecuteReader();
        var items = new List<SchemaObject>();
        while (reader.Read())
            items.Add(new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3)));
        return items.ToArray();
    }

    private static string Fingerprint(SqliteCommand command, SchemaObject[] objects)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        void Add<T>(T value) => hash.AppendData(JsonSerializer.SerializeToUtf8Bytes(value));
        Add(objects);
        foreach (var table in objects.Where(x => x.Type == "table" && x.Name != "Schema"))
        {
            var name = "\"" + table.Name.Replace("\"", "\"\"") + "\"";
            command.CommandText = $"SELECT * FROM {name}";
            int fieldCount;
            using (var metadata = command.ExecuteReader(CommandBehavior.SchemaOnly)) fieldCount = metadata.FieldCount;
            command.CommandText += " ORDER BY " + string.Join(",", Enumerable.Range(1, fieldCount));
            using var rows = command.ExecuteReader();
            var values = new object[fieldCount];
            while (rows.Read())
            {
                rows.GetValues(values);
                Add(values.Select(value => value is DBNull ? null : value).ToArray());
            }
        }
        return Convert.ToHexString(hash.GetHashAndReset());
    }

    private static void VerifyShape(SqliteCommand command)
    {
        if (!ReadObjects(command, "substr(tbl_name,1,2)='V3' AND sql IS NOT NULL").SequenceEqual(Expected.Value))
            throw new InvalidOperationException("Unexpected V3 tables or indexes.");
        command.CommandText = "SELECT ScriptHash FROM V3SchemaHistory WHERE Id=1 AND FromVersion IN (7,8) AND ToVersion=8";
        if (!Equals(command.ExecuteScalar(), Hash))
            throw new InvalidOperationException("V3 schema history is missing or incompatible.");
    }

    private static void Integrity(SqliteCommand command)
    {
        command.CommandText = "PRAGMA integrity_check";
        using (var check = command.ExecuteReader())
            if (!check.Read() || check.GetString(0) != "ok" || check.Read())
                throw new InvalidOperationException("SQLite integrity check failed.");
        command.CommandText = "PRAGMA foreign_key_check";
        using var foreignKeys = command.ExecuteReader();
        if (foreignKeys.Read()) throw new InvalidOperationException("SQLite foreign key check failed.");
    }

    private static void Execute(SqliteCommand command, string sql, params (string Name, object Value)[] parameters)
    {
        command.CommandText = sql;
        command.Parameters.Clear();
        foreach (var (name, value) in parameters) command.Parameters.AddWithValue(name, value);
        command.ExecuteNonQuery();
    }

    internal static bool HasSidecars(string file) =>
        File.Exists(file + "-wal") || File.Exists(file + "-shm") || File.Exists(file + "-journal");

    private static bool Within(string directory, string path)
    {
        var relative = Path.GetRelativePath(directory, path);
        return !Path.IsPathRooted(relative) && relative != ".."
            && !relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal);
    }

    internal static void NoLinks(string path)
    {
        for (string? entry = path; entry is not null; entry = Path.GetDirectoryName(entry))
            if ((File.Exists(entry) || Directory.Exists(entry))
                && File.GetAttributes(entry).HasFlag(FileAttributes.ReparsePoint))
                throw new InvalidOperationException("SQLite migration does not follow symbolic links.");
    }

    private static SqliteConnection Open(string path, SqliteOpenMode mode)
    {
        var connection = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = path, Mode = mode, ForeignKeys = true, Pooling = false, DefaultTimeout = 3
        }.ToString());
        connection.Open();
        return connection;
    }
}
