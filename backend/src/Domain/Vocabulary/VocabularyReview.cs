namespace Domain.Vocabulary;

/// <summary>
/// One answer to a <see cref="VocabularyWord"/>: the request and its result. No table stores it (0025): the card
/// keeps the operation ids of its last 20 answers, and the payload hash and stage before of the newest, for a replay.
/// </summary>
public class VocabularyReview
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid WordId { get; set; }
    public Guid OperationId { get; set; }

    /// <summary>Lowercase hex SHA-256 of the payload's canonical JSON, computed by the server before the write (v2-sync-protocol.md).</summary>
    public string PayloadSha256 { get; set; } = "";

    /// <summary>The review style; the clients own the values.</summary>
    public string ReviewMode { get; set; } = "";

    public bool IsCorrect { get; set; }
    public int? ResponseTimeMs { get; set; }
    /// <summary>Set by the server: the card's stage when the answer was applied; ignored on write.</summary>
    public int StageBefore { get; set; }

    /// <summary>Set by the server: the stage the schedule moved the card to; ignored on write.</summary>
    public int StageAfter { get; set; }

    /// <summary>When the client recorded the answer, by its clock.</summary>
    public DateTimeOffset ClientRecordedAt { get; set; }

    /// <summary>Set by the server: when the card took the answer (a replay: the card's last change); ignored on write.</summary>
    public DateTimeOffset CreatedAt { get; set; }
}
