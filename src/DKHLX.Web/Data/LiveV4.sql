-- Offline migration, executed inside LiveMigration's SQLite write transaction.
ALTER TABLE Contacts ADD COLUMN LastInteractionAt TEXT NULL;
ALTER TABLE Leads ADD COLUMN Score INTEGER NOT NULL DEFAULT 0;
ALTER TABLE Leads ADD COLUMN Grade TEXT NOT NULL DEFAULT 'Unqualified';
ALTER TABLE Leads ADD COLUMN ManualGrade INTEGER NOT NULL DEFAULT 0;
ALTER TABLE Leads ADD COLUMN LastInteractionAt TEXT NULL;


CREATE TABLE "CareHistory" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_CareHistory" PRIMARY KEY AUTOINCREMENT,
    "ContactId" INTEGER NOT NULL,
    "LeadId" INTEGER NOT NULL,
    "Kind" TEXT NOT NULL,
    "Detail" TEXT NOT NULL,
    "Actor" TEXT NOT NULL,
    "At" TEXT NOT NULL,
    CONSTRAINT "FK_CareHistory_Contacts_ContactId" FOREIGN KEY ("ContactId") REFERENCES "Contacts" ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_CareHistory_Leads_LeadId" FOREIGN KEY ("LeadId") REFERENCES "Leads" ("Id") ON DELETE CASCADE
);
CREATE TABLE "ContactPermissions" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_ContactPermissions" PRIMARY KEY AUTOINCREMENT,
    "ContactId" INTEGER NOT NULL,
    "Channel" TEXT NOT NULL,
    "Purpose" TEXT NOT NULL,
    "State" TEXT NOT NULL,
    "Evidence" TEXT NOT NULL,
    "ChangedAt" TEXT NOT NULL,
    CONSTRAINT "FK_ContactPermissions_Contacts_ContactId" FOREIGN KEY ("ContactId") REFERENCES "Contacts" ("Id") ON DELETE CASCADE
);
CREATE TABLE "Conversations" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_Conversations" PRIMARY KEY AUTOINCREMENT,
    "ContactId" INTEGER NOT NULL,
    "LeadId" INTEGER NOT NULL,
    "LiveChannelId" INTEGER NOT NULL,
    "Provider" TEXT NOT NULL,
    "ExternalId" TEXT NOT NULL,
    "VerificationEvidence" TEXT NOT NULL,
    "Paused" INTEGER NOT NULL,
    "LastMessageAt" TEXT NOT NULL,
    "Unread" INTEGER NOT NULL,
    CONSTRAINT "FK_Conversations_Contacts_ContactId" FOREIGN KEY ("ContactId") REFERENCES "Contacts" ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_Conversations_Leads_LeadId" FOREIGN KEY ("LeadId") REFERENCES "Leads" ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_Conversations_LiveChannels_LiveChannelId" FOREIGN KEY ("LiveChannelId") REFERENCES "LiveChannels" ("Id") ON DELETE CASCADE
);
CREATE TABLE "FollowUpExecutions" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_FollowUpExecutions" PRIMARY KEY AUTOINCREMENT,
    "RuleId" INTEGER NOT NULL,
    "LeadId" INTEGER NOT NULL,
    "EventKey" TEXT NOT NULL,
    "RuleRevision" INTEGER NOT NULL,
    "Result" TEXT NOT NULL,
    "At" TEXT NOT NULL,
    CONSTRAINT "FK_FollowUpExecutions_FollowUpRules_RuleId" FOREIGN KEY ("RuleId") REFERENCES "FollowUpRules" ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_FollowUpExecutions_Leads_LeadId" FOREIGN KEY ("LeadId") REFERENCES "Leads" ("Id") ON DELETE CASCADE
);
CREATE TABLE "FollowUpRules" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_FollowUpRules" PRIMARY KEY AUTOINCREMENT,
    "Name" TEXT NOT NULL,
    "Trigger" TEXT NOT NULL,
    "Condition" TEXT NOT NULL,
    "Action" TEXT NOT NULL,
    "Mode" TEXT NOT NULL,
    "Enabled" INTEGER NOT NULL,
    "Revision" INTEGER NOT NULL
);
CREATE TABLE "IntegrationClients" (
    "Id" TEXT NOT NULL CONSTRAINT "PK_IntegrationClients" PRIMARY KEY,
    "LiveChannelId" INTEGER NOT NULL,
    "Name" TEXT NOT NULL,
    "Scopes" TEXT NOT NULL,
    "KeyHash" TEXT NOT NULL,
    "Enabled" INTEGER NOT NULL,
    "CreatedAt" TEXT NOT NULL,
    "ExpiresAt" TEXT NOT NULL,
    "LastUsedAt" TEXT NULL,
    CONSTRAINT "FK_IntegrationClients_LiveChannels_LiveChannelId" FOREIGN KEY ("LiveChannelId") REFERENCES "LiveChannels" ("Id") ON DELETE CASCADE
);
CREATE TABLE "LiveChannels" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_LiveChannels" PRIMARY KEY AUTOINCREMENT,
    "ChannelExternalId" TEXT NOT NULL,
    "Username" TEXT NOT NULL,
    "DisplayName" TEXT NOT NULL,
    "Enabled" INTEGER NOT NULL,
    "LastReceivedAt" TEXT NULL
);
CREATE TABLE "LiveInteractions" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_LiveInteractions" PRIMARY KEY AUTOINCREMENT,
    "LiveSessionId" INTEGER NOT NULL,
    "ClientId" TEXT NOT NULL,
    "SourceEventId" TEXT NOT NULL,
    "ExternalUserId" TEXT NOT NULL,
    "Username" TEXT NOT NULL,
    "DisplayName" TEXT NOT NULL,
    "Kind" TEXT NOT NULL,
    "Content" TEXT NOT NULL,
    "OccurredAt" TEXT NOT NULL,
    "ReceivedAt" TEXT NOT NULL,
    "ContactId" INTEGER NULL,
    "LeadId" INTEGER NULL,
    "SocialIdentityId" INTEGER NULL,
    "State" TEXT NOT NULL,
    "Attempts" INTEGER NOT NULL,
    "NextAttemptAt" TEXT NOT NULL,
    "ErrorCode" TEXT NOT NULL,
    "Reason" TEXT NOT NULL,
    "CreatedContact" INTEGER NOT NULL,
    "CreatedLead" INTEGER NOT NULL,
    "Answered" INTEGER NOT NULL,
    CONSTRAINT "FK_LiveInteractions_Contacts_ContactId" FOREIGN KEY ("ContactId") REFERENCES "Contacts" ("Id"),
    CONSTRAINT "FK_LiveInteractions_IntegrationClients_ClientId" FOREIGN KEY ("ClientId") REFERENCES "IntegrationClients" ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_LiveInteractions_Leads_LeadId" FOREIGN KEY ("LeadId") REFERENCES "Leads" ("Id"),
    CONSTRAINT "FK_LiveInteractions_LiveSessions_LiveSessionId" FOREIGN KEY ("LiveSessionId") REFERENCES "LiveSessions" ("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_LiveInteractions_SocialIdentities_SocialIdentityId" FOREIGN KEY ("SocialIdentityId") REFERENCES "SocialIdentities" ("Id")
);
CREATE TABLE "LiveSessions" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_LiveSessions" PRIMARY KEY AUTOINCREMENT,
    "LiveChannelId" INTEGER NOT NULL,
    "ExternalRoomId" TEXT NOT NULL,
    "StartedAt" TEXT NOT NULL,
    "EndedAt" TEXT NULL,
    CONSTRAINT "FK_LiveSessions_LiveChannels_LiveChannelId" FOREIGN KEY ("LiveChannelId") REFERENCES "LiveChannels" ("Id") ON DELETE CASCADE
);
CREATE TABLE "Messages" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_Messages" PRIMARY KEY AUTOINCREMENT,
    "ConversationId" INTEGER NOT NULL,
    "ExternalId" TEXT NOT NULL,
    "Direction" TEXT NOT NULL,
    "Content" TEXT NOT NULL,
    "State" TEXT NOT NULL,
    "Sender" TEXT NOT NULL,
    "At" TEXT NOT NULL,
    "PhoneReview" TEXT NOT NULL,
    CONSTRAINT "FK_Messages_Conversations_ConversationId" FOREIGN KEY ("ConversationId") REFERENCES "Conversations" ("Id") ON DELETE CASCADE
);
CREATE TABLE "SocialIdentities" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_SocialIdentities" PRIMARY KEY AUTOINCREMENT,
    "ContactId" INTEGER NOT NULL,
    "Provider" TEXT NOT NULL,
    "IdScope" TEXT NOT NULL,
    "ExternalUserId" TEXT NOT NULL,
    "Username" TEXT NOT NULL,
    "DisplayName" TEXT NOT NULL,
    "VerificationEvidence" TEXT NOT NULL,
    "FirstSeenAt" TEXT NOT NULL,
    "LastSeenAt" TEXT NOT NULL,
    CONSTRAINT "FK_SocialIdentities_Contacts_ContactId" FOREIGN KEY ("ContactId") REFERENCES "Contacts" ("Id") ON DELETE CASCADE
);
CREATE INDEX "IX_CareHistory_ContactId_At" ON "CareHistory" ("ContactId", "At");
CREATE INDEX "IX_CareHistory_LeadId" ON "CareHistory" ("LeadId");
CREATE UNIQUE INDEX "IX_ContactPermissions_ContactId_Channel_Purpose" ON "ContactPermissions" ("ContactId", "Channel", "Purpose");
CREATE INDEX "IX_Conversations_ContactId" ON "Conversations" ("ContactId");
CREATE INDEX "IX_Conversations_LeadId" ON "Conversations" ("LeadId");
CREATE UNIQUE INDEX "IX_Conversations_LiveChannelId_Provider_ExternalId" ON "Conversations" ("LiveChannelId", "Provider", "ExternalId");
CREATE INDEX "IX_FollowUpExecutions_LeadId" ON "FollowUpExecutions" ("LeadId");
CREATE UNIQUE INDEX "IX_FollowUpExecutions_RuleId_EventKey" ON "FollowUpExecutions" ("RuleId", "EventKey");
CREATE INDEX "IX_FollowUpRules_Trigger_Enabled" ON "FollowUpRules" ("Trigger", "Enabled");
CREATE INDEX "IX_IntegrationClients_LiveChannelId" ON "IntegrationClients" ("LiveChannelId");
CREATE UNIQUE INDEX "IX_LiveChannels_ChannelExternalId" ON "LiveChannels" ("ChannelExternalId");
CREATE INDEX "IX_LiveInteractions_ClientId" ON "LiveInteractions" ("ClientId");
CREATE INDEX "IX_LiveInteractions_ContactId_OccurredAt" ON "LiveInteractions" ("ContactId", "OccurredAt");
CREATE INDEX "IX_LiveInteractions_LeadId_OccurredAt" ON "LiveInteractions" ("LeadId", "OccurredAt");
CREATE UNIQUE INDEX "IX_LiveInteractions_LiveSessionId_SourceEventId" ON "LiveInteractions" ("LiveSessionId", "SourceEventId");
CREATE INDEX "IX_LiveInteractions_SocialIdentityId" ON "LiveInteractions" ("SocialIdentityId");
CREATE INDEX "IX_LiveInteractions_State_NextAttemptAt_Id" ON "LiveInteractions" ("State", "NextAttemptAt", "Id");
CREATE UNIQUE INDEX "IX_LiveSessions_LiveChannelId_ExternalRoomId" ON "LiveSessions" ("LiveChannelId", "ExternalRoomId");
CREATE UNIQUE INDEX "IX_Messages_ConversationId_ExternalId" ON "Messages" ("ConversationId", "ExternalId");
CREATE INDEX "IX_SocialIdentities_ContactId" ON "SocialIdentities" ("ContactId");
CREATE UNIQUE INDEX "IX_SocialIdentities_Provider_IdScope_ExternalUserId" ON "SocialIdentities" ("Provider", "IdScope", "ExternalUserId");
CREATE TABLE "LiveSettings" ("Id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "DataMode" TEXT NOT NULL);
CREATE TABLE "LiveGaps" (
    "Id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "LiveSessionId" INTEGER NOT NULL REFERENCES "LiveSessions" ("Id") ON DELETE CASCADE,
    "ExternalId" TEXT NOT NULL, "StartedAt" TEXT NOT NULL, "EndedAt" TEXT NOT NULL
);
CREATE UNIQUE INDEX "IX_LiveGaps_LiveSessionId_ExternalId" ON "LiveGaps" ("LiveSessionId","ExternalId");
UPDATE Schema SET Version=4 WHERE Id=1;
