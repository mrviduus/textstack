using Application.Ai;

namespace TextStack.UnitTests;

/// <summary>#2129: a reader gets the whole passage explained, and a phrase as before.</summary>
public class ExplainPromptTests
{
    [Fact]
    public void For_AtMost100Characters_ThePhrasePromptUnchanged()
    {
        var phrase = new string('a', 100);

        var (system, user) = ExplainPrompt.For(phrase, "Its sentence.", "fiction", "uk");

        Assert.Equal(ExplainPrompt.BuildSystemPrompt("fiction", "uk"), system);
        Assert.Equal($"Word: {phrase}\nSentence: Its sentence.", user);
    }

    [Fact]
    public void For_Over100Characters_TheWholePassageInTheReadersLanguage()
    {
        var passage = new string('a', 60) + " " + new string('b', 60);

        var (system, user) = ExplainPrompt.For(passage, "Another sentence.", null, "uk");

        Assert.Contains("WHOLE passage", system);
        Assert.Contains("Respond in Ukrainian.", system);
        Assert.Equal($"Passage: {passage}", user);
    }
}
