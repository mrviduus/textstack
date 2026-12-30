namespace Domain.Library;

/// <summary>
/// A book in one user's library (table <c>reading.books</c>, ADR-031): an upload, a clip, or a grant
/// (a friend's book, ADR-036). Its id survives renames; removal only sets
/// <see cref="RemovedAt"/>, so what hangs on the book keeps its provenance.
/// </summary>
public class Book
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Title { get; set; } = "";
    public string? Author { get; set; }
    public string? Language { get; set; }
    public string? Description { get; set; }
    public string? Genre { get; set; }
    public int? PublishedYear { get; set; }
    public string[] Tags { get; set; } = [];

    /// <summary>Relative key of the cover on the volume, not a path.</summary>
    public string? CoverKey { get; set; }

    /// <summary>When the cover was stored: its cache version (#1584). Null without a cover; set by the server.</summary>
    public DateTimeOffset? CoverUpdatedAt { get; set; }

    /// <summary>Hidden provenance, opaque JSON: <c>{"kind":"upload"}</c>, <c>{"kind":"clip",…}</c>, <c>{"kind":"grant","ownerUserId":…,"ownerBookId":…}</c>.</summary>
    public string Origin { get; set; } = """{"kind":"upload"}""";

    public bool CheckpointSavingEnabled { get; set; }

    /// <summary>Set by the server: 1 at import, +1 on each accepted metadata edit (owner decision 5); ignored on write.</summary>
    public long Revision { get; set; }

    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public DateTimeOffset? RemovedAt { get; set; }

    /// <summary>When the reader put the book on their public profile (ADR-041); null: private. Never set on a grant.</summary>
    public DateTimeOffset? PublishedAt { get; set; }

    /// <summary>The owner of a granted book (origin kind <c>grant</c>, #1763); null for the reader's own book. Read from <see cref="Origin"/>.</summary>
    public Guid? SharedByUserId { get; set; }

    /// <summary>The owner's name, on the reads that join it; null elsewhere.</summary>
    public string? SharedByName { get; set; }

    /// <summary>A friend's book that its owner lets this reader read: no grants, no new file, no own bytes.</summary>
    public bool IsGrant => SharedByUserId is not null;

    /// <summary>The version being read; null for a book with no file yet.</summary>
    public BookFile? CurrentFile { get; set; }
}
