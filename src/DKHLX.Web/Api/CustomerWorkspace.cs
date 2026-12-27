using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private static IQueryable<Lead> PersonDemands(AppDb db, ClaimsPrincipal u) =>
        u.IsInRole(Roles.Coordinator) ? Leads(db,u).Where(_=>false) : Leads(db,u);

    private static IQueryable<Contact> PersonMatches(AppDb db, ClaimsPrincipal u, string? q)
    {
        var query=VisibleContacts(db,u).Where(c=>!LiveQuarantine.HiddenOnlyContactIds(db).Contains(c.Id));
        var term=q?.Trim()??"";
        if(term=="") return query;
        var key=SqliteSearch.Fold(term);
        var phone=term.StartsWith('#')?null:SqliteSearch.PhoneOrNull(term);
        var code=phone==null && int.TryParse(term.TrimStart('#'),out var id)?id:0;
        var handle=term.TrimStart('@').ToLowerInvariant();
        var demands=PersonDemands(db,u);
        var registrations=Enrollments(db,u);
        // Identity only by existing Contact ID; no fuzzy merging and no unscoped rows.
        return query.Where(x=>(key!="" && SqliteSearch.Fold(x.Name).Contains(key))
            || (phone!=null && x.Phone==phone)
            || (phone==null && x.Phone.Contains(term))
            || (code>0 && (x.Id==code || demands.Any(l=>l.ContactId==x.Id&&l.Id==code)
                    || registrations.Any(e=>e.ContactId==x.Id&&e.Id==code)))
            || (u.IsInRole(Roles.Admin)||u.IsInRole(Roles.Advisor)) &&
                (db.SocialIdentities.Any(i=>i.ContactId==x.Id&&(i.Username.ToLower()==handle||i.ExternalUserId==term))
                 || db.LiveInteractions.Any(e=>e.ContactId==x.Id&&e.Username.ToLower()==handle)));
    }

    private sealed record PersonRow(int Id,string Name,string Phone,string? Email,string Area,DateTime? ConsentAt,
        int DemandCount,int EnrollmentCount,int CaringCount);

    private static IQueryable<PersonRow> PersonRows(AppDb db,ClaimsPrincipal u,IQueryable<Contact> query)
    {
        var demands=PersonDemands(db,u);
        var registrations=Enrollments(db,u);
        var admin=IsAdmin(u);
        return query.Select(x=>new PersonRow(x.Id,x.Name,MaskPhone(x.Phone,admin),admin?x.Email:null,x.Area,x.ConsentAt,
            demands.Count(l=>l.ContactId==x.Id),registrations.Count(e=>e.ContactId==x.Id),
            demands.Count(l=>l.ContactId==x.Id&&l.Status!="Lost"&&l.Status!="Converted")));
    }
}
