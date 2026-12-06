using Microsoft.Data.Sqlite;
namespace DKHLX.Web.Services;

internal static class LiveMigration
{
    internal static void Run(string[] args,string path)
    {
        if(args.Length!=3 || args[2]!="--confirm-offline") throw new ArgumentException("migrate-live <new-backup-file> --confirm-offline");
        if(File.Exists(path+"-wal") || File.Exists(path+"-shm")) throw new InvalidOperationException("Stop app and checkpoint SQLite before migration.");
        using var db=new SqliteConnection(new SqliteConnectionStringBuilder {DataSource=path,Mode=SqliteOpenMode.ReadWrite,ForeignKeys=true,Pooling=false}.ToString());
        db.Open();
        using var tx=db.BeginTransaction();
        using var sql=db.CreateCommand();sql.Transaction=tx;sql.CommandText="SELECT Version FROM Schema WHERE Id=1";
        int version=Convert.ToInt32(sql.ExecuteScalar());
        if(version==4){Console.WriteLine("Schema 4 already active.");return;}
        if(version!=3) throw new InvalidOperationException("Expected schema 3. Rehearse migrate-operations on schema 2 first.");
        BackupTool.Run(["backup",args[1]],path);
        using var resource=typeof(LiveMigration).Assembly.GetManifestResourceStream("DKHLX.LiveV4.sql") ?? throw new InvalidOperationException("Missing migration SQL.");
        using var reader=new StreamReader(resource);sql.CommandText=reader.ReadToEnd();sql.ExecuteNonQuery();
        sql.CommandText="PRAGMA foreign_key_check";using(var check=sql.ExecuteReader())if(check.Read())throw new InvalidOperationException("Foreign key check failed.");
        sql.CommandText="PRAGMA integrity_check";if(!Equals(sql.ExecuteScalar(),"ok"))throw new InvalidOperationException("Integrity check failed.");
        tx.Commit();Console.WriteLine("Schema 4 verified. Keep pre-migration snapshot for rollback.");
    }
}
