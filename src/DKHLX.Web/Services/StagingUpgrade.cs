using Microsoft.Data.Sqlite;
using System.Text.Json;

namespace DKHLX.Web.Services;

internal static class StagingUpgrade
{
    internal const string MarkerName = ".approve-dkhlx-v22-upgrade.json";
    private sealed record Approval(string BackupDirectory, string ChannelUsername, string? ClientId, string? KeyHash);

    // This marker is provisioned separately in the staging volume, never in the image.
    internal static void RunIfApproved(string dbPath)
    {
        var directory = Path.GetDirectoryName(dbPath)!;
        var marker = Path.Combine(directory, MarkerName);
        if (!File.Exists(marker)) return;
        var approval = JsonSerializer.Deserialize<Approval>(File.ReadAllText(marker))
            ?? throw new InvalidOperationException("Staging upgrade approval is missing.");
        if (!Path.IsPathFullyQualified(approval.BackupDirectory) || !Directory.Exists(approval.BackupDirectory))
            throw new InvalidOperationException("Staging backup directory is unavailable.");
        var name = Rules.Required(approval.ChannelUsername, 25).TrimStart('@').ToLowerInvariant();
        if (!System.Text.RegularExpressions.Regex.IsMatch(name, @"^[a-z0-9._]{1,24}$"))
            throw new InvalidOperationException("Staging channel username is invalid.");

        var clientId = approval.ClientId;
        var keyHash = approval.KeyHash;
        if ((clientId == null) != (keyHash == null) || clientId != null &&
            (!Guid.TryParseExact(clientId, "N", out _) || keyHash!.Length != 64 || !keyHash.All(Uri.IsHexDigit)))
            throw new InvalidOperationException("Staging credential metadata is invalid.");

        // Old SQLite connections must be closed before leaving WAL mode. SQLite fails if a
        // competing connection is still using WAL. Coolify is also configured stop-then-start.
        using var upgradeLock = new FileStream(Path.Combine(directory, ".dkhlx-v22-upgrade.lock"),
            FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        int version;
        using (var db = Open(dbPath))
        using (var command = db.CreateCommand())
        {
            command.CommandText = "SELECT Version FROM Schema WHERE Id=1";
            version = Convert.ToInt32(command.ExecuteScalar());
            if (version is <2 or >DKHLX.Web.Domain.SchemaInfo.CurrentVersion)
                throw new InvalidOperationException("Unrecognized source schema for staging upgrade.");
            if (version >= DKHLX.Web.Domain.SchemaInfo.CurrentVersion)
                return;
            if (version < DKHLX.Web.Domain.SchemaInfo.LegacyVersion)
            {
                command.CommandText = "PRAGMA journal_mode=DELETE";
                if (!string.Equals(command.ExecuteScalar()?.ToString(), "delete", StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("Staging SQLite must be stopped before the upgrade.");
            }
        }

        string Backup(string phase) => Path.Combine(approval.BackupDirectory,
            $"staging-before-{phase}-{DateTime.UtcNow:yyyyMMddTHHmmssZ}-{Guid.NewGuid():N}.db");

        if (version == 2) OperationsMigration.Run(["migrate-operations", Backup("schema-3"), "--confirm-offline"], dbPath);
        if (version < 4) LiveMigration.Run(["migrate-live", Backup("schema-4"), "--confirm-offline"], dbPath);
        if (version < 5) LiveMigration.RunChannels(["migrate-live-channels", Backup("schema-5"), "--confirm-offline"], dbPath);
        if (version < 6) LiveMigration.RunOffice(["migrate-office", Backup("schema-6"), "--confirm-offline"], dbPath);
        if (version < 7) LiveMigration.RunTraining(["migrate-training", Backup("schema-7"), "--confirm-offline"], dbPath);

        using (var db = Open(dbPath))
        using (var tx = db.BeginTransaction())
        using (var command = db.CreateCommand())
        {
            command.Transaction = tx;
            command.CommandText = """
                INSERT INTO LiveChannels(ChannelExternalId,Username,DisplayName,Enabled)
                SELECT @channelId,@username,@username,0
                WHERE NOT EXISTS (SELECT 1 FROM LiveChannels WHERE lower(Username)=@username);
                """;
            command.Parameters.AddWithValue("@channelId", "tiktok-" + name);
            command.Parameters.AddWithValue("@username", name);
            command.ExecuteNonQuery();
            if (clientId != null)
            {
                command.CommandText = """
                    INSERT INTO IntegrationClients(Id, LiveChannelId, Name, Scopes, KeyHash, Enabled, CreatedAt, ExpiresAt)
                    SELECT @clientId, Id, 'DKHLX Windows LIVE', 'live.events.write', @keyHash, 1, @created, @expires
                    FROM LiveChannels WHERE lower(Username)=@username
                      AND NOT EXISTS (SELECT 1 FROM IntegrationClients WHERE Id=@clientId)
                    ORDER BY Id LIMIT 1;
                    """;
                command.Parameters.AddWithValue("@clientId", clientId);
                command.Parameters.AddWithValue("@keyHash", keyHash!);
                var now = DateTime.UtcNow;
                command.Parameters.AddWithValue("@created", now);
                command.Parameters.AddWithValue("@expires", now.AddDays(7));
                command.ExecuteNonQuery();
            }
            tx.Commit();
        }
        File.Move(marker, Path.Combine(directory, $".completed-v22-{Guid.NewGuid():N}.json"));
        Console.WriteLine("Staging schema 7 ready. New channel starts disabled.");
    }

    private static SqliteConnection Open(string path)
    {
        var connection = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource=path,Mode=SqliteOpenMode.ReadWrite,ForeignKeys=true,Pooling=false,DefaultTimeout=5
        }.ToString());
        connection.Open();
        return connection;
    }
}
