using Application.Vocabulary;
using Domain.Vocabulary;

namespace Infrastructure.Persistence.Repositories;

/// <summary>The merge's vocabulary: step 2 (cards by <c>(language, word_key)</c>, with their examples and last answers) and the example hashes of step 7.</summary>
public sealed partial class AccountMergeRepository
{
    private const string SameKey = "a.user_id = @accountId AND g.user_id = @guestId AND a.language = g.language AND a.word_key = g.word_key";

    // The account's tombstone, the guest's live card: the account's id comes back with the guest's
    // card and schedule. Every other pair keeps the account's row as it is.
    private const string ReviveFromGuestCards = $"""
        UPDATE words.vocabulary_words a SET
            word = g.word, translation = g.translation, definition = g.definition, stage = g.stage,
            interval_days = g.interval_days, consecutive_correct = g.consecutive_correct, next_review_at = g.next_review_at,
            last_reviewed_at = g.last_reviewed_at, retired_at = g.retired_at, deleted_at = NULL
        FROM words.vocabulary_words g
        WHERE {SameKey} AND a.deleted_at IS NOT NULL AND g.deleted_at IS NULL
        """;

    // Every survivor, revived or not: a revision past both, so every device's cached one is stale.
    private const string BumpSurvivors = $"""
        UPDATE words.vocabulary_words a SET revision = greatest(a.revision, g.revision) + 1, updated_at = clock_timestamp()
        FROM words.vocabulary_words g
        WHERE {SameKey}
        RETURNING g.id, a.id
        """;

    // The guest card's examples (0026) join the survivor's, oldest first, except a copy (an operation the survivor has;
    // DropCopies counts them). They may still name a guest book until step 3 or 4.
    private const string MoveExamplesToSurvivors = $"""
        UPDATE words.vocabulary_words a SET examples = (
            SELECT jsonb_agg(e ORDER BY (e->>'createdAt')::timestamptz, (e->>'id')::uuid) FROM (
                SELECT e FROM jsonb_array_elements(a.examples) e
                UNION ALL
                SELECT ge FROM jsonb_array_elements(g.examples) ge
                WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(a.examples) ae WHERE ae->>'operationId' = ge->>'operationId')) s(e))
        FROM words.vocabulary_words g
        WHERE {SameKey} AND g.examples <> '[]'
        """;

    // The guest card's last answers (0025) join the survivor's: the guest's device retries them under the survivor's
    // id (the merge's word map), and they must replay. The guest's newest becomes the newest, with its hash (it has no
    // word id, so it stays valid). ponytail: at most 10 of the guest's, so the account keeps 10 of its own; keep more
    // if a device ever queues more than 10 answers to one card.
    private const string MoveLastAnswersToSurvivors = $"""
        UPDATE words.vocabulary_words a SET last_review_operation_ids = (g.last_review_operation_ids[1:10] || a.last_review_operation_ids)[1:20],
            last_review_sha256 = g.last_review_sha256, last_review_stage_before = g.last_review_stage_before
        FROM words.vocabulary_words g
        WHERE {SameKey} AND cardinality(g.last_review_operation_ids) > 0
        """;

    // Emptied by the moves above.
    private const string DeleteEmptiedGuestCards = $"DELETE FROM words.vocabulary_words g USING words.vocabulary_words a WHERE {SameKey}";

    // The rest keep their ids, their examples and their last answers.
    private const string MoveCards = "UPDATE words.vocabulary_words SET user_id = @accountId, updated_at = clock_timestamp() WHERE user_id = @guestId";

    // An example names its card by language and key, which a merge never changes; only its book and file can.
    private const string SelectExamplesToRehash = $"""
        SELECT x.id, x."bookId" AS book_id, x."fileId" AS file_id, x."chapterKey" AS chapter_key, x."bookTitle" AS book_title,
               x.sentence, x."contextualTranslation" AS contextual_translation, w.language, w.word_key, w.id
        FROM words.vocabulary_words w, jsonb_to_recordset(w.examples) AS {VocabularyRepository.ExampleRecord}
        WHERE w.user_id = @accountId AND x.id = ANY(@exampleIds)
        """;

    private const string SetHashesTail = "AS m(id, hash) WHERE t.user_id = @accountId AND t.id = m.id";
    private const string SetExampleHashes = """
        UPDATE words.vocabulary_words w SET examples = (
            SELECT jsonb_agg(CASE WHEN m.hash IS NULL THEN x.e ELSE jsonb_set(x.e, '{payloadSha256}', to_jsonb(m.hash)) END ORDER BY x.o)
            FROM jsonb_array_elements(w.examples) WITH ORDINALITY AS x(e, o)
            LEFT JOIN unnest(@exampleIds, @exampleHashes) AS m(id, hash) ON m.id = (x.e->>'id')::uuid)
        WHERE w.user_id = @accountId AND w.id = ANY(@exampleWordIds)
        """;
}
