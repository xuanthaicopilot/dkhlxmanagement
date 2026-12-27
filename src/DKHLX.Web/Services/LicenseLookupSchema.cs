using DKHLX.Web.Data;
using Microsoft.EntityFrameworkCore;
namespace DKHLX.Web.Services;
internal static class LicenseLookupSchema
{
    internal static async Task Ensure(AppDb db)
    {
        await using var tx=await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS LicenseLookupSecrets (Id INTEGER NOT NULL PRIMARY KEY, ProtectedKey TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS LicenseLookupBatches (
                Id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, OperationId TEXT NOT NULL, Partner TEXT NOT NULL,
                CreatedBy TEXT NOT NULL, CreatedAt TEXT NOT NULL, SentAt TEXT NULL, CancelledAt TEXT NULL, MemberCount INTEGER NOT NULL, MemberIds TEXT NOT NULL);
            CREATE UNIQUE INDEX IF NOT EXISTS IX_LicenseLookupBatches_OperationId ON LicenseLookupBatches(OperationId);
            CREATE TABLE IF NOT EXISTS LicenseLookups (
                Id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, ContactId INTEGER NOT NULL REFERENCES Contacts(Id) ON DELETE RESTRICT,
                Fingerprint TEXT NOT NULL, Last4 TEXT NOT NULL,
                Scope TEXT NOT NULL, State TEXT NOT NULL, Attempt INTEGER NOT NULL, PreviousId INTEGER NULL REFERENCES LicenseLookups(Id) ON DELETE RESTRICT,
                ProtectedRetryReason TEXT NOT NULL, CreatedBy TEXT NOT NULL, CreatedAt TEXT NOT NULL, Version TEXT NOT NULL,
                BatchId INTEGER NULL REFERENCES LicenseLookupBatches(Id) ON DELETE RESTRICT, SentAt TEXT NULL, ResultAt TEXT NULL,
                ResultKind TEXT NOT NULL, ProtectedResult TEXT NOT NULL, CustomerFee INTEGER NULL, PartnerFee INTEGER NULL,
                CustomerReceived INTEGER NOT NULL, CustomerRefunded INTEGER NOT NULL, PartnerPaid INTEGER NOT NULL, RefundIfNotFound INTEGER NOT NULL);
            CREATE UNIQUE INDEX IF NOT EXISTS IX_LicenseLookups_Fingerprint_Scope_Attempt ON LicenseLookups(Fingerprint,Scope,Attempt);
            CREATE INDEX IF NOT EXISTS IX_LicenseLookups_ContactId_Id ON LicenseLookups(ContactId,Id);
            CREATE INDEX IF NOT EXISTS IX_LicenseLookups_State_Id ON LicenseLookups(State,Id);
            CREATE INDEX IF NOT EXISTS IX_LicenseLookups_BatchId ON LicenseLookups(BatchId);
            CREATE INDEX IF NOT EXISTS IX_LicenseLookups_PreviousId ON LicenseLookups(PreviousId);
            CREATE TABLE IF NOT EXISTS LicenseLookupDocuments (
                Id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, LookupId INTEGER NOT NULL REFERENCES LicenseLookups(Id) ON DELETE RESTRICT,
                Kind TEXT NOT NULL, ProtectedBytes BLOB NOT NULL, CreatedBy TEXT NOT NULL, CreatedAt TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS IX_LicenseLookupDocuments_LookupId_Kind_Id ON LicenseLookupDocuments(LookupId,Kind,Id);
            """);
        await tx.CommitAsync();
    }
}
