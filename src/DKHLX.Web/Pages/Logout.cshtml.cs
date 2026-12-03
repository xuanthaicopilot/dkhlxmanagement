using DKHLX.Web.Domain;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
namespace DKHLX.Web.Pages;
public class LogoutModel(SignInManager<AppUser> signIn) : PageModel { public async Task<IActionResult> OnPostAsync(){await signIn.SignOutAsync();return RedirectToPage("/Login");} }
