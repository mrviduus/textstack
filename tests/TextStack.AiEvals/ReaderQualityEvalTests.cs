using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using TextStack.Ai.Core;
using TextStack.Ai.EvalSuite;
using TextStack.Ai.Llm;

namespace TextStack.AiEvals;

/// <summary>#2129: how well Translate and Explain read a book: ambiguous words, technical terms, philosophical concepts,
/// idioms and passages. The live run skips with no <c>OPENAI_API_KEY</c>.</summary>
public class ReaderQualityEvalTests
{
    private static readonly string[] Targets = ["uk", "es"];

    private sealed class FakeLlm(Func<LlmRequest, string> reply) : ILlmService
    {
        public Task<LlmResponse> CompleteAsync(LlmRequest request, CancellationToken ct) =>
            Task.FromResult(new LlmResponse(reply(request), [], new LlmUsage(0, 0, 0m), "fake", Guid.NewGuid()));

        public IAsyncEnumerable<LlmDelta> StreamAsync(LlmRequest request, CancellationToken ct) => throw new NotSupportedException();
    }

    private static ReaderQualityGolden Golden(string text) =>
        ReaderQualityEvalRunner.LoadGoldens().First(g => g.Text.StartsWith(text, StringComparison.Ordinal));

    [Fact]
    public void LoadGoldens_Dataset_EachCategoryIsCovered()
    {
        var counts = ReaderQualityEvalRunner.LoadGoldens().GroupBy(g => g.Category).ToDictionary(g => g.Key, g => g.Count());

        Assert.Equal(["ambiguous", "idiom", "passage", "philosophical", "technical"], counts.Keys.Order());
        Assert.All(counts.Values, n => Assert.True(n >= 4));
        Assert.All(ReaderQualityEvalRunner.LoadGoldens().Where(g => g.Category == ReaderQualityEvalRunner.Passage),
            g => Assert.InRange(g.Text.Length, 101, 500));
    }

    [Fact]
    public void Translate_AWordAndALongIdiom_OnlyTheWordCarriesItsSentence()
    {
        Assert.Contains("Sentence context:", ReaderQualityEvalRunner.Translate(Golden("draft"), "uk", withGenre: false).SystemPrompt);
        Assert.DoesNotContain("Sentence context:", ReaderQualityEvalRunner.Translate(Golden("let the cat"), "uk", withGenre: false).SystemPrompt);
        Assert.Contains("Domain hint: fiction", ReaderQualityEvalRunner.Translate(Golden("draft"), "uk", withGenre: true).SystemPrompt);
    }

    [Fact]
    public async Task RunAsync_AWrongAnswerAndAFailedCall_BothCountAsWrong()
    {
        var goldens = new[] { Golden("draft"), Golden("temper"), Golden("bar") };
        var generator = new FakeLlm(r => r.Messages[^1].Content switch { "draft" => "RIGHT", "temper" => "OTHER", _ => throw new HttpRequestException("boom") });
        var judge = new FakeLlm(r => r.Messages[^1].Content.Contains("Translation: RIGHT") ? "CORRECT\nyes" : "WRONG\nno");

        var cases = await ReaderQualityEvalRunner.RunAsync(generator, judge, goldens, ["uk"],
            (g, lang) => ReaderQualityEvalRunner.Translate(g, lang, withGenre: false), TestContext.Current.CancellationToken);

        Assert.Equal([true, false, false], cases.Select(c => c.Correct));
        Assert.Equal("boom", cases[2].Error);
        Assert.Equal("1/3 [ambiguous 1/3]", ReaderQualityEvalRunner.Summary(cases));
    }

    /// <summary>
    /// Live, about 300 short calls: <c>OPENAI_API_KEY=… EVAL_REPORT_PATH=report.txt dotnet test tests/TextStack.AiEvals
    /// --filter "FullyQualifiedName~ReaderQuality_Live"</c>. Reports, asserts only that the calls worked.
    /// </summary>
    [Fact]
    public async Task ReaderQuality_Live_TranslateAndExplain_ReportsEachCategory()
    {
        Assert.SkipWhen(string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("OPENAI_API_KEY")), "OPENAI_API_KEY not set — eval skipped (opt-in).");
        var ct = TestContext.Current.CancellationToken;
        var models = new OpenAiOptions();
        var judge = Client(new EvalOptions().JudgeModel);
        var all = ReaderQualityEvalRunner.LoadGoldens();
        var words = all.Where(g => g.Category != ReaderQualityEvalRunner.Passage).ToList();

        var lines = new List<string> { $"translate={models.Model}, explain={models.Explain.Model}, judge={new EvalOptions().JudgeModel}" };
        foreach (var withGenre in new[] { false, true })
        {
            Report($"translate en->{string.Join(",", Targets)}, genre={withGenre}", await ReaderQualityEvalRunner.RunAsync(
                Client(models.Model), judge, words, Targets, (g, lang) => ReaderQualityEvalRunner.Translate(g, lang, withGenre), ct));
            Report($"explain in en, genre={withGenre}", await ReaderQualityEvalRunner.RunAsync(
                Client(models.Explain.Model), judge, all, ["en"], (g, lang) => ReaderQualityEvalRunner.Explain(g, lang, withGenre), ct));
        }

        var report = string.Join(Environment.NewLine, lines);
        TestContext.Current.TestOutputHelper?.WriteLine(report);
        if (Environment.GetEnvironmentVariable("EVAL_REPORT_PATH") is { Length: > 0 } path)
            await File.WriteAllTextAsync(path, report, ct);

        void Report(string title, IReadOnlyList<ReaderQualityCase> cases)
        {
            // A bad key or model name fails every case: that is wiring, not a score of zero.
            Assert.True(cases.Count(c => c.Error is not null) * 2 < cases.Count, $"{title}: {cases.FirstOrDefault(c => c.Error is not null)?.Error}");
            lines.Add($"{title}: {ReaderQualityEvalRunner.Summary(cases)}");
            lines.AddRange(cases.Where(c => !c.Correct).Select(c => $"    x {c.Golden.Text} -> {c.TargetLang}: {c.Answer ?? c.Error}"));
        }
    }

    private static OpenAiLlmClient Client(string model) =>
        new(new ConfigurationBuilder().Build(), NullLogger<OpenAiLlmClient>.Instance, model);
}
