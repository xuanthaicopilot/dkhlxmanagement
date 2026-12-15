using System.Data.Common;
using System.Globalization;
using System.Text;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore.Diagnostics;
using DKHLX.Web.Services;

namespace DKHLX.Web.Data;

internal sealed class SqliteSearch : DbConnectionInterceptor
{
    internal static readonly SqliteSearch Instance = new();
    internal const string FunctionName = "dkhlx_search_fold";

    // Keep the same function in SQL and for the search term, before paging or counting.
    internal static string Fold(string? value)
    {
        if (string.IsNullOrEmpty(value)) return "";
        var result = new StringBuilder(value.Length);
        foreach (var c in value.Normalize(NormalizationForm.FormD))
        {
            if (char.GetUnicodeCategory(c) is UnicodeCategory.NonSpacingMark or
                UnicodeCategory.SpacingCombiningMark or UnicodeCategory.EnclosingMark) continue;
            result.Append(c is 'Đ' or 'đ' ? 'd' : char.ToLowerInvariant(c));
        }
        return result.ToString();
    }

    internal static string? PhoneOrNull(string value)
    {
        try { return Rules.Phone(value); }
        catch (RuleException) { return null; }
    }

    public override void ConnectionOpened(DbConnection connection, ConnectionEndEventData eventData)
        => Register(connection);

    public override Task ConnectionOpenedAsync(DbConnection connection, ConnectionEndEventData eventData,
        CancellationToken cancellationToken = default)
    {
        Register(connection);
        return Task.CompletedTask;
    }

    private static void Register(DbConnection connection)
    {
        if (connection is SqliteConnection sqlite)
            sqlite.CreateFunction<string?, string>(FunctionName, Fold, isDeterministic: true);
    }
}
