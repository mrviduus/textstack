using System.Diagnostics.CodeAnalysis;
using System.Text.RegularExpressions;

namespace TextStack.Search.Domain;

/// <summary>The key of an Open Library work, as <c>OL893415W</c>. The catalog's book identity (#1752).</summary>
public static class WorkKey
{
    // A compiled Regex, never [GeneratedRegex]: ARM64 (CLAUDE.md).
    private static readonly Regex Pattern = new(@"^OL[0-9]{1,12}W\z", RegexOptions.Compiled);

    public const string Rule = "workKey is an Open Library work key, as OL893415W.";

    public static bool IsValid([NotNullWhen(true)] string? key) => key is not null && Pattern.IsMatch(key);

    /// <summary>"/works/OL893415W" → "OL893415W"; null for anything else.</summary>
    public static string? FromPath(string? path) =>
        path?.StartsWith("/works/", StringComparison.Ordinal) == true && IsValid(path[7..]) ? path[7..] : null;
}
