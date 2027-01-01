using Application.Sync;
using Contracts.Friends;

namespace Application.Friends;

/// <summary>
/// "Who can read" (#1763): the owner of a book lets friends read it, and takes it back. A granted book cannot be
/// granted further. The endpoints refuse a guest before they call here.
/// </summary>
public sealed class BookGrantService(IBookGrantRepository grants)
{
    /// <summary>At most this many friends per book.</summary>
    public const int MaxReaders = 50;

    public async Task<SyncResult> ListAsync(Guid userId, Guid bookId, CancellationToken ct) =>
        await grants.ListAsync(userId, bookId, ct) is { } friends
            ? SyncResult.Ok(new BookGrantsDto(friends.Select(ToDto).ToList()))
            : SyncResult.NotFound;

    /// <summary>Grants, or changes the mode of a live grant. No mode: "book only" for a new grant, no change for a live one.</summary>
    public async Task<SyncResult> GrantAsync(Guid userId, Guid bookId, Guid friendUserId, string? mode, CancellationToken ct)
    {
        if (mode is not (null or GrantModes.Book or GrantModes.Together))
            return SyncResult.Invalid("mode", $"{GrantModes.Book} or {GrantModes.Together}");
        var (outcome, friend) = await grants.GrantAsync(userId, bookId, friendUserId, mode, MaxReaders, ct);
        return outcome switch
        {
            GrantOutcome.Created => SyncResult.Created(ToDto(friend!)),
            GrantOutcome.Existing => SyncResult.Ok(ToDto(friend!)),
            GrantOutcome.Limit => SyncResult.Fail(SyncCodes.GrantLimit),
            GrantOutcome.NoContent => SyncResult.Fail(SyncCodes.NoContent),
            _ => SyncResult.NotFound,
        };
    }

    /// <summary>Idempotent: 204 also when there was no live grant.</summary>
    public async Task<SyncResult> RevokeAsync(Guid userId, Guid bookId, Guid friendUserId, CancellationToken ct)
    {
        await grants.RevokeAsync(userId, bookId, friendUserId, ct);
        return SyncResult.NoContent;
    }

    public async Task<SyncResult> CompanionsAsync(Guid userId, Guid bookId, CancellationToken ct) =>
        await grants.CompanionsAsync(userId, bookId, ct) is { } companions
            ? SyncResult.Ok(new CompanionsDto(companions.Select(c => new CompanionDto(c.UserId, c.Name, c.AvatarUrl, c.Fraction)).ToList()))
            : SyncResult.NotFound;

    /// <summary>"Read together" (ADR-036): the owner's materials, for the friend, read only.</summary>
    public async Task<SyncResult> MaterialsAsync(Guid userId, Guid bookId, CancellationToken ct) =>
        await grants.MaterialsAsync(userId, bookId, ct) is { } m
            ? SyncResult.Ok(new SharedMaterialsDto(
                m.Highlights.Select(h => new SharedHighlightDto(h.Id, h.SelectedText, h.NoteText, h.Color, h.Cfi, h.CreatedAt)).ToList(),
                m.Notes.Select(n => new SharedNoteDto(n.Id, n.ChapterKey, n.Text, n.Source, n.CreatedAt)).ToList(),
                m.Flashcards.Select(c => new SharedFlashcardDto(c.Id, c.ChapterKey, c.Question, c.Answer, c.CreatedAt)).ToList()))
            : SyncResult.NotFound;

    private static BookGrantDto ToDto(GrantFriend f) => new(f.UserId, f.Name, f.AvatarUrl, f.CanRead, f.Mode);
}
