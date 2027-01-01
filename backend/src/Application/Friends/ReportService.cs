using Application.Identity;
using Application.Sync;
using Contracts.Friends;
using Contracts.Sync;

namespace Application.Friends;

/// <summary>
/// A reader reports another reader (ADR-036 section 8). The report is an email to the founder, and the server keeps no
/// copy: when the email does not go, the reader is told, and sends the report again.
/// </summary>
public sealed class ReportService(IAccountLookup users, IEmailService email, FounderSettings founder)
{
    private static readonly string[] Reasons = ["harassment", "impersonation", "content", "other"];

    public async Task<SyncResult> SendAsync(Guid userId, ReportRequest r, CancellationToken ct)
    {
        if (r.UserId is not { } id || id == userId) return SyncResult.Invalid("userId", "userId is another reader.");
        if (!Reasons.Contains(r.Reason)) return SyncResult.Invalid("reason", $"reason is one of: {string.Join(", ", Reasons)}.");
        var text = r.Text?.Trim() ?? "";
        if (text.Length > ReportRequest.MaxText) return SyncResult.Invalid("text", $"at most {ReportRequest.MaxText} characters");
        if (await users.GetAsync(id, ct) is not { IsGuest: false } reported) return SyncResult.NotFound;
        var reporter = await users.GetAsync(userId, ct);

        // Plain text, and no name in the subject: both names and the words come from readers.
        var body = $"""
            Reason: {r.Reason}

            Reported reader: {reported.Name ?? "(no name)"}
            Account: {reported.Id}

            Sent by: {reporter?.Name ?? "(no name)"}
            Account: {userId}

            {(text.Length > 0 ? text : "(no text)")}
            """;
        var outcome = string.IsNullOrWhiteSpace(founder.Email)
            ? EmailOutcome.Skipped
            : await email.SendTextAsync(founder.Email, $"TextStack: a report about a reader ({r.Reason})", body, ct);
        return outcome == EmailOutcome.Sent ? SyncResult.NoContent : new SyncResult(503, new SyncError("report_unavailable", "The report was not sent. Try again later."));
    }
}
