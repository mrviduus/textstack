using Application;
using Application.Identity;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace TextStack.UnitTests;

/// <summary>The admin session lifetimes come from configuration (#1777); unset keeps the old defaults.</summary>
public class AdminSessionSettingsTests
{
    [Fact]
    public void AddAuthSettings_NoAdminSection_KeepsTheDefaults() =>
        Assert.Equal((15, 7), Lifetimes([]));

    [Fact]
    public void AddAuthSettings_AdminSection_BindsTheLifetimes() =>
        Assert.Equal((30, 14), Lifetimes(new() { ["Admin:AccessTokenMinutes"] = "30", ["Admin:RefreshTokenDays"] = "14" }));

    [Fact]
    public void AddAuthSettings_UpperLimits_Bind() =>
        Assert.Equal((1440, 365), Lifetimes(new() { ["Admin:AccessTokenMinutes"] = "1440", ["Admin:RefreshTokenDays"] = "365" }));

    [Theory]
    [InlineData("Admin:AccessTokenMinutes", "0")]
    [InlineData("Admin:AccessTokenMinutes", "1441")]
    [InlineData("Admin:RefreshTokenDays", null)] // an empty value binds to 0
    [InlineData("Admin:RefreshTokenDays", "366")]
    public void AddAuthSettings_OutOfRange_Throws(string key, string? value) =>
        Assert.Throws<OptionsValidationException>(() => Lifetimes(new() { [key] = value }));

    private static (int Minutes, int Days) Lifetimes(Dictionary<string, string?> values)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(values).Build();
        using var services = new ServiceCollection().AddAuthSettings(config).BuildServiceProvider();
        var settings = services.GetRequiredService<IOptions<AdminSessionSettings>>().Value;
        return (settings.AccessTokenMinutes, settings.RefreshTokenDays);
    }
}
