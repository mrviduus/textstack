using System.Globalization;
using Application.Ai;
using TextStack.Ai.Core;

namespace TextStack.Ai.EvalSuite;

/// <summary>A text that a reader selects in a book, and what it means there. <c>Category</c>: ambiguous, technical,
/// philosophical, idiom, or passage (over 100 characters, for Explain only).</summary>
public record ReaderQualityGolden(string Category, string Text, string Sentence, string Genre, string Meaning);

public record ReaderQualityCase(ReaderQualityGolden Golden, string TargetLang, string? Answer, bool Correct, string? Error);

/// <summary>
/// #2129: the quality of Translate and Explain as the reading screen asks for them: the production prompts, and the text
/// and the context that the client sends. One binary question for each answer: does it carry the meaning that the text has
/// in this place? An error is a wrong case, never a thrown run.
/// </summary>
public static class ReaderQualityEvalRunner
{
    public const string Passage = "passage";
    private const int MaxExplainedLength = 100;

    private const string TranslateJudge =
        "You grade translations for readers of books. Given a text, the sentence it appears in, the meaning it has there, and a " +
        "translation of the text alone, decide whether the translation expresses THAT meaning in natural words of the target " +
        "language (any inflection, synonym, established term or short clarifier is fine; a word-for-word idiom that does not " +
        "exist in the target language is wrong). Reply with CORRECT or WRONG on the first line, then one short reason.";

    private const string ExplainJudge =
        "You grade explanations for readers of books. Given a text that the reader selected, the sentence it appears in, the " +
        "meaning it has there, and an explanation, decide whether the explanation gives THAT meaning of the WHOLE selected " +
        "text (an explanation of another sense, or of one word of a longer text, is wrong). Reply with CORRECT or WRONG on " +
        "the first line, then one short reason.";

    public static IReadOnlyList<ReaderQualityGolden> LoadGoldens() => GoldenLoader.Load<ReaderQualityGolden>("reader_quality.json");

    /// <summary>The request behind a translation: TR-1, a text over 3 words or 40 characters goes with no sentence.</summary>
    public static LlmRequest Translate(ReaderQualityGolden g, string targetLang, bool withGenre)
    {
        var sentence = g.Text.Split(' ').Length <= 3 && g.Text.Length <= 40 ? g.Sentence : null;
        return new LlmRequest(
            TranslatePrompt.BuildSystemPrompt("en", targetLang, withGenre ? g.Genre : null, sentence),
            [new LlmMessage("user", g.Text)], MaxOutputTokens: 1000, FeatureTag: "translate");
    }

    /// <summary>The request behind an explanation. Today the client sends only the first word of a text over 100 characters.</summary>
    public static LlmRequest Explain(ReaderQualityGolden g, string targetLang, bool withGenre)
    {
        var text = g.Text.Length <= MaxExplainedLength ? g.Text : g.Text.Split(' ')[0];
        return new LlmRequest(
            ExplainPrompt.BuildSystemPrompt(withGenre ? g.Genre : null, targetLang),
            [new LlmMessage("user", ExplainPrompt.BuildUserPrompt(text, g.Sentence))], MaxOutputTokens: 500, FeatureTag: "explain");
    }

    /// <summary>Runs <paramref name="request"/> (<see cref="Translate"/> or <see cref="Explain"/>) for each golden and language.</summary>
    public static async Task<IReadOnlyList<ReaderQualityCase>> RunAsync(
        ILlmService generator, ILlmService judge, IReadOnlyList<ReaderQualityGolden> goldens, IReadOnlyList<string> targetLangs,
        Func<ReaderQualityGolden, string, LlmRequest> request, CancellationToken ct)
    {
        var work = goldens.SelectMany(g => targetLangs.Select(lang => (g, lang))).ToList();
        var cases = new ReaderQualityCase[work.Count];
        await Parallel.ForEachAsync(Enumerable.Range(0, work.Count), new ParallelOptions { MaxDegreeOfParallelism = 8, CancellationToken = ct },
            async (i, token) => cases[i] = await RunCaseAsync(generator, judge, work[i].g, work[i].lang, request, token));
        return cases;
    }

    /// <summary>One line of a report: all cases, then each category.</summary>
    public static string Summary(IReadOnlyList<ReaderQualityCase> cases)
    {
        static string Score(IEnumerable<ReaderQualityCase> of) =>
            string.Create(CultureInfo.InvariantCulture, $"{of.Count(c => c.Correct)}/{of.Count()}");
        return $"{Score(cases)} [{string.Join(", ", cases.GroupBy(c => c.Golden.Category).Select(g => $"{g.Key} {Score(g)}"))}]";
    }

    private static async Task<ReaderQualityCase> RunCaseAsync(
        ILlmService generator, ILlmService judge, ReaderQualityGolden g, string lang,
        Func<ReaderQualityGolden, string, LlmRequest> build, CancellationToken ct)
    {
        string? answer = null;
        try
        {
            var request = build(g, lang);
            answer = (await generator.CompleteAsync(request, ct)).Text.Trim();
            var explains = request.FeatureTag == "explain";
            var verdict = await judge.CompleteAsync(new LlmRequest(
                explains ? ExplainJudge : TranslateJudge,
                [new LlmMessage("user",
                    $"Text: {g.Text}\nSentence: {g.Sentence}\nMeaning in this place: {g.Meaning}\nTarget language: {lang}\n" +
                    $"{(explains ? "Explanation" : "Translation")}: {answer}")],
                MaxOutputTokens: 80, FeatureTag: "eval-judge"), ct);
            return new ReaderQualityCase(g, lang, answer, TranslateSenseEvalRunner.IsCorrectVerdict(verdict.Text), null);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return new ReaderQualityCase(g, lang, answer, false, ex.Message);
        }
    }
}
