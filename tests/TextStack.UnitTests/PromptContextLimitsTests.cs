using Api.Endpoints;

namespace TextStack.UnitTests;

public class PromptContextLimitsTests
{
    [Theory]
    [InlineData(100, 35, true)]
    [InlineData(101, 2, false)]
    [InlineData(5, 36, false)]
    public void InvalidPromptContext_LongGenreOrLanguage_Refused(int genre, int language, bool valid) =>
        Assert.Equal(valid, CompatEndpoints.InvalidPromptContext(new string('g', genre), "en", new string('l', language)) is null);

    [Fact]
    public void InvalidPromptContext_NothingSent_Valid() =>
        Assert.Null(CompatEndpoints.InvalidPromptContext(null, null, null));
}
