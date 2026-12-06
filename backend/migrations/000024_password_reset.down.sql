-- The plain-text tokens cleared by the up migration cannot be restored (they lived 15 minutes anyway).
DROP TRIGGER IF EXISTS trg_email_outbox_scrub_reset_token ON email_outbox;
DROP FUNCTION IF EXISTS email_outbox_scrub_reset_token();
DROP INDEX IF EXISTS idx_email_outbox_reset_recipient;
ALTER TABLE users DROP COLUMN IF EXISTS password_changed_at;
