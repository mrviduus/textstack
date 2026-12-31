-- 0047_messages_read_through down: what each account read is lost. The older Api has no messages.
ALTER TABLE identity.users DROP COLUMN messages_read_through;
