using Microsoft.Data.Sqlite;
namespace DKHLX.Web.Services;
public static class BackupTool
{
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
    private static void Verify(string path){using var c=Open(path,SqliteOpenMode.ReadWrite);using var cmd=c.CreateCommand();cmd.CommandText="PRAGMA integrity_check";if(!string.Equals(cmd.ExecuteScalar()?.ToString(),"ok",StringComparison.Ordinal))throw new InvalidOperationException("SQLite integrity check failed.");cmd.CommandText="SELECT Version FROM Schema WHERE Id=1";if(Convert.ToInt32(cmd.ExecuteScalar()) is not (2 or 3 or DKHLX.Web.Domain.SchemaInfo.CurrentVersion))throw new InvalidOperationException("Unsupported backup schema.");}
}
