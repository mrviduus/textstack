PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE books (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    original_name TEXT NOT NULL,
    file_id TEXT, sha256 TEXT, size INTEGER, format TEXT,
    imported_at INTEGER, opened_at INTEGER,
    server_file_id TEXT, server_sha256 TEXT, server_size INTEGER, server_format TEXT,
    has_content INTEGER NOT NULL DEFAULT 0,
    content_removed INTEGER NOT NULL DEFAULT 0,
    removed_at TEXT,
    blocked TEXT
  , upload_failures INTEGER NOT NULL DEFAULT 0);
INSERT INTO books VALUES('c410ab40-cd2e-47c0-918c-f3acdfd76f46','TS Synthetic KF8','TextStack Fixture','Synthetic.mobi','7af5729e-e3ca-4a82-b94e-2c012b8c074b','0dbb3e25f6a8a3e9b31c6fc9c2f93d513bd211ff4d7deab5d8a3b7db323b00e8',52497,'mobi',1795498831130,1795964150169,'7af5729e-e3ca-4a82-b94e-2c012b8c074b','0dbb3e25f6a8a3e9b31c6fc9c2f93d513bd211ff4d7deab5d8a3b7db323b00e8',52497,'mobi',1,0,NULL,NULL,0);
CREATE TABLE reading_state (
    book_id TEXT PRIMARY KEY,
    position TEXT,
    file_id TEXT,
    revision INTEGER,
    revision_file_id TEXT,
    completed_at TEXT
  );
INSERT INTO reading_state VALUES('c410ab40-cd2e-47c0-918c-f3acdfd76f46','{"fraction":0,"at":1795499016703}','7af5729e-e3ca-4a82-b94e-2c012b8c074b',3,'7af5729e-e3ca-4a82-b94e-2c012b8c074b','2026-11-24T05:43:36.703+00:00');
CREATE TABLE annotations (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    file_id TEXT,
    highlight TEXT NOT NULL,
    revision INTEGER,
    deleted_at TEXT,
    mine INTEGER NOT NULL DEFAULT 0,
    note TEXT,
    note_dirty INTEGER NOT NULL DEFAULT 0,
    note_known INTEGER NOT NULL DEFAULT 1
  );
INSERT INTO annotations VALUES('8cf318e3-090e-448b-aa62-1e988bd49bb6','c410ab40-cd2e-47c0-918c-f3acdfd76f46','7af5729e-e3ca-4a82-b94e-2c012b8c074b','{"id":"8cf318e3-090e-448b-aa62-1e988bd49bb6","cfi":"epubcfi(/6/2!/4/18,/1:25,/1:28)","index":0,"quote":"for","selectedText":"for","prefix":"ne 3.Part one filler, written ","suffix":" this fixture. Line 4.Part one","color":"quote","at":1795964181415}',NULL,NULL,1,NULL,0,1);
CREATE TABLE reading_sessions (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT NOT NULL,
    duration_seconds INTEGER NOT NULL,
    words_read INTEGER NOT NULL,
    start_percent REAL NOT NULL,
    end_percent REAL NOT NULL
  );
INSERT INTO reading_sessions VALUES('ce552180-9123-4e62-8c52-5d25e4ccf4d6','c410ab40-cd2e-47c0-918c-f3acdfd76f46','2026-11-28T20:05:13.757Z','2026-11-28T20:05:28.168Z',14,0,0.084828711256117462,0.084828711256117462);
INSERT INTO reading_sessions VALUES('69b6e4bf-d136-46b5-9f9d-dafbb25632aa','c410ab40-cd2e-47c0-918c-f3acdfd76f46','2026-11-28T20:05:51.525Z','2026-11-28T20:07:29.321Z',97,0,0.084828711256117462,0.084828711256117462);
INSERT INTO reading_sessions VALUES('8b62ed6b-7d97-41d1-9f42-a12989f75342','c410ab40-cd2e-47c0-918c-f3acdfd76f46','2026-11-29T14:56:10.443Z','2026-11-29T14:56:37.758Z',27,0,0.084828711256117462,0.084828711256117462);
CREATE TABLE outbox (
    kind TEXT NOT NULL,
    target TEXT NOT NULL,
    gen INTEGER NOT NULL DEFAULT 1,
    failures INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (kind, target)
  );
INSERT INTO outbox VALUES('session','ce552180-9123-4e62-8c52-5d25e4ccf4d6',1,0);
INSERT INTO outbox VALUES('session','69b6e4bf-d136-46b5-9f9d-dafbb25632aa',1,0);
INSERT INTO outbox VALUES('annotation','8cf318e3-090e-448b-aa62-1e988bd49bb6',1,0);
INSERT INTO outbox VALUES('session','8b62ed6b-7d97-41d1-9f42-a12989f75342',1,0);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
INSERT INTO meta VALUES('upgrade:notes','1');
INSERT INTO meta VALUES('account','1015a3f2-f870-46b5-9006-5a602e30d308');
INSERT INTO meta VALUES('cursor:library','NjM5MzEwOTU2Mjk0ODIwNDgwOmM0MTBhYjQwY2QyZTQ3YzA5MThjZjNhY2RmZDc2ZjQ2');
INSERT INTO meta VALUES('cursor:reading','NjM5MzEwOTU3ODYzODg1NDUxOjAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAw');
CREATE TABLE vocabulary (
    id TEXT PRIMARY KEY,
    word TEXT NOT NULL,
    language TEXT NOT NULL,
    stage INTEGER NOT NULL,
    translation TEXT
  );
CREATE UNIQUE INDEX books_sha256 ON books (sha256);
CREATE INDEX annotations_book ON annotations (book_id);
COMMIT;
