using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Services;

// Independent add-on: never mutate the catalog or the v8 migration fingerprint.
internal static class StudentFinanceSchema
{
    private static readonly Lazy<string> Ddl = new(() =>
    {
        using var memory = new SqliteConnection("Data Source=:memory:");
        memory.Open();
        using var model = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(memory).Options);
        model.Database.EnsureCreated();
        return Definition(memory, null)!;
    });

    private static string? Definition(SqliteConnection db, SqliteTransaction? tx)
    {
        using var sql = db.CreateCommand();
        sql.Transaction = tx;
        sql.CommandText = "SELECT sql FROM sqlite_schema WHERE type='table' AND name='EnrollmentDeals'";
        return sql.ExecuteScalar() as string;
    }

    internal static bool Available(string file)
    {
        using var db = Open(file, SqliteOpenMode.ReadOnly);
        var actual = Definition(db, null);
        return actual == null ? false : Matches(actual);
    }

    private static bool Matches(string? ddl) => ddl?.ReplaceLineEndings("\n") == Ddl.Value.ReplaceLineEndings("\n")
        ? true : throw new InvalidOperationException("Unexpected EnrollmentDeals definition. Review the database offline.");

    private static SqliteConnection Open(string file, SqliteOpenMode mode)
    {
        var db = new SqliteConnection(new SqliteConnectionStringBuilder
            { DataSource = file, Mode = mode, ForeignKeys = true, Pooling = false }.ToString());
        db.Open();
        return db;
    }

    internal static void Migrate(string[] args, string file)
    {
        if (args.Length != 3 || args[2] != "--confirm-offline")
            throw new ArgumentException("migrate-student-finance <new-private-backup.db> --confirm-offline");
        V3Migration.NoLinks(file);
        if (V3Migration.HasSidecars(file)) throw new InvalidOperationException("Stop SQLite writers and checkpoint before migration.");
        var version = BackupTool.ReadSchemaVersion(file);
        if (version < SchemaInfo.LegacyVersion) throw new InvalidOperationException("Requires schema 7 or 8.");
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
        if (Definition(db, tx) is { } prior && Matches(prior))
        {
            Console.WriteLine("EnrollmentDeals already installed and verified.");
            return;
        }
        BackupTool.Run(["backup", backup], file);
        using var sql = db.CreateCommand();
        sql.Transaction = tx;
        sql.CommandText = Ddl.Value;
        sql.ExecuteNonQuery();
        Matches(Definition(db, tx));
        sql.CommandText = "PRAGMA foreign_key_check";
        if (sql.ExecuteScalar() != null) throw new InvalidOperationException("Foreign key verification failed.");
        tx.Commit();
        Console.WriteLine($"EnrollmentDeals installed. Base schema {version} unchanged.");
    }
}
