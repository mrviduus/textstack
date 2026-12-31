-- 0046_invite_code down: every invite link stops. Friends and requests stay.
ALTER TABLE identity.users DROP COLUMN invite_code;
