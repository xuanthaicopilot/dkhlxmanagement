using Microsoft.Data.Sqlite;
namespace DKHLX.Web.Services;
public static class BackupTool
{
    internal static int ReadSchemaVersion(string dbPath)
    {
        if (HasSidecars(dbPath))
            throw new InvalidOperationException("Stop the application and checkpoint SQLite before reading the schema.");
        // A normal read-only WAL connection can create sidecars or fail on a read-only mount.
        var uri = new Uri(Path.GetFullPath(dbPath)).AbsoluteUri + "?immutable=1";
        using var connection = Open(uri, SqliteOpenMode.ReadOnly);
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Version FROM Schema WHERE Id=1";
        return command.ExecuteScalar() is long version && version is >= 2 and <= Domain.SchemaInfo.CurrentVersion
            ? (int)version
            : throw new InvalidOperationException("Unrecognized database schema.");
    }

    public static void Run(string[] args,string dbPath)
    {
        if(args.Length<2)throw new ArgumentException("backup <new-file> | restore <backup-file> --confirm-offline");
        var path=Path.GetFullPath(args[1]);if(path==dbPath)throw new InvalidOperationException("Destination must differ from database.");
        if(args[0]=="backup"){
            if(File.Exists(path))throw new InvalidOperationException("Backup file already exists.");if(!File.Exists(dbPath))throw new FileNotFoundException("Database not found.");Directory.CreateDirectory(Path.GetDirectoryName(path)!);var temp=path+".partial-"+Guid.NewGuid().ToString("N");
            try{using(var source=Open(dbPath,SqliteOpenMode.ReadOnly))using(var dest=Open(temp,SqliteOpenMode.ReadWriteCreate)){source.BackupDatabase(dest);}Verify(temp);File.Move(temp,path);Console.WriteLine("Backup verified: "+path);}finally{if(File.Exists(temp))File.Delete(temp);}return;
        }
        if (!args.Contains("--confirm-offline"))
            throw new InvalidOperationException("Stop application and explicitly confirm offline restore.");
        if (HasSidecars(dbPath))
            throw new InvalidOperationException("Database sidecars exist. Ensure app stopped and checkpoint safely before restoring.");
        if (HasSidecars(path))
            throw new InvalidOperationException("Backup sidecars exist. Use a verified standalone backup.");
        var restoreId = Guid.NewGuid().ToString("N");
        var stage = dbPath + ".restore-" + restoreId;
        try
        {
            File.Copy(path, stage);
            Verify(stage);
            if (File.Exists(dbPath))
            {
                var timestamp = DateTime.UtcNow.ToString("yyyyMMddHHmmss");
                File.Copy(dbPath, $"{dbPath}.pre-restore-{timestamp}-{restoreId}");
            }
            File.Move(stage, dbPath, true);
            Console.WriteLine("Restore verified. Restart application.");
        }
        finally
        {
            if (File.Exists(stage)) File.Delete(stage);
        }
    }
    private static bool HasSidecars(string path) => File.Exists(path + "-wal") || File.Exists(path + "-shm");
    private static SqliteConnection Open(string path,SqliteOpenMode mode){var c=new SqliteConnection(new SqliteConnectionStringBuilder{DataSource=path,Mode=mode,Pooling=false}.ToString());c.Open();return c;}
    // Only verify our own staging files, so SQLite can close and clean up its sidecars.
    private static void Verify(string path)
    {
        using var connection = Open(path, SqliteOpenMode.ReadWrite);
        using var command = connection.CreateCommand();
        command.CommandText = "PRAGMA journal_mode=DELETE";
        if (!Equals(command.ExecuteScalar(), "delete"))
            throw new InvalidOperationException("Could not prepare a standalone SQLite backup.");
        command.CommandText = "PRAGMA integrity_check";
        using (var integrity = command.ExecuteReader())
            if (!integrity.Read() || integrity.GetString(0) != "ok" || integrity.Read())
                throw new InvalidOperationException("SQLite integrity check failed.");
        command.CommandText = "SELECT Version FROM Schema WHERE Id=1";
        if (command.ExecuteScalar() is not long version || version is < 2 or > DKHLX.Web.Domain.SchemaInfo.CurrentVersion)
            throw new InvalidOperationException("Unsupported backup schema.");
        command.CommandText = "PRAGMA foreign_key_check";
        using var foreignKeys = command.ExecuteReader();
        if (foreignKeys.Read()) throw new InvalidOperationException("SQLite foreign key check failed.");
    }
}
