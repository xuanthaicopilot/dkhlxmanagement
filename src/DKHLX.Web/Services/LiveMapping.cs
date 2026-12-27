using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using DKHLX.Web.Api;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Services;

internal static class LeadClassifier
{
    internal static string Fold(string s) => string.Concat(s.Normalize(NormalizationForm.FormD)
        .Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark))
        .ToLowerInvariant().Replace('đ','d').Normalize(NormalizationForm.FormC);
    internal static (string Service, int Score, string Reason) Analyze(string content, IConfiguration cfg)
    {
        var text = " " + Regex.Replace(Fold(content), @"[^\p{L}\d]+", " ") + " ";
        string service = "";
        if (text.Contains(" so san ")) service = "B số sàn";
        else if (text.Contains(" tu dong ")) service = "B tự động";
        else if (text.Contains(" cap doi ")) service = "Cấp đổi GPLX";
        else if (text.Contains(" nang hang ")) service = "Nâng hạng";
        else {
            var match = Regex.Match(text, @"\b(?:a1|c1e?|d[12]e?|be|ce|de)\b|\b(?:bang|hang|hoc|thi|gplx)\s+([abcd])\b");
            if (match.Success) service = (match.Groups[1].Success ? match.Groups[1].Value : match.Value).ToUpperInvariant();
        }
        (string Name,string Pattern,int Weight)[] rules = [
            ("Học phí",@"\b(hoc phi|hoc phi bn|hp|bao nhieu tien|gia bao nhieu|chi phi)\b",25),
            ("Địa điểm",@"\b(dia diem|o dau|khu vuc|gan nha)\b",15),
            ("Lịch học hoặc thi",@"\b(lich (hoc|thi)|khi nao|bao gio|cuoi tuan)\b",20),
            ("Hồ sơ",@"\b(ho so|giay to|thu tuc)\b",20),
            ("Thi lại hoặc cấp lại",@"\b(thi lai|cap lai)\b",15),
            ("Đăng ký",@"\b(dang ky|dang ki|dky|dk|ghi danh)\b",50),
            ("Chưa quan tâm",@"\b(khong quan tam|khong co nhu cau)\b",-80)];
        var matches = rules.Where(r => Regex.IsMatch(text,r.Pattern)).ToArray();
        var score = (service.Length > 0 ? 15 : 0) + matches.Sum(r => Math.Clamp(cfg.GetValue("Live:Weights:" + r.Name,r.Weight),-100,100));
        return (service, Math.Clamp(score,0,100), string.Join(", ", matches.Select(r => r.Name).Prepend(service).Where(x=>x.Length>0)));
    }
    internal static string Grade(int score) => score switch { >=80 => "ReadyToRegister", >=55 => "Hot", >=25 => "Warm", >0 => "Cold", _ => "Unqualified" };
}

internal class LiveWorker(IServiceScopeFactory scopes, IConfiguration cfg, IHostEnvironment env, ILogger<LiveWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        if (!LiveIntake.Open(cfg, env)) return;
        while (!stop.IsCancellationRequested) {
            try {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDb>();
                var ids = await db.LiveInteractions.AsNoTracking().Where(x => x.State == "Pending" && x.NextAttemptAt <= DateTime.UtcNow)
                    .OrderBy(x=>x.Id).Select(x=>x.Id).Take(40).ToListAsync(stop);
                foreach (var id in ids) {
                    stop.ThrowIfCancellationRequested();
                    try { await Process(db, id, stop); }
                    catch (Exception e) when (!stop.IsCancellationRequested) {
                        db.ChangeTracker.Clear();
                        var row = await db.LiveInteractions.SingleAsync(x=>x.Id==id,stop);
                        if (row.State == "Pending") {
                            row.Attempts++;
                            row.ErrorCode = e.GetType().Name;
                            row.NextAttemptAt = DateTime.UtcNow.AddSeconds(Math.Pow(2,Math.Min(10,row.Attempts)));
                            if (row.Attempts >= 6) row.State = "DeadLetter";
                            await db.SaveChangesAsync(stop);
                        }
                    }
                    db.ChangeTracker.Clear();
                }
                if (ids.Count == 0) await Task.Delay(750,stop);
            } catch (Exception e) when (!stop.IsCancellationRequested) {
                log.LogWarning("LIVE queue unavailable ({ErrorType})",e.GetType().Name);
                await Task.Delay(2000,stop);
            }
        }
    }

    private async Task Process(AppDb db, long id, CancellationToken stop)
    {
        await using var tx = await db.Database.BeginTransactionAsync(stop);
        var ev = await db.LiveInteractions.SingleAsync(x=>x.Id==id,stop);
        if (ev.State != "Pending") return;
        if (!LiveIntake.NumericUserId(ev.ExternalUserId) ||
            string.Equals(ev.ExternalUserId, ev.Username, StringComparison.OrdinalIgnoreCase)) {
            ev.Reason = "Chưa nối: thiếu TikTok user ID xác định";
        } else if (ev.Kind is "Comment" or "Join" or "Gift" or "Follow" or "Share") {
            const string global = "global/user-id";
            var identity = await db.SocialIdentities.SingleOrDefaultAsync(x => x.Provider=="TikTokLIVE" && x.IdScope==global && x.ExternalUserId==ev.ExternalUserId,stop);
            if (identity == null) {
                // Keep legacy records untouched. Select a stable existing contact for the exact numeric ID;
                // no username matching, no remapping or deletion of historical rows.
                var existing = await db.SocialIdentities.Where(x => x.Provider=="TikTokLIVE" && x.ExternalUserId==ev.ExternalUserId &&
                    x.Username!=x.ExternalUserId && x.IdScope.StartsWith("channel/"))
                    .OrderBy(x=>x.ContactId).ThenBy(x=>x.Id).FirstOrDefaultAsync(stop);
                Contact contact;
                if (existing != null) contact = await db.Contacts.SingleAsync(c=>c.Id==existing.ContactId,stop);
                else {
                    contact = new Contact { Name = ev.DisplayName.Length > 0 ? ev.DisplayName : ev.Username.Length > 0 ? ev.Username : "Khách TikTok LIVE", CreatedAt = ev.OccurredAt };
                    db.Contacts.Add(contact); await db.SaveChangesAsync(stop);
                    ev.CreatedContact = true;
                }
                identity = new SocialIdentity { ContactId = contact.Id, Provider="TikTokLIVE", IdScope=global,
                    ExternalUserId=ev.ExternalUserId, FirstSeenAt=ev.OccurredAt };
                db.SocialIdentities.Add(identity);
            }
            if (identity.LastSeenAt <= ev.OccurredAt) {
                identity.LastSeenAt = ev.OccurredAt;
                if (ev.Username.Length>0) identity.Username=ev.Username;
                if (ev.DisplayName.Length>0) identity.DisplayName=ev.DisplayName;
                if (ev.AvatarUrl.Length>0) identity.AvatarUrl=ev.AvatarUrl;
            }
            if (ev.OccurredAt < identity.FirstSeenAt) identity.FirstSeenAt = ev.OccurredAt;
            await db.SaveChangesAsync(stop);
            ev.ContactId = identity.ContactId; ev.SocialIdentityId = identity.Id;
            var customer=await db.Contacts.SingleAsync(c=>c.Id==identity.ContactId,stop);
            if(customer.LastInteractionAt==null || customer.LastInteractionAt<ev.OccurredAt)customer.LastInteractionAt=ev.OccurredAt;
            // Keep customer Name (may have been edited manually); latest display name is in SocialIdentity.
            // Existing lead(s) stay as-is; choose one for future activity, never create by day/service.
            var lead = await db.Leads.Where(l=>l.ContactId==identity.ContactId)
                .OrderBy(l=>l.Status=="Converted" || l.Status=="Lost").ThenBy(l=>l.Id).FirstOrDefaultAsync(stop);
            if (lead != null) ev.LeadId=lead.Id;
            if (ev.Kind=="Comment") {
                var rule = LeadClassifier.Analyze(ev.Content,cfg);
                ev.Reason=rule.Reason;
                var folded = LeadClassifier.Fold(ev.Content);
                var explicitIntent = rule.Reason != rule.Service ||
                    Regex.IsMatch(folded, @"\b(hoc|thi|lam|doi|cap|gia han|nang hang|tu van|can|muon)\b");
                if (rule.Score>0 && explicitIntent && !rule.Reason.Contains("Chưa quan tâm",StringComparison.Ordinal)) {
                    if (lead == null) {
                        var owner = cfg["Live:OwnerUsername"];
                        var ownerId = await (from u in db.Users join ur in db.UserRoles on u.Id equals ur.UserId join r in db.Roles on ur.RoleId equals r.Id
                            where u.NormalizedUserName == (owner ?? "").ToUpper() && !u.Disabled && (r.Name==Roles.Admin || r.Name==Roles.Advisor) select u.Id).FirstOrDefaultAsync(stop);
                        if (ownerId == null) throw new InvalidOperationException("Missing intake owner");
                        lead = new Lead { ContactId=identity.ContactId, Service=rule.Service, Source="TikTok LIVE", OwnerId=ownerId, CreatedAt=ev.OccurredAt };
                        db.Leads.Add(lead); await db.SaveChangesAsync(stop);
                        await Workflows.RecordLead(db,lead,"live-intake","Tiếp nhận nhu cầu từ LIVE");
                        ev.CreatedLead=true;
                    }
                    ev.LeadId=lead.Id;
                    if (lead.Status is not ("Converted" or "Lost")) {
                        if (lead.Service.Length==0 && rule.Service.Length>0) lead.Service=rule.Service;
                        if (!lead.ManualGrade) { lead.Score=Math.Max(lead.Score,rule.Score);lead.Grade=LeadClassifier.Grade(lead.Score); }
                        if (lead.LastInteractionAt==null || lead.LastInteractionAt<ev.OccurredAt) lead.LastInteractionAt=ev.OccurredAt;
                        lead.Version=Guid.NewGuid();
                        // No outbound contact; existing rules may create internal tasks only.
                        await CustomerCare.Trigger(db,lead,ev.CreatedLead ? "LeadCreated" : "LiveCommentReceived","live/"+ev.Id,cfg);
                    }
                }
            }
        }
        ev.State="Processed"; ev.ErrorCode="";
        await db.SaveChangesAsync(stop); await tx.CommitAsync(stop);
    }
}
