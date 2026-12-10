using TextStack.Search.Domain;

namespace TextStack.UnitTests.Search;

/// <summary>A friend's book matches the Open Library card when the titles differ only in small ways (#1875).</summary>
public class TitleKeyTests
{
    [Theory]
    [InlineData("System Design Interview – An Insider’s Guide: Volume 2", "system design interview - an insider's guide")]
    [InlineData("  System  Design Interview - an Insider's Guide ", "system design interview - an insider's guide")]
    [InlineData("“Dune” Messiah", "\"dune\" messiah")]
    [InlineData(": Only a subtitle", ": only a subtitle")]
    [InlineData("Дюна: Їжак", "дюна")]
    public void Of_TitleWithDashesQuotesSpacesOrSubtitle_TheSoftKey(string title, string key) =>
        Assert.Equal(key, TitleKey.Of(title));

    [Fact]
    public void Full_TwoVolumes_TwoKeysAndTheSameKeyWithAnotherDash() =>
        Assert.Equal(
            ("system design interview - an insider's guide: volume 2", false),
            (TitleKey.Full("System Design Interview \u2013 An Insider\u2019s Guide: Volume 2"),
             TitleKey.Full("X: Volume 1") == TitleKey.Full("X: Volume 2")));
}
