using DKHLX.Web.Domain;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.AspNetCore.RateLimiting;
using System.ComponentModel.DataAnnotations;
namespace DKHLX.Web.Pages;
[EnableRateLimiting("login")]
public class LoginModel(SignInManager<AppUser> signIn,UserManager<AppUser> users) : PageModel
{
    [BindProperty,Required,StringLength(100)] public string Username { get; set; } = "";
    [BindProperty,Required,StringLength(200)] public string Password { get; set; } = "";
    public IActionResult OnGet() => User.Identity?.IsAuthenticated == true ? RedirectToPage("/Index") : Page();
    public async Task<IActionResult> OnPostAsync(){if(!ModelState.IsValid)return Page();var u=await users.FindByNameAsync(Username.Trim());if(u!=null&&!u.Disabled){var result=await signIn.PasswordSignInAsync(u,Password,false,true);if(result.Succeeded)return RedirectToPage("/Index");}ModelState.AddModelError("","Không thể đăng nhập. Kiểm tra thông tin hoặc liên hệ quản trị viên.");return Page();}
}
