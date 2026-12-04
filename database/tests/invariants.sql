-- invariants.sql — ADR-031's schema rules, checked against a migrated textstack_v2. Read-only.
--
--   psql -X -v ON_ERROR_STOP=1 -d <db> -f database/tests/invariants.sql
--
-- Each block raises (non-zero exit) with the offending names. Adding or dropping a table means
-- editing the expected set below, on purpose: it is ADR-031's table list.

-- The table set: 13 app tables in their domain schemas (ADR-039, 0033). schema_migrations (public) is not
-- counted; data-model.md gives the same count.
-- It is ADR-031's set minus the drops named here (the ETL's ledger, 0003, dropped by 0007; the two transitional
-- tables, book_chapters and ingestion_jobs, dropped by 0010; review_question dropped by 0012, agent_run by 0013,
-- eval_runs by 0018; telegram_links, friendships, book_grants and admin_settings by 0021; wishlist_items (0014) by
-- 0024; vocabulary_reviews and vocabulary_examples by 0027; mcp_access_keys and oauth_grants by 0029;
-- password_reset_tokens by 0030; oauth_clients, oauth_authorization_requests and device_authorizations by 0032), plus
-- friend_requests (0016). 0028 renamed user_refresh_tokens to sessions.
DO $$
DECLARE missing text; extra text;
BEGIN
    WITH adr(t) AS (VALUES
        ('identity.users'), ('identity.sessions'),
        ('reading.books'), ('reading.book_files'),
        ('reading.reading_state'), ('reading.reading_sessions'),
        ('reading.annotations'),
        ('words.vocabulary_words'),
        ('assistant.shared_chapters'), ('assistant.discussion_checkpoints'), ('assistant.book_insight'),
        ('social.friend_requests'),
        ('ops.llm_traces')),
    -- A table in public other than the ledger is extra too: every app table has its domain schema (0033).
    db(t) AS (SELECT schemaname || '.' || tablename FROM pg_tables
              WHERE schemaname IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') OR (schemaname = 'public' AND tablename <> 'schema_migrations'))
    SELECT (SELECT string_agg(t, ', ') FROM (SELECT t FROM adr EXCEPT SELECT t FROM db) m),
           (SELECT string_agg(t, ', ') FROM (SELECT t FROM db EXCEPT SELECT t FROM adr) e)
    INTO missing, extra;
    IF missing IS NOT NULL OR extra IS NOT NULL THEN
        RAISE EXCEPTION 'table set differs from ADR-031 and ADR-039: missing [%], extra [%]', coalesce(missing, ''), coalesce(extra, '');
    END IF;
END $$;

-- Rule 1: every table has a COMMENT.
DO $$
DECLARE bad text;
BEGIN
    SELECT string_agg(relname, ', ') INTO bad FROM pg_class
    WHERE relnamespace::regnamespace::text IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND relkind = 'r' AND relname <> 'schema_migrations'
      AND obj_description(oid, 'pg_class') IS NULL;
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'tables without COMMENT: %', bad; END IF;
END $$;

-- Rule 2: an FK to anything but users starts with user_id (ownership in the key) and follows an
-- UPDATE of it (the guest→account merge reparents by UPDATE … SET user_id; migration 0001); every
-- table with user_id has an FK, except llm_traces (a trace outlives its user).
DO $$
DECLARE bad text;
BEGIN
    SELECT string_agg(conname, ', ') INTO bad FROM pg_constraint
    WHERE contype = 'f' AND connamespace::regnamespace::text IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND confrelid <> 'identity.users'::regclass
      AND (SELECT attname FROM pg_attribute WHERE attrelid = conrelid AND attnum = conkey[1]) NOT LIKE '%user\_id';
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'FKs not scoped by user_id: %', bad; END IF;

    SELECT string_agg(conname, ', ') INTO bad FROM pg_constraint
    WHERE contype = 'f' AND connamespace::regnamespace::text IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND confrelid <> 'identity.users'::regclass
      AND confupdtype <> 'c';
    IF bad IS NOT NULL THEN RAISE EXCEPTION '(user_id, …) FKs without ON UPDATE CASCADE: %', bad; END IF;

    SELECT string_agg(c.relname, ', ') INTO bad FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'user_id' AND NOT a.attisdropped
    WHERE c.relnamespace::regnamespace::text IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND c.relkind = 'r' AND c.relname <> 'llm_traces'
      AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE contype = 'f' AND conrelid = c.oid);
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'tables with user_id but no FK: %', bad; END IF;
END $$;

-- Rule 9: account delete cascades. An FK that neither cascades/sets null nor is deferred would make
-- DELETE FROM users fail; a deferrable one must be INITIALLY DEFERRED.
DO $$
DECLARE bad text;
BEGIN
    SELECT string_agg(conname, ', ') INTO bad FROM pg_constraint
    WHERE contype = 'f' AND connamespace::regnamespace::text IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops')
      AND ((confdeltype IN ('a', 'r') AND NOT condeferred) OR (condeferrable AND NOT condeferred));
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'FKs that block an account delete: %', bad; END IF;
END $$;

-- Names: pk_<table>, fk_<table>_<reftable>_…, ak_…, ck_…, ix_…; no site_id (rule 10); timestamptz (rule 7).
DO $$
DECLARE bad text;
BEGIN
    SELECT string_agg(conname, ', ') INTO bad FROM pg_constraint
    WHERE connamespace::regnamespace::text IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND conrelid <> 'public.schema_migrations'::regclass
      -- relname, not regclass::text: the text names the schema when the search_path does not hold it.
      AND NOT ((contype = 'p' AND conname = 'pk_' || (SELECT relname FROM pg_class WHERE oid = conrelid))
            OR (contype = 'f' AND conname LIKE 'fk\_' || (SELECT relname FROM pg_class WHERE oid = conrelid) || '\_'
                                               || (SELECT relname FROM pg_class WHERE oid = confrelid) || '\_%')
            OR (contype = 'u' AND conname LIKE 'ak\_' || (SELECT relname FROM pg_class WHERE oid = conrelid) || '\_%')
            OR (contype = 'c' AND conname LIKE 'ck\_' || (SELECT relname FROM pg_class WHERE oid = conrelid) || '\_%'));
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'constraint names off convention: %', bad; END IF;

    SELECT string_agg(c.relname, ', ') INTO bad FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_class t ON t.oid = i.indrelid
    WHERE c.relnamespace::regnamespace::text IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops')
      AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conindid = i.indexrelid)
      AND c.relname NOT LIKE 'ix\_' || t.relname || '\_%';
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'index names off convention: %', bad; END IF;

    SELECT string_agg(table_name || '.' || column_name, ', ') INTO bad FROM information_schema.columns
    WHERE table_schema IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND (column_name = 'site_id' OR data_type = 'timestamp without time zone');
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'site_id or timestamp without time zone: %', bad; END IF;
END $$;

-- Rule 6: is_locator() accepts the five schemes (page-name since 0006) and rejects everything else listed.
DO $$
DECLARE bad text;
BEGIN
    SELECT string_agg(x || ' (expected ' || ok || ')', '; ') INTO bad FROM (VALUES
        ('{"version":1,"scheme":"epub-cfi","value":"epubcfi(/6/4)","quote":"abc"}', true),
        ('{"version":1,"scheme":"epub-cfi","value":"epubcfi(/6/4)"}', true),
        ('{"version":1,"scheme":"pdf-page","value":{"page":3}}', true),
        ('{"version":1,"scheme":"page-name","value":{"page":"p01.png","index":0}}', true),
        ('{"version":1,"scheme":"page-name","value":{"page":"p01.png","index":0},"quote":"q"}', false),
        ('{"version":1,"scheme":"page-name","value":null}', false),
        ('{"version":1,"scheme":"Page-Name","value":{"page":"p01.png","index":0}}', false),
        ('{"version":1,"scheme":"textstack-position-v1","value":{"chapterSlug":"a"}}', true),
        ('{"version":1,"scheme":"textstack-anchor-v1","value":{"chapterKey":"a"}}', true),
        ('{"version":1,"scheme":"epub-cfi","value":"x","quote":"' || repeat('a', 64) || '"}', true),
        ('{"version":1,"scheme":"epub-cfi","value":"x","quote":"' || repeat('a', 65) || '"}', false),
        ('{"version":1,"scheme":"epub-cfi","value":"x","quote":5}', false),
        -- An empty quote would make every resume check pass; a null value is not a position.
        ('{"version":1,"scheme":"epub-cfi","value":"x","quote":""}', false),
        ('{"version":1,"scheme":"pdf-page","value":null}', false),
        ('{"version":1,"scheme":"pdf-page","value":{"page":3},"quote":"q"}', false),
        ('{"version":2,"scheme":"pdf-page","value":1}', false),
        ('{"version":"1","scheme":"pdf-page","value":1}', false),
        ('{"version":1,"scheme":"pdf-page"}', false),
        ('{"version":1,"scheme":"foo","value":1}', false),
        ('{}', false), ('[1]', false), ('"s"', false), ('null', false)
    ) v(x, ok) WHERE reading.is_locator(x::jsonb) IS DISTINCT FROM ok;
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'is_locator wrong for: %', bad; END IF;
END $$;

-- Decided item 7 matches accounts by email case-insensitively, so uniqueness must be too.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes
                   WHERE schemaname IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND indexname = 'ix_users_email'
                     AND indexdef LIKE '%UNIQUE%lower(%email%') THEN
        RAISE EXCEPTION 'ix_users_email is not a unique index on lower(email)';
    END IF;
END $$;

-- Migration 0002's indexes, each with its exact definition: the change feeds page by (updated_at,
-- key) within a user; the due queue in page order over live, unretired cards; a family revoke and
-- the sweep's live-member probe; one chapter's checkpoints in page order. The grant sweep's indexes
-- went with oauth_grants (0029), the reset sweep's with password_reset_tokens (0030), the device
-- login's with device_authorizations (0032).
DO $$
DECLARE bad text;
BEGIN
    SELECT string_agg(x.ix, ', ') INTO bad FROM (VALUES
        ('ix_books_user_id_updated_at_id', 'CREATE INDEX % USING btree (user_id, updated_at, id)'),
        ('ix_reading_state_user_id_updated_at_book_id', 'CREATE INDEX % USING btree (user_id, updated_at, book_id)'),
        ('ix_annotations_user_id_updated_at_id', 'CREATE INDEX % USING btree (user_id, updated_at, id)'),
        ('ix_vocabulary_words_user_id_updated_at_id', 'CREATE INDEX % USING btree (user_id, updated_at, id)'),
        ('ix_vocabulary_words_user_id_next_review_at',
         'CREATE INDEX % USING btree (user_id, next_review_at, id) WHERE ((deleted_at IS NULL) AND (retired_at IS NULL))'),
        ('ix_sessions_family_id_expires_at', 'CREATE INDEX % USING btree (family_id, expires_at)'),
        ('ix_discussion_checkpoints_user_id_book_id_chapter_key',
         'CREATE INDEX % USING btree (user_id, book_id, chapter_key, created_at, id)')
    ) x(ix, def)
    WHERE NOT EXISTS (SELECT FROM pg_indexes WHERE schemaname IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND indexname = x.ix AND indexdef LIKE x.def);
    IF bad IS NOT NULL THEN RAISE EXCEPTION '0002 indexes missing or not as defined: %', bad; END IF;
END $$;

-- Migration 0002's columns, present with their nullability: a reset stamps the account; every
-- session names its kind and its family. Whether a replayed token of a live family is found is the
-- repository's sweep and revoke, pinned by its tests.
DO $$
DECLARE bad text;
BEGIN
    SELECT string_agg(x.t || '.' || x.c, ', ') INTO bad FROM (VALUES
        ('users', 'credentials_reset_at', 'YES'),
        ('sessions', 'kind', 'NO'),
        ('sessions', 'family_id', 'NO')
    ) x(t, c, nullable)
    WHERE NOT EXISTS (SELECT FROM information_schema.columns
                      WHERE table_schema IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND table_name = x.t AND column_name = x.c AND is_nullable = x.nullable);
    IF bad IS NOT NULL THEN RAISE EXCEPTION '0002 columns missing or of the wrong nullability: %', bad; END IF;

END $$;

-- sessions (0028, ADR-038): the four kinds; a key and a grant have their columns (ck_sessions_mcp_*); a grant's
-- access hash is unique; a device login is a row with a status (0031). No view but 0033's deploy-window views (0029 dropped 0028's user_refresh_tokens).
DO $$
DECLARE bad text;
BEGIN
    IF pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'ck_sessions_kind'))
       IS DISTINCT FROM 'CHECK ((kind = ANY (ARRAY[''reader''::text, ''admin''::text, ''mcp_key''::text, ''mcp_oauth''::text])))' THEN
        RAISE EXCEPTION 'ck_sessions_kind is not kind IN (reader, admin, mcp_key, mcp_oauth)';
    END IF;

    SELECT string_agg(x, ', ') INTO bad FROM (VALUES ('ck_sessions_mcp_key'), ('ck_sessions_mcp_oauth')) c(x)
    WHERE NOT EXISTS (SELECT FROM pg_constraint WHERE conname = c.x AND conrelid = 'identity.sessions'::regclass);
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'sessions CHECKs missing: %', bad; END IF;

    IF NOT EXISTS (SELECT FROM pg_indexes WHERE schemaname IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND indexname = 'ix_sessions_access_hash'
                   AND indexdef LIKE 'CREATE UNIQUE INDEX % USING btree (access_hash) WHERE (access_hash IS NOT NULL)') THEN
        RAISE EXCEPTION 'ix_sessions_access_hash missing or not unique';
    END IF;

    -- 0030: an OAuth code is spent by the first grant that names it.
    IF NOT EXISTS (SELECT FROM pg_indexes WHERE schemaname IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND indexname = 'ix_sessions_origin_code_hash'
                   AND indexdef LIKE 'CREATE UNIQUE INDEX % USING btree (origin_code_hash) WHERE (origin_code_hash IS NOT NULL)') THEN
        RAISE EXCEPTION 'ix_sessions_origin_code_hash missing or not unique';
    END IF;

    -- 0031: a device login is a reader row; its user code shows one pending login, its device code one row.
    SELECT string_agg(x, ', ') INTO bad FROM (VALUES ('ck_sessions_status'), ('ck_sessions_device_login')) c(x)
    WHERE NOT EXISTS (SELECT FROM pg_constraint WHERE conname = c.x AND conrelid = 'identity.sessions'::regclass);
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'sessions device-login CHECKs missing: %', bad; END IF;
    IF NOT EXISTS (SELECT FROM pg_indexes WHERE schemaname IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND indexname = 'ix_sessions_user_code'
                   AND indexdef LIKE 'CREATE UNIQUE INDEX % USING btree (user_code) WHERE ((status)::text = ''pending''::text)') THEN
        RAISE EXCEPTION 'ix_sessions_user_code missing or not unique while pending';
    END IF;
    IF NOT EXISTS (SELECT FROM pg_indexes WHERE schemaname IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops') AND indexname = 'ix_sessions_device_code_hash'
                   AND indexdef LIKE 'CREATE UNIQUE INDEX % USING btree (device_code_hash) WHERE (device_code_hash IS NOT NULL)') THEN
        RAISE EXCEPTION 'ix_sessions_device_code_hash missing or not unique';
    END IF;

    -- 0033 leaves a view in public for each app table, for one deploy window; 0034 drops them and makes this
    -- check strict again.
    SELECT string_agg(schemaname || '.' || viewname, ', ') INTO bad FROM pg_views
    WHERE schemaname IN ('public', 'identity', 'reading', 'words', 'social', 'assistant', 'ops')
      AND NOT (schemaname = 'public' AND viewname IN (SELECT tablename FROM pg_tables WHERE schemaname IN ('identity', 'reading', 'words', 'social', 'assistant', 'ops')));
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'unexpected views: %', bad; END IF;
END $$;

-- users.wishlist (0023): every element has an id and a work key, and neither is twice in one reader's list
-- (the repository answers a work or an id it already has).
DO $$
DECLARE bad text;
BEGIN
    SELECT string_agg(DISTINCT u.id::text, ', ') INTO bad
    FROM identity.users u
    WHERE EXISTS (SELECT FROM jsonb_array_elements(u.wishlist) e WHERE e->>'id' IS NULL OR e->>'workKey' IS NULL)
       OR (SELECT count(DISTINCT e->>'id') FROM jsonb_array_elements(u.wishlist) e) <> jsonb_array_length(u.wishlist)
       OR (SELECT count(DISTINCT e->>'workKey') FROM jsonb_array_elements(u.wishlist) e) <> jsonb_array_length(u.wishlist);
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'users.wishlist without an id or work key, or with one twice: %', bad; END IF;
END $$;

-- vocabulary_words.examples (0026): every element has an id, an operation id, a payload hash, a sentence and a time;
-- no id is twice (the API makes it), and no operation id is twice on one card (the repository answers it). A book
-- and file it names are the reader's own (the API checks them before the write; no FK checks them now), and a file
-- needs its book.
DO $$
DECLARE bad text;
BEGIN
    SELECT string_agg(DISTINCT w.id::text, ', ') INTO bad
    FROM words.vocabulary_words w
    WHERE EXISTS (SELECT FROM jsonb_array_elements(w.examples) e
                  WHERE e->>'id' IS NULL OR e->>'operationId' IS NULL OR e->>'payloadSha256' IS NULL
                     OR e->>'sentence' IS NULL OR e->>'createdAt' IS NULL
                     OR (e ? 'fileId' AND NOT e ? 'bookId')
                     OR (e ? 'bookId' AND NOT EXISTS (SELECT FROM reading.books b WHERE b.user_id = w.user_id AND b.id = (e->>'bookId')::uuid))
                     OR (e ? 'fileId' AND NOT EXISTS (SELECT FROM reading.book_files f WHERE f.user_id = w.user_id
                                                         AND f.book_id = (e->>'bookId')::uuid AND f.id = (e->>'fileId')::uuid)))
       OR (SELECT count(DISTINCT e->>'operationId') FROM jsonb_array_elements(w.examples) e) <> jsonb_array_length(w.examples);
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'vocabulary_words.examples with a missing field, a foreign book or file, or an operation twice: %', bad; END IF;

    SELECT string_agg(id, ', ') INTO bad FROM (
        SELECT e->>'id' AS id FROM words.vocabulary_words w, jsonb_array_elements(w.examples) e GROUP BY 1 HAVING count(*) > 1) d;
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'vocabulary_words.examples: an example id twice: %', bad; END IF;
END $$;
