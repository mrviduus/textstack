using Domain.LLM;

namespace Application.Ai;

/// <summary>
/// The Explain feature's prompt, extracted from <c>Api.Endpoints.ExplainEndpoints</c>
/// so the eval harness (TextStack.Ai.Evals) exercises the SAME prompt production
/// serves — a copy would let the two drift. Pure string building, no dependencies.
/// </summary>
public static class ExplainPrompt
{
    /// <summary>Part of the answer cache key. Bump on any prompt change that should reach cached answers.</summary>
    public const int Version = 2;

    /// <summary>A longer text is a passage: it is explained whole, and it is its own context (#2129).</summary>
    public const int MaxPhraseLength = 100;

    /// <summary>
    /// Both prompts for a selected text. <see cref="Version"/> did not change with the passage prompt: a phrase keeps its
    /// prompt, and no answer for a longer text was ever cached.
    /// </summary>
    public static (string System, string User) For(string text, string sentence, string? genre, string targetLang) =>
        text.Trim().Length <= MaxPhraseLength
            ? (BuildSystemPrompt(genre, targetLang), BuildUserPrompt(text, sentence))
            : (BuildPassagePrompt(genre, targetLang), $"Passage: {text.Trim()}");

    private static string BuildPassagePrompt(string? genre, string targetLang)
    {
        var domain = string.IsNullOrWhiteSpace(genre) ? "general" : genre.Trim();
        return
            "You explain a passage of a book to a reader. " +
            $"Domain hint: {domain}. " +
            $"Respond in {LanguageNames.ToEnglishName(targetLang)}. " +
            "Write 3-4 sentences in plain words. Say what the WHOLE passage means, from its first sentence to its last, " +
            "and then what makes it hard: a metaphor, irony, a term, or a step of the argument that the author leaves out. " +
            "Do not define words one by one, and do not repeat the passage. " +
            "No preface, no quotes around the answer, no markdown.";
    }

    public static string BuildSystemPrompt(string? genre, string targetLang)
    {
        var domain = string.IsNullOrWhiteSpace(genre) ? "general" : genre.Trim();
        return
            $"You explain unfamiliar words or phrases to a reader in context. " +
            $"Domain hint: {domain}. " +
            $"Respond in {LanguageNames.ToEnglishName(targetLang)}. " +
            "Write 2-3 sentences. Focus on how the word is used IN THIS SENTENCE, " +
            "not a dictionary definition. If it is a technical term, give the meaning and " +
            "one concrete analogy. No preface, no quotes around the answer, no markdown.";
    }

    public static string BuildUserPrompt(string word, string sentence) =>
        $"Word: {word}\nSentence: {sentence}";
}
