using DKHLX.Web.Domain;
using Microsoft.Data.Sqlite;

namespace DKHLX.Web.Services;

internal static class OperationsMigration
{
    internal static void Run(string[] args, string dbPath)
    {
        if (args.Length != 3 || args[2] != "--confirm-offline")
            throw new InvalidOperationException("migrate-operations <new-backup-file> --confirm-offline");
        if (!File.Exists(dbPath))
            throw new InvalidOperationException("Database not found. Start the app to initialize a new database.");
        if (File.Exists(dbPath + "-wal") || File.Exists(dbPath + "-shm"))
            throw new InvalidOperationException("Stop the application and checkpoint SQLite before migration.");

        using var connection = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = dbPath, Mode = SqliteOpenMode.ReadWrite, ForeignKeys = true, Pooling = false,
        }.ToString());
        connection.Open();
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "SELECT Version FROM Schema WHERE Id=1";
        if (Convert.ToInt32(command.ExecuteScalar()) is >=3 and <=SchemaInfo.CurrentVersion)
        {
            Console.WriteLine("Database already at the current schema version.");
            return;
        }
        if (Convert.ToInt32(command.ExecuteScalar()) != 2)
            throw new InvalidOperationException("Only schema 2 can be upgraded by this migration.");

        BackupTool.Run(["backup", args[1]], dbPath);
        command.CommandText = """
            ALTER TABLE Leads ADD COLUMN ReferralSource TEXT NOT NULL DEFAULT '';
            ALTER TABLE Activities ADD COLUMN State TEXT NOT NULL DEFAULT 'Open';
            ALTER TABLE Activities ADD COLUMN CreatedBy TEXT NULL;
            ALTER TABLE Activities ADD COLUMN PerformedBy TEXT NULL;
            ALTER TABLE Activities ADD COLUMN ClosedBy TEXT NULL;
            ALTER TABLE Activities ADD COLUMN OriginalDueAt TEXT NULL;
            ALTER TABLE Activities ADD COLUMN ActualAt TEXT NULL;
            ALTER TABLE Activities ADD COLUMN ReviewAt TEXT NULL;
            ALTER TABLE Activities ADD COLUMN Reason TEXT NOT NULL DEFAULT '';
            ALTER TABLE Activities ADD COLUMN NextStep TEXT NOT NULL DEFAULT '';
            ALTER TABLE Activities ADD COLUMN Outcome TEXT NULL;
            ALTER TABLE Activities ADD COLUMN SourceKey TEXT NULL;
            ALTER TABLE Activities ADD COLUMN PreviousActivityId INTEGER NULL;
            UPDATE Activities SET State=CASE WHEN Done=1 THEN 'Done' ELSE 'Open' END, OriginalDueAt=DueAt;
            UPDATE Activities SET SourceKey='lead-appointment:' || LeadId
                WHERE Id IN (
                    SELECT MIN(a.Id) FROM Activities a JOIN Leads l ON l.Id=a.LeadId
                    WHERE a.Kind='Appointment' AND a.Done=0 AND a.DueAt=l.FollowUpAt
                        AND l.Status NOT IN ('Lost','Converted')
                    GROUP BY a.LeadId
                );
            INSERT INTO Activities (LeadId,OwnerId,Title,Kind,Notes,DueAt,Done,CreatedAt,Version,State,OriginalDueAt,SourceKey)
                SELECT l.Id,CASE WHEN EXISTS (SELECT 1 FROM AspNetUsers u WHERE u.Id=l.OwnerId AND u.Disabled=0)
                    THEN l.OwnerId ELSE '' END,
                    'Cuộc hẹn từ Lead','Appointment','Chuyển từ mốc hẹn trước nâng cấp',l.FollowUpAt,0,@at,
                    upper(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-' || hex(randomblob(2)) || '-' ||
                    hex(randomblob(2)) || '-' || hex(randomblob(6))), 'Open', l.FollowUpAt,'lead-appointment:' || l.Id
                FROM Leads l WHERE l.FollowUpAt IS NOT NULL AND l.Status NOT IN ('Lost','Converted')
                    AND NOT EXISTS (SELECT 1 FROM Activities a WHERE a.SourceKey='lead-appointment:' || l.Id);
            CREATE INDEX IX_Activities_SourceKey ON Activities(SourceKey);
            CREATE TABLE AssignmentChanges (
                Id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, Scope TEXT NOT NULL, RecordId INTEGER NOT NULL,
                PreviousOwnerId TEXT NULL, OwnerId TEXT NOT NULL, ActorId TEXT NULL, Reason TEXT NOT NULL,
                At TEXT NOT NULL, LegacyBaseline INTEGER NOT NULL
            );
            CREATE INDEX IX_AssignmentChanges_Scope_RecordId ON AssignmentChanges(Scope,RecordId);
            INSERT INTO AssignmentChanges (Scope,RecordId,OwnerId,Reason,At,LegacyBaseline)
                SELECT 'Lead',Id,OwnerId,'Mốc chuyển đổi dữ liệu',@at,1 FROM Leads;
            INSERT INTO AssignmentChanges (Scope,RecordId,OwnerId,Reason,At,LegacyBaseline)
                SELECT 'Enrollment',Id,OwnerId,'Mốc chuyển đổi dữ liệu',@at,1 FROM Enrollments;
            CREATE TABLE ActivityChanges (
                Id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, ActivityId INTEGER NOT NULL, Action TEXT NOT NULL,
                ActorId TEXT NOT NULL, At TEXT NOT NULL, PreviousDueAt TEXT NULL, DueAt TEXT NULL,
                PreviousOwnerId TEXT NULL, OwnerId TEXT NULL, Reason TEXT NOT NULL
            );
            CREATE INDEX IX_ActivityChanges_ActivityId ON ActivityChanges(ActivityId);
            CREATE TABLE AttributionEvents (
                Id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, Kind TEXT NOT NULL, LeadId INTEGER NULL,
                EnrollmentId INTEGER NULL, ActivityId INTEGER NULL, AssignmentId INTEGER NULL,
                Source TEXT NOT NULL, ReferralSource TEXT NOT NULL, OwnerId TEXT NULL,
                PerformerId TEXT NOT NULL, ConfirmedBy TEXT NOT NULL, CreditedTo TEXT NULL,
                OccurredAt TEXT NOT NULL, RecordedAt TEXT NOT NULL
            );
            CREATE INDEX IX_AttributionEvents_EnrollmentId ON AttributionEvents(EnrollmentId);
            UPDATE Schema SET Version=3 WHERE Id=1;
            """;
        command.Parameters.AddWithValue("@at", DateTime.UtcNow);
        command.ExecuteNonQuery();
        command.CommandText = "PRAGMA foreign_key_check";
        using (var result = command.ExecuteReader())
            if (result.Read()) throw new InvalidOperationException("Migration failed the foreign-key check.");
        transaction.Commit();
        Console.WriteLine("Schema 3 verified. Keep the version 2 backup for offline rollback.");
    }
}
