using Application.Common;
using Application.Vocabulary;
using Dapper;
using Domain.Vocabulary;

namespace Infrastructure.Persistence.Repositories;

/// <summary>Dapper implementation of <see cref="IQuestionCardRepository"/> on <c>textstack_v2</c> (ADR-040).</summary>
public sealed class QuestionCardRepository(AppDataSource dataSource) : IQuestionCardRepository
{
    private const string Columns =
        "id, user_id, book_id, chapter_key, question, answer, source, stage, interval_days, consecutive_correct, next_review_at, last_reviewed_at, last_review_operation_id, retired_at, created_at, updated_at, revision";

    private const string SelectForBook =
        $"SELECT {Columns} FROM words.question_cards WHERE user_id = @userId AND book_id = @bookId ORDER BY created_at, id";

    public async Task<IReadOnlyList<QuestionCard>> ListForBookAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return (await conn.QueryAsync<QuestionCard>(new CommandDefinition(SelectForBook, new { userId, bookId }, cancellationToken: ct))).AsList();
    }

    private const string Insert = $"""
        INSERT INTO words.question_cards (id, user_id, book_id, chapter_key, question, answer, source)
        VALUES (@Id, @UserId, @BookId, @ChapterKey, @Question, @Answer, @Source)
        ON CONFLICT (id) DO NOTHING
        RETURNING {Columns}
        """;

    public Task<RevisionedWrite<QuestionCard>> CreateAsync(QuestionCard card, CancellationToken ct) =>
        WriteAsync(Insert, new DynamicParameters(card), ct);

    // One microsecond apart, so the list (by created_at) keeps the order the assistant gave.
    private const string InsertMany = """
        INSERT INTO words.question_cards (id, user_id, book_id, chapter_key, question, answer, source, created_at)
        SELECT c.id, @userId, @bookId, c.chapter_key, c.question, c.answer, c.source, now() + c.n * interval '1 microsecond'
        FROM unnest(@ids, @chapterKeys, @questions, @answers, @sources) WITH ORDINALITY AS c(id, chapter_key, question, answer, source, n)
        ON CONFLICT (id) DO NOTHING
        """;

    private const string SelectMany =
        $"SELECT {Columns} FROM words.question_cards WHERE user_id = @userId AND book_id = @bookId AND id = ANY(@ids) ORDER BY created_at, id";

    public async Task<(IReadOnlyList<QuestionCard> Cards, int Added)> AddAsync(IReadOnlyList<QuestionCard> cards, CancellationToken ct)
    {
        var args = new
        {
            cards[0].UserId,
            cards[0].BookId,
            ids = cards.Select(c => c.Id).ToArray(),
            chapterKeys = cards.Select(c => c.ChapterKey).ToArray(),
            questions = cards.Select(c => c.Question).ToArray(),
            answers = cards.Select(c => c.Answer).ToArray(),
            sources = cards.Select(c => c.Source).ToArray(),
        };
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var added = await conn.ExecuteAsync(new CommandDefinition(InsertMany, args, cancellationToken: ct));
        return ((await conn.QueryAsync<QuestionCard>(new CommandDefinition(SelectMany, args, cancellationToken: ct))).AsList(), added);
    }

    private const string UpdateGuarded = $"""
        UPDATE words.question_cards SET chapter_key = @ChapterKey, question = @Question, answer = @Answer, updated_at = now(), revision = revision + 1
        WHERE user_id = @UserId AND book_id = @BookId AND id = @Id AND revision = @expectedRevision
        RETURNING {Columns}
        """;

    public Task<RevisionedWrite<QuestionCard>> UpdateAsync(QuestionCard card, long expectedRevision, CancellationToken ct)
    {
        var args = new DynamicParameters(card);
        args.Add("expectedRevision", expectedRevision);
        return WriteAsync(UpdateGuarded, args, ct);
    }

    private const string SelectOne = $"SELECT {Columns} FROM words.question_cards WHERE user_id = @UserId AND book_id = @BookId AND id = @Id";

    /// <summary>The written card; on a loss, the card as stored.</summary>
    private async Task<RevisionedWrite<QuestionCard>> WriteAsync(string write, DynamicParameters args, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<QuestionCard>(new CommandDefinition(write, args, cancellationToken: ct)) is { } written
            ? new RevisionedWrite<QuestionCard>(true, written)
            : new RevisionedWrite<QuestionCard>(false, await conn.QuerySingleOrDefaultAsync<QuestionCard>(new CommandDefinition(SelectOne, args, cancellationToken: ct)));
    }

    private const string Delete = "DELETE FROM words.question_cards WHERE user_id = @userId AND id = @id";

    public async Task<bool> DeleteAsync(Guid userId, Guid id, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(Delete, new { userId, id }, cancellationToken: ct)) > 0;
    }

    private const string Lock = $"SELECT {Columns} FROM words.question_cards WHERE user_id = @userId AND id = @id FOR UPDATE";

    // As for a word: due at the server's time plus the interval, and retired once.
    private const string ApplyReview = $"""
        UPDATE words.question_cards SET
            stage = @Stage,
            interval_days = @IntervalDays,
            consecutive_correct = @ConsecutiveCorrect,
            next_review_at = now() + CAST(@IntervalDays AS double precision) * interval '1 day',
            last_reviewed_at = now(),
            last_review_operation_id = @operationId,
            retired_at = COALESCE(retired_at, CASE WHEN @Retire THEN now() END),
            updated_at = now()
        WHERE user_id = @userId AND id = @id
        RETURNING {Columns}
        """;

    public async Task<QuestionCard?> RecordReviewAsync(
        Guid userId, Guid id, Guid operationId, Func<QuestionCard, ReviewSchedule> schedule, CancellationToken ct)
    {
        var args = new DynamicParameters(new { userId, id, operationId });
        await using var tx = await dataSource.BeginAsync(ct);
        var card = await tx.Connection.QuerySingleOrDefaultAsync<QuestionCard>(new CommandDefinition(Lock, args, tx.Transaction, cancellationToken: ct));
        // ponytail: only the last answer is remembered; an older one that comes again counts as new. A word keeps 20,
        // because its answers can wait on a phone with no network. These are online only.
        if (card is not null && card.LastReviewOperationId != operationId)
        {
            args.AddDynamicParams(schedule(card));
            card = await tx.Connection.QuerySingleAsync<QuestionCard>(new CommandDefinition(ApplyReview, args, tx.Transaction, cancellationToken: ct));
        }
        await tx.CommitAsync(ct);
        return card;
    }
}
