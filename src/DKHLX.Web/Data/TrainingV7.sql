ALTER TABLE Leads ADD COLUMN LostReason TEXT NOT NULL DEFAULT '';
ALTER TABLE Enrollments ADD COLUMN RequestedCourseId INTEGER;
ALTER TABLE Enrollments ADD COLUMN BaseCostAgreed INTEGER;
ALTER TABLE Enrollments ADD COLUMN LeaveUntil TEXT;
ALTER TABLE Enrollments ADD COLUMN LeaveReason TEXT NOT NULL DEFAULT '';
ALTER TABLE Documents ADD COLUMN Code TEXT NOT NULL DEFAULT '';
ALTER TABLE Documents ADD COLUMN Required INTEGER NOT NULL DEFAULT 0;
CREATE TABLE Instructors (
    Id INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT NOT NULL, Specialty TEXT NOT NULL, Active INTEGER NOT NULL
);
ALTER TABLE Sessions ADD COLUMN InstructorId INTEGER REFERENCES Instructors(Id);
ALTER TABLE Sessions ADD COLUMN Format TEXT NOT NULL DEFAULT 'Theory';
CREATE INDEX IX_Sessions_InstructorId ON Sessions(InstructorId);
CREATE TABLE Attendance (
    SessionId INTEGER NOT NULL REFERENCES Sessions(Id) ON DELETE CASCADE,
    EnrollmentId INTEGER NOT NULL REFERENCES Enrollments(Id) ON DELETE CASCADE,
    State TEXT NOT NULL, Minutes INTEGER NOT NULL, MarkedAt TEXT NOT NULL, Method TEXT NOT NULL,
    PRIMARY KEY (SessionId, EnrollmentId)
);
CREATE INDEX IX_Attendance_EnrollmentId ON Attendance(EnrollmentId);
CREATE TABLE ExamRounds (
    Id INTEGER PRIMARY KEY AUTOINCREMENT, Title TEXT NOT NULL, Service TEXT NOT NULL,
    PartnerId INTEGER REFERENCES Partners(Id), StartsAt TEXT NOT NULL, Location TEXT NOT NULL, Version TEXT NOT NULL
);
CREATE INDEX IX_ExamRounds_PartnerId ON ExamRounds(PartnerId);
CREATE TABLE ExamAttempts (
    Id INTEGER PRIMARY KEY AUTOINCREMENT, EnrollmentId INTEGER NOT NULL REFERENCES Enrollments(Id),
    RoundId INTEGER NOT NULL REFERENCES ExamRounds(Id), AttemptNo INTEGER NOT NULL, Result TEXT NOT NULL,
    FeeAgreed INTEGER NOT NULL, ResultAt TEXT, Notes TEXT NOT NULL, Version TEXT NOT NULL,
    UNIQUE (EnrollmentId, RoundId), UNIQUE (EnrollmentId, AttemptNo)
);
CREATE INDEX IX_ExamAttempts_RoundId ON ExamAttempts(RoundId);
ALTER TABLE Payments ADD COLUMN ExamAttemptId INTEGER REFERENCES ExamAttempts(Id);
CREATE TABLE Licenses (
    EnrollmentId INTEGER PRIMARY KEY REFERENCES Enrollments(Id), LicenseNumber TEXT NOT NULL UNIQUE,
    IssuedOn TEXT NOT NULL, DeliveredAt TEXT, ReceivedBy TEXT NOT NULL, Evidence TEXT NOT NULL, Version TEXT NOT NULL
);
CREATE TABLE TuitionInstallments (
    Id INTEGER PRIMARY KEY AUTOINCREMENT, EnrollmentId INTEGER NOT NULL REFERENCES Enrollments(Id),
    Number INTEGER NOT NULL, DueOn TEXT NOT NULL, Amount INTEGER NOT NULL, UNIQUE (EnrollmentId, Number)
);
CREATE TABLE ServicePrices (Service TEXT PRIMARY KEY, BaseCost INTEGER NOT NULL, DefaultQuote INTEGER NOT NULL);
CREATE TABLE AdvisorPrices (
    Service TEXT NOT NULL, AdvisorId TEXT NOT NULL, Quote INTEGER NOT NULL, PRIMARY KEY (Service, AdvisorId)
);
CREATE TABLE LiveSessionCosts (LiveSessionId INTEGER PRIMARY KEY, Amount INTEGER NOT NULL);
CREATE TABLE OfficeAutomationRuns (
    Id INTEGER PRIMARY KEY AUTOINCREMENT, EnrollmentId INTEGER, Trigger TEXT NOT NULL,
    Key TEXT NOT NULL UNIQUE, Result TEXT NOT NULL, At TEXT NOT NULL
);
CREATE TABLE CustomerNotices (
    Id TEXT PRIMARY KEY, LeadId INTEGER, EnrollmentId INTEGER, ContactId INTEGER NOT NULL, Channel TEXT NOT NULL,
    Template TEXT NOT NULL, Content TEXT NOT NULL, State TEXT NOT NULL, Actor TEXT NOT NULL,
    CreatedAt TEXT NOT NULL, DeliveredAt TEXT, Result TEXT NOT NULL
);
CREATE INDEX IX_CustomerNotices_ContactId_CreatedAt ON CustomerNotices(ContactId, CreatedAt);
UPDATE Schema SET Version=7 WHERE Id=1 AND Version=6;
