using System.Text;
using System.Text.RegularExpressions;

namespace TextStack.Search.Domain;

/// <summary>
/// The soft key of a book title (#1875): lowercase, one kind of dash, quote and space, and no subtitle after the first
/// ":". "System Design Interview – An Insider's Guide: Volume 2" and "System Design Interview - an Insider’s Guide"
/// have one key. The column reading.books.title_key (migration 0037) makes the same key in SQL; a Persistence test
/// keeps the two equal. Change both together.
/// </summary>
public static class TitleKey
{
    // A compiled Regex, never [GeneratedRegex]: ARM64 (CLAUDE.md).
    // An explicit class, not \s: .NET and PostgreSQL disagree on what \s matches. The same class is in 0037.
    private static readonly Regex Spaces = new(@"[ \t\n\r\f\v]+", RegexOptions.Compiled);

    // The same pairs as the SQL translate() of 0037: dashes → "-", single quotes → "'", double quotes → '"',
    // the no-break space → " ".
    private const string From = "–—‐‑‒―−‘’ʼ`“”„ ";
    private const string To = "-------''''\"\"\" ";

    public static string Of(string title)
    {
        var all = Fold(title);
        var colon = all.IndexOf(':');
        var head = Squeeze(colon < 0 ? all : all[..colon]);
        return head.Length > 0 ? head : Squeeze(all);
    }

    /// <summary>
    /// The whole title, folded the same way but with its subtitle (#1877): "…: Volume 1" is not "…: Volume 2". For a
    /// strict match, as a description from Open Library needs.
    /// </summary>
    public static string Full(string title) => Squeeze(Fold(title));

    private static string Fold(string title)
    {
        var text = new StringBuilder(title.ToLowerInvariant());
        for (var i = 0; i < text.Length; i++)
            if (From.IndexOf(text[i]) is var at and >= 0) text[i] = To[at];
        return text.ToString();
    }

    private static string Squeeze(string s) => Spaces.Replace(s, " ").Trim(' ');
}
