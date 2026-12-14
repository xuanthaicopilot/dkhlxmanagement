using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Services;

// Additive module; base schema number and V3 snapshot are untouched.
internal static class BugReportSchema
{
    private static readonly Lazy<string[]> Ddl = new(() =>
    {
        using var memory = new SqliteConnection("Data Source=:memory:");
        memory.Open();
        using var model = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(memory).Options);
        model.Database.EnsureCreated();
        return Definitions(memory, null);
    });

    private static string[] Definitions(SqliteConnection db, SqliteTransaction? tx)
    {
        using var cmd = db.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = """
            SELECT sql FROM sqlite_schema
            WHERE tbl_name IN ('BugReports', 'BugReportEvents') AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL
            ORDER BY CASE WHEN type='table' THEN 0 ELSE 1 END, name
            """;
        using var rows = cmd.ExecuteReader();
        var shape = new List<string>();
        while (rows.Read()) shape.Add(rows.GetString(0).ReplaceLineEndings("\n"));
        return shape.ToArray();
    }

    private static bool IsInstalled(string[] shape) => shape.Length == 0 ? false : shape.SequenceEqual(Ddl.Value)
        ? true : throw new InvalidOperationException("Unexpected bug-report tables or indexes. Review offline.");

    internal static bool Available(string file)
    {
        using var db = Open(file, SqliteOpenMode.ReadOnly);
        return IsInstalled(Definitions(db, null));
    }

    private static SqliteConnection Open(string file, SqliteOpenMode mode)
    {
        var db = new SqliteConnection(new SqliteConnectionStringBuilder
            { DataSource = file, Mode = mode, ForeignKeys = true, Pooling = false, DefaultTimeout = 3 }.ToString());
        db.Open();
        return db;
    }

    internal static void Migrate(string[] args, string file)
    {
        if (args.Length != 3 || args[2] != "--confirm-offline")
            throw new ArgumentException("migrate-bug-reports <new-private-backup.db> --confirm-offline");
        V3Migration.NoLinks(file);
        if (V3Migration.HasSidecars(file)) throw new InvalidOperationException("Stop SQLite writers before migration.");
        var version = BackupTool.ReadSchemaVersion(file);
        if (version is not (SchemaInfo.LegacyVersion or SchemaInfo.CurrentVersion))
            throw new InvalidOperationException("Requires schema 7 or 8.");
        if (version == SchemaInfo.CurrentVersion) V3Migration.VerifyShape(file);

        var backup = Path.GetFullPath(args[1]);
        V3Migration.NoLinks(backup);
        if (!Directory.Exists(Path.GetDirectoryName(backup)) || V3Migration.HasSidecars(backup)
            || !backup.EndsWith(".db", StringComparison.OrdinalIgnoreCase)
            || backup.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar).Any(x =>
                string.Equals(x, "wwwroot", StringComparison.OrdinalIgnoreCase)))
            throw new ArgumentException("Use a new private .db backup outside wwwroot.");

        using var db = Open(file, SqliteOpenMode.ReadWrite);
        using var tx = db.BeginTransaction(deferred: false);
        if (IsInstalled(Definitions(db, tx)))
        {
            Console.WriteLine("Bug-report tables already installed and verified.");
            return;
        }

        BackupTool.Run(["backup", backup], file);
        using var cmd = db.CreateCommand();
        cmd.Transaction = tx;
        foreach (var ddl in Ddl.Value)
        {
            cmd.CommandText = ddl;
            cmd.ExecuteNonQuery();
        }
        if (!IsInstalled(Definitions(db, tx))) throw new InvalidOperationException("Bug-report table verification failed.");
        cmd.CommandText = "PRAGMA foreign_key_check";
        if (cmd.ExecuteScalar() != null) throw new InvalidOperationException("Foreign key verification failed.");
        tx.Commit();
        Console.WriteLine($"Bug-report tables installed. Base schema {version} unchanged.");
    }
}

internal sealed class BugReportFeatures
{
    internal bool Available { get; set; }
}
