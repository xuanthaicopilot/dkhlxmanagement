-- Run offline on a verified SQLite backup copy first, then on the target only at approved rollout.
-- Retain audit history; this is an additive index and does not change schema version or record contents.
CREATE INDEX IF NOT EXISTS "IX_AuditLogs_Entity_RecordId_Id" ON "AuditLogs" ("Entity", "RecordId", "Id");
