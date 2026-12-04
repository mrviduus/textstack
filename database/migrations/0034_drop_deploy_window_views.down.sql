-- Undoes 0034_drop_deploy_window_views: the 13 views of 0033 come back.

CREATE VIEW public.users AS SELECT * FROM identity.users;
CREATE VIEW public.sessions AS SELECT * FROM identity.sessions;
CREATE VIEW public.books AS SELECT * FROM reading.books;
CREATE VIEW public.book_files AS SELECT * FROM reading.book_files;
CREATE VIEW public.reading_state AS SELECT * FROM reading.reading_state;
CREATE VIEW public.reading_sessions AS SELECT * FROM reading.reading_sessions;
CREATE VIEW public.annotations AS SELECT * FROM reading.annotations;
CREATE VIEW public.vocabulary_words AS SELECT * FROM words.vocabulary_words;
CREATE VIEW public.friend_requests AS SELECT * FROM social.friend_requests;
CREATE VIEW public.shared_chapters AS SELECT * FROM assistant.shared_chapters;
CREATE VIEW public.discussion_checkpoints AS SELECT * FROM assistant.discussion_checkpoints;
CREATE VIEW public.book_insight AS SELECT * FROM assistant.book_insight;
CREATE VIEW public.llm_traces AS SELECT * FROM ops.llm_traces;
