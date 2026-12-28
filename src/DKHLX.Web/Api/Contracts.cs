namespace DKHLX.Web.Api;
public record LeadInput(string? Name, string? Phone, string? Email, string? Area, string? Service, string? Source, string? Campaign, string? Notes, string? OwnerId, DateTime? FollowUpAt, int? ContactId, bool ConfirmSeparateContact, bool Consent, string? ConsentEvidence, string? ReferralSource = null, string? ConsentChannel = null, DateTimeOffset? ConsentAt = null, string? Cccd = null);
public record LeadEdit(string? Status, string? Service, string? Source, string? Notes, string? OwnerId, DateTime? FollowUpAt, Guid Version, string? ReferralSource = null, string? LostReason = null, string? Campaign = null);
public record ContactEdit(string? Name, string? Phone, string? Email, string? Area, bool Consent, string? ConsentEvidence, string? ConsentChannel = null, DateTimeOffset? ConsentAt = null, string? Cccd = null);
public record EnrollmentInput(int? LeadId, int? ContactId, int TemplateId, int? PartnerId, int? CourseId, string? OwnerId, long TuitionAgreed, long ReferralAgreed, int? PriceVersionId = null, string? PricingReasonRef = null,
    ContactEdit? NewContact = null, DealInput? Deal = null, DateOnly? TuitionDueOn = null, Guid? OperationId = null, bool UseGeneralPrice = false, long? ExpectedGeneralQuote = null, EnrollmentAddonInput? Addons = null);
public record EnrollmentAddonInput(bool Lookup, bool Correction);
public record DealInput(string Procedure, string? LicenseClass, string? FromClass, string Medical,
    bool Lookup, bool Correction, long? QuotedPrice, long? ServiceCost, long? MedicalCost, long? LookupCost,
    long? CorrectionCost, string RevenueBasis, bool UseGeneralPrice = false, long? ExpectedGeneralQuote = null, bool UseCatalogCost = false);
public record EnrollmentEdit(int? PartnerId, int? CourseId, string? OwnerId, string? Status, string? HandoverStatus, string? HandoverEvidence, Guid Version);
public record FeeInput(long TuitionAgreed, long ReferralAgreed, Guid Version, DateOnly? TuitionDueOn = null, bool UpdateDueDate = false);
public record StepInput(string? Status, DateTime? DueAt, string? Notes, Guid Version);
public record PartnerInput(string? Name, string? Phone, string? Address, string? Notes, bool Active = true);
public record CourseInput(string? Name, string? Service, int PartnerId, DateTime StartAt, DateTime? EndAt, int Capacity, bool Active = true);
public record SessionInput(int CourseId, string? Title, string? Location, DateTime StartAt, DateTime EndAt, int? InstructorId = null, string Format = "Theory");
public record TemplateStepInput(string? Title, int? DueDays);
public record TemplateInput(string? Name, string? Service, List<TemplateStepInput>? Steps, int? PreviousId);
public record ActivityInput(int? LeadId, int? EnrollmentId, string? Title, string? Kind, string? Notes, DateTime? DueAt, string? OwnerId = null, Guid? ZaloOperationId = null, int? ZaloContactId = null);
public record ActivityEdit(bool Done, Guid Version);
public record PaymentInput(int EnrollmentId, string? Kind, string? Recipient, long Amount, string? Reference, string? Notes, DateTime PaidAt, string? OperationId, string? Method = null, int? ExamAttemptId = null);
public record DocInput(string? Title, bool Complete);
public record UserInput(string? Username, string? DisplayName, string? Password, string? Role, int? ContactId, int? PartnerId);
public record UserPassword(string? Password);
public record ImportInput(List<LeadInput>? Rows, bool DryRun);
public record IntakeInput(string? ExternalId, string? Name, string? Phone, string? Email, string? Area, string? Service, string? Source, string? Campaign, bool Consent, string? ConsentEvidence);
public record PartnerStepInput(string? Status, Guid Version);
public record HandoverInput(string? Status, Guid Version);
