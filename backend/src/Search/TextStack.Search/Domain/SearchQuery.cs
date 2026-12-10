namespace TextStack.Search.Domain;

/// <summary>The words a reader searches for: trimmed, 1 to <see cref="MaxLength"/> characters.</summary>
public sealed record SearchQuery
{
    public const int MaxLength = 200;

    public string Text { get; }

    private SearchQuery(string text) => Text = text;

    /// <summary>The query, or null when the words are empty or too long.</summary>
    public static SearchQuery? From(string? raw)
    {
        var text = raw?.Trim();
        return string.IsNullOrEmpty(text) || text.Length > MaxLength ? null : new SearchQuery(text);
    }

    public static string Rule => $"q is 1 to {MaxLength} characters.";
}
