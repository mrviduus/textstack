-- 0022_drop_review_json — the retired chapter review column goes (#1777, #1783 S1)
--
-- What:  ALTER TABLE public.book_insight DROP CONSTRAINT ck_book_insight_review_chapter, DROP COLUMN review_json.
--        The table comment no longer names the chapter review.
-- Why:   chapter reviews are retired (ADR-016). Since PR #1784 no code reads or writes the column.
-- Issue: https://github.com/mrviduus/textstack/issues/1783
-- Compatibility: the running Api (PR #1784 and later) does not name the column, so the deploy window is safe.
--        The Api counts this file for readiness, so /me/v2 answers 503 until it is applied; compose runs the
--        migrator first.
-- Down:  0022_drop_review_json.down.sql adds the column back, NULL, with its CHECK. The old legacy reviews (2 rows on
--        production) come back only from a backup taken before this ran.

ALTER TABLE public.book_insight DROP CONSTRAINT ck_book_insight_review_chapter;
ALTER TABLE public.book_insight DROP COLUMN review_json;
COMMENT ON TABLE public.book_insight IS
    'Discussion. An assistant conclusion about a book or chapter; one per book and chapter.';
