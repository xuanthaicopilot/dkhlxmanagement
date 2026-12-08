using Microsoft.Data.Sqlite;
namespace DKHLX.Web.Services;

internal static class LiveMigration
{
    internal static void Run(string[] args,string path) => Apply(args,path,3,4,sql=>{
        using var resource=typeof(LiveMigration).Assembly.GetManifestResourceStream("DKHLX.LiveV4.sql")
            ?? throw new InvalidOperationException("Missing migration SQL.");
        using var reader=new StreamReader(resource);
        sql.CommandText=reader.ReadToEnd();
        sql.ExecuteNonQuery();
    });

    internal static void RunChannels(string[] args,string path) => Apply(args,path,4,5,sql=>{
        sql.CommandText="ALTER TABLE LiveChannels ADD COLUMN ArchivedAt TEXT; UPDATE Schema SET Version=5 WHERE Id=1 AND Version=4;";
        sql.ExecuteNonQuery();
    });

    internal static void RunOffice(string[] args,string path) => Apply(args,path,5,6,sql=>{
        sql.CommandText="""
            ALTER TABLE Contacts ADD COLUMN ConsentChannel TEXT NOT NULL DEFAULT '';
            ALTER TABLE Contacts ADD COLUMN IdentityFingerprint TEXT;
            CREATE UNIQUE INDEX IX_Contacts_IdentityFingerprint ON Contacts(IdentityFingerprint);
            ALTER TABLE Enrollments ADD COLUMN TuitionDueOn TEXT;
            ALTER TABLE Payments ADD COLUMN Method TEXT NOT NULL DEFAULT 'Unclassified';
            ALTER TABLE AuditLogs ADD COLUMN Detail TEXT NOT NULL DEFAULT '';
            UPDATE Schema SET Version=6 WHERE Id=1 AND Version=5;
            """;
        sql.ExecuteNonQuery();
    });

    internal static void RunTraining(string[] args,string path) => Apply(args,path,6,7,sql=>{
        using var resource=typeof(LiveMigration).Assembly.GetManifestResourceStream("DKHLX.TrainingV7.sql")
            ?? throw new InvalidOperationException("Missing training migration SQL.");
        using var reader=new StreamReader(resource);
        sql.CommandText=reader.ReadToEnd();
        sql.ExecuteNonQuery();
    });

    private static void Apply(string[] args,string path,int source,int target,Action<SqliteCommand> migrate)
    {
        if(args.Length!=3 || args[2]!="--confirm-offline") throw new ArgumentException(args[0]+" <new-backup-file> --confirm-offline");
        if(File.Exists(path+"-wal") || File.Exists(path+"-shm")) throw new InvalidOperationException("Stop app and checkpoint SQLite before migration.");
        using var db=new SqliteConnection(new SqliteConnectionStringBuilder {DataSource=path,Mode=SqliteOpenMode.ReadWrite,ForeignKeys=true,Pooling=false}.ToString());
        db.Open();
        using var tx=db.BeginTransaction();
        using var sql=db.CreateCommand();sql.Transaction=tx;sql.CommandText="SELECT Version FROM Schema WHERE Id=1";
        int version=Convert.ToInt32(sql.ExecuteScalar());
        if(version==target){Console.WriteLine($"Schema {target} already active.");return;}
        if(version!=source) throw new InvalidOperationException($"Expected schema {source}. Apply earlier migrations in order.");
        BackupTool.Run(["backup",args[1]],path);
        migrate(sql);
        sql.CommandText="PRAGMA foreign_key_check";using(var check=sql.ExecuteReader())if(check.Read())throw new InvalidOperationException("Foreign key check failed.");
        sql.CommandText="PRAGMA integrity_check";if(!Equals(sql.ExecuteScalar(),"ok"))throw new InvalidOperationException("Integrity check failed.");
        tx.Commit();Console.WriteLine($"Schema {target} verified. Keep pre-migration snapshot for rollback.");
    }
}
