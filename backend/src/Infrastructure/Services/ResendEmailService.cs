using System.Net.Http.Json;
using Application.Identity;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Infrastructure.Services;

public class EmailSettings
{
    public string ResendApiKey { get; set; } = "";
    public string FromEmail { get; set; } = "noreply@textstack.app";
    public string BaseUrl { get; set; } = "";
    /// <summary>Destination for operational alerts (failed jobs, etc.). If empty, alerts are skipped.</summary>
    public string AdminAlertEmail { get; set; } = "";
}

public class ResendEmailService : IEmailService
{
    private readonly HttpClient _http;
    private readonly EmailSettings _settings;
    private readonly ILogger<ResendEmailService> _logger;

    public ResendEmailService(HttpClient http, IOptions<EmailSettings> settings, ILogger<ResendEmailService> logger)
    {
        _http = http;
        _settings = settings.Value;
        _logger = logger;
    }

    /// <summary>A short e-mail gives up after 10 s. Only a book for Send to Kindle uses the client's longer timeout.</summary>
    private static CancellationTokenSource Fast(CancellationToken ct)
    {
        var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromSeconds(10));
        return cts;
    }

    public async Task SendAdminAlertAsync(string subject, string htmlBody, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(_settings.AdminAlertEmail) || string.IsNullOrWhiteSpace(_settings.ResendApiKey))
        {
            _logger.LogDebug("Admin alert skipped (no AdminAlertEmail or ResendApiKey): {Subject}", subject);
            return;
        }

        var payload = new
        {
            from = _settings.FromEmail,
            to = new[] { _settings.AdminAlertEmail },
            subject,
            html = htmlBody,
        };

        try
        {
            _http.DefaultRequestHeaders.Clear();
            _http.DefaultRequestHeaders.Add("Authorization", $"Bearer {_settings.ResendApiKey}");
            using var fast = Fast(ct);
            var response = await _http.PostAsJsonAsync("https://api.resend.com/emails", payload, fast.Token);
            if (!response.IsSuccessStatusCode)
            {
                var body = await response.Content.ReadAsStringAsync(ct);
                _logger.LogError("Admin alert email failed: {Status} {Body}", response.StatusCode, body);
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Admin alert email threw");
        }
    }

    public async Task<EmailOutcome> SendFileAsync(string toEmail, string subject, string text, string fileName, string filePath, string idempotencyKey, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(_settings.ResendApiKey))
        {
            _logger.LogInformation("Send to Kindle skipped (no ResendApiKey)");
            return EmailOutcome.Skipped;
        }

        try
        {
            // ponytail: the file, its base64 and the JSON are in memory at once (about 150 MB for 28 MB). Stream it, or limit
            // the sends at one time, if many readers send big books together.
            var payload = new
            {
                from = _settings.FromEmail,
                to = new[] { toEmail },
                subject,
                text,
                attachments = new[] { new { filename = fileName, content = Convert.ToBase64String(await File.ReadAllBytesAsync(filePath, ct)) } },
            };
            // The key goes on this request only: the typed client is shared, so its default headers are not changed.
            using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails") { Content = JsonContent.Create(payload) };
            request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", _settings.ResendApiKey);
            // A send again after a slow answer (timeout → 502) must not put a second copy on the Kindle.
            request.Headers.Add("Idempotency-Key", idempotencyKey);
            using var response = await _http.SendAsync(request, ct);
            if (response.IsSuccessStatusCode) return EmailOutcome.Sent;
            _logger.LogError("Send to Kindle email failed: {Status} {Body}", response.StatusCode, await response.Content.ReadAsStringAsync(ct));
        }
        catch (Exception ex) when (ex is HttpRequestException or IOException || (ex is TaskCanceledException && !ct.IsCancellationRequested))
        {
            _logger.LogError(ex, "Send to Kindle email threw");
        }
        return EmailOutcome.Failed;
    }

    public async Task<EmailOutcome> SendTextAsync(string toEmail, string subject, string text, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(_settings.ResendApiKey))
        {
            _logger.LogWarning("Email skipped (no ResendApiKey): {Subject}", subject);
            return EmailOutcome.Skipped;
        }

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails")
            {
                Content = JsonContent.Create(new { from = _settings.FromEmail, to = new[] { toEmail }, subject, text }),
            };
            request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", _settings.ResendApiKey);
            using var fast = Fast(ct);
            using var response = await _http.SendAsync(request, fast.Token);
            if (response.IsSuccessStatusCode) return EmailOutcome.Sent;
            _logger.LogError("Email failed: {Subject} {Status} {Body}", subject, response.StatusCode, await response.Content.ReadAsStringAsync(ct));
        }
        catch (Exception ex) when (ex is HttpRequestException || (ex is TaskCanceledException && !ct.IsCancellationRequested))
        {
            _logger.LogError(ex, "Email threw: {Subject}", subject);
        }
        return EmailOutcome.Failed;
    }

    public async Task SendPasswordResetEmailAsync(string toEmail, string resetToken, CancellationToken ct)
    {
        var resetUrl = $"{_settings.BaseUrl}/en/reset-password?token={Uri.EscapeDataString(resetToken)}";

        var html = $"""
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 40px 20px;">
              <h2 style="color: #111827; font-weight: 500; margin-bottom: 16px;">Reset your password</h2>
              <p style="color: #64748b; font-size: 15px; line-height: 1.6;">
                Click the button below to reset your TextStack password. This link expires in 1 hour.
              </p>
              <a href="{resetUrl}" style="display: inline-block; background: #236447; color: #fff; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-size: 15px; margin: 20px 0;">
                Reset Password
              </a>
              <p style="color: #94a3b8; font-size: 13px; margin-top: 24px;">
                If you didn't request this, you can safely ignore this email.
              </p>
            </div>
            """;

        var payload = new
        {
            from = _settings.FromEmail,
            to = new[] { toEmail },
            subject = "Reset your TextStack password",
            html
        };

        _http.DefaultRequestHeaders.Clear();
        _http.DefaultRequestHeaders.Add("Authorization", $"Bearer {_settings.ResendApiKey}");

        using var fast = Fast(ct);
        var response = await _http.PostAsJsonAsync("https://api.resend.com/emails", payload, fast.Token);

        if (!response.IsSuccessStatusCode)
        {
            var body = await response.Content.ReadAsStringAsync(ct);
            _logger.LogError("Resend API error: {Status} {Body}", response.StatusCode, body);
        }
        else
        {
            _logger.LogInformation("Password reset email sent to {Email}", toEmail);
        }
    }
}
