using Application.Library;
using Application.Sync;
using Application.Vocabulary;
using Contracts.Sync;
using Domain.Library;
using Infrastructure.Persistence.Repositories;
using TextStack.Vocabulary;

namespace TextStack.Persistence.Tests.Vocabulary;

/// <summary>ADR-040: the reader writes question cards about a book and reviews them on the schedule of the words.</summary>
public class QuestionCardServiceTests(PostgresFixture db)
{
    private readonly LibraryRepository _library = new(db.DataSource);
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private QuestionCardService Service => new(new BookAccess(_library), new QuestionCardRepository(db.DataSource), new SrsEngine());

    private static QuestionCardRequest Card(string question, string answer = "To avoid two charges.", long? revision = null) => new(null, question, answer, revision);

    private async Task<IReadOnlyList<QuestionCardDto>> ListAsync(Book book) =>
        Assert.IsAssignableFrom<IReadOnlyList<QuestionCardDto>>((await Service.ListAsync(book.UserId, book.Id, Ct)).Body);

    [Fact]
    public async Task SaveAsync_WrittenRetriedAndEdited_OneCardThatKeepsItsSchedule()
    {
        var book = await db.NewReaderWithBookAsync();
        var id = Guid.NewGuid();

        var created = await Service.SaveAsync(book.UserId, book.Id, id, Card("Why idempotency?"), Ct);
        var retried = await Service.SaveAsync(book.UserId, book.Id, id, Card("Why idempotency?"), Ct);
        await Service.RecordReviewAsync(book.UserId, id, new(Guid.NewGuid(), true), Ct);
        var edited = await Service.SaveAsync(book.UserId, book.Id, id, Card("Why is idempotency needed?", revision: 1), Ct);
        // Another device still holds the first text.
        var stale = await Service.SaveAsync(book.UserId, book.Id, id, Card("Other words", revision: 1), Ct);

        Assert.Equal((201, 200, 200, 409), (created.Status, retried.Status, edited.Status, stale.Status));
        var card = Assert.Single(await ListAsync(book));
        Assert.Equal(("Why is idempotency needed?", 1, 2L, "reader"), (card.Question, card.Stage, card.Revision, card.Source));
    }

    [Fact]
    public async Task RecordReviewAsync_SameAnswerTwice_AppliedOnceAndDueLater()
    {
        var book = await db.NewReaderWithBookAsync();
        var id = Guid.NewGuid();
        await Service.SaveAsync(book.UserId, book.Id, id, Card("Why?"), Ct);
        Assert.True(Assert.Single(await ListAsync(book)).NextReviewAt <= DateTimeOffset.UtcNow.AddMinutes(1));

        var answer = new QuestionCardReviewRequest(Guid.NewGuid(), true);
        var first = (QuestionCardDto)(await Service.RecordReviewAsync(book.UserId, id, answer, Ct)).Body!;
        var again = (QuestionCardDto)(await Service.RecordReviewAsync(book.UserId, id, answer, Ct)).Body!;

        Assert.Equal((1, first.NextReviewAt), (again.Stage, again.NextReviewAt));
        Assert.InRange(first.NextReviewAt - first.LastReviewedAt!.Value, TimeSpan.FromHours(23), TimeSpan.FromHours(25));
    }

    [Fact]
    public async Task RemoveAsync_BookWithCards_DeletesItsCardsAndNoOthers()
    {
        var book = await db.NewReaderWithBookAsync();
        var other = await db.NewBookAsync(book.UserId, "Another book");
        await Service.SaveAsync(book.UserId, book.Id, Guid.NewGuid(), Card("Goes"), Ct);
        await Service.SaveAsync(book.UserId, other.Id, Guid.NewGuid(), Card("Stays"), Ct);

        await _library.RemoveAsync(book.UserId, book.Id, Ct);

        Assert.Equal((0L, 1L), (await db.CountAsync("question_cards", book.UserId, book.Id), await db.CountAsync("question_cards", book.UserId, other.Id)));
        // A form that was open on another device adds nothing to the deleted book.
        Assert.Equal((409, SyncCodes.BookRemoved), Code(await Service.SaveAsync(book.UserId, book.Id, Guid.NewGuid(), Card("Late"), Ct)));
        Assert.Empty(await ListAsync(book));
    }

    [Fact]
    public async Task AnotherReader_CannotSeeWriteReviewOrDeleteTheCard()
    {
        var book = await db.NewReaderWithBookAsync();
        var theirs = await db.NewReaderWithBookAsync();
        var id = Guid.NewGuid();
        await Service.SaveAsync(book.UserId, book.Id, id, Card("Mine"), Ct);

        Assert.Equal(404, (await Service.ListAsync(theirs.UserId, book.Id, Ct)).Status);
        Assert.Equal((409, SyncCodes.IdConflict), Code(await Service.SaveAsync(theirs.UserId, theirs.Id, id, Card("Taken"), Ct)));
        Assert.Equal(404, (await Service.SaveAsync(theirs.UserId, theirs.Id, id, Card("Taken", revision: 1), Ct)).Status);
        Assert.Equal(404, (await Service.RecordReviewAsync(theirs.UserId, id, new(Guid.NewGuid(), false), Ct)).Status);
        Assert.Equal(404, (await Service.DeleteAsync(theirs.UserId, id, Ct)).Status);
        Assert.Equal("Mine", Assert.Single(await ListAsync(book)).Question);
        Assert.Equal(204, (await Service.DeleteAsync(book.UserId, id, Ct)).Status);
    }

    [Fact]
    public async Task SaveAsync_BlankOrTooLong_RefusedByField()
    {
        var book = await db.NewReaderWithBookAsync();
        async Task<string?> Field(QuestionCardRequest r) => ((SyncError)(await Service.SaveAsync(book.UserId, book.Id, Guid.NewGuid(), r, Ct)).Body!).Field;

        Assert.Equal(("question", "question", "answer"),
            (await Field(Card(" ")), await Field(Card(new string('a', 501))), await Field(Card("Why?", new string('a', 2001)))));
        Assert.Equal(201, (await Service.SaveAsync(book.UserId, book.Id, Guid.NewGuid(), Card(new string('a', 500), new string('b', 2000)), Ct)).Status);
    }

    private static (int, string) Code(SyncResult r) => (r.Status, Assert.IsType<SyncError>(r.Body).Code);
}
