namespace Application.Identity;

public interface IEmailService
{
    Task SendPasswordResetEmailAsync(string toEmail, string resetToken, CancellationToken ct);

    /// <summary>
    /// Sends an operational alert email (plain HTML) to the configured admin address.
    /// No-op if no admin email is configured. Best-effort — errors are logged, never thrown.
    /// </summary>
    Task SendAdminAlertAsync(string subject, string htmlBody, CancellationToken ct);

    /// <summary>
    /// Sends a plain-text mail with one file attached (Send to Kindle, #2018). <see cref="EmailOutcome.Skipped"/>
    /// when the server has no email key (dev, e2e, CI); <see cref="EmailOutcome.Failed"/> when the email service
    /// refuses the mail or does not answer.
    /// </summary>
    Task<EmailOutcome> SendFileAsync(string toEmail, string subject, string text, string fileName, string filePath, string idempotencyKey, CancellationToken ct);

    /// <summary>Sends a short plain-text mail (a report about a reader). The outcomes are those of <see cref="SendFileAsync"/>.</summary>
    Task<EmailOutcome> SendTextAsync(string toEmail, string subject, string text, CancellationToken ct);
}

public enum EmailOutcome
{
    Sent,
    Skipped,
    Failed,
}
