-- Password reset (F407, F409, F410, F411, F421).
-- F409: users.reset_token now holds the SHA-256 hash of the token, never the token. Tokens in the old format are plain text and live 15 minutes, so they are dropped.
UPDATE users SET reset_token = NULL, reset_token_expiry = NULL WHERE reset_token IS NOT NULL;
-- F407: the time of the last password change; an access token issued before it is refused.
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;
-- The throttle (3 reset emails per address per hour) counts recent reset emails by recipient.
CREATE INDEX IF NOT EXISTS idx_email_outbox_reset_recipient ON email_outbox (lower(recipient_email), created_at) WHERE template_type = 'PASSWORD_RESET';
-- The raw token stays in the outbox only until the email is sent (or given up): then this trigger removes it.
CREATE OR REPLACE FUNCTION email_outbox_scrub_reset_token() RETURNS trigger AS $$
BEGIN
  IF NEW.template_type = 'PASSWORD_RESET' AND ((NEW.sent_at IS NOT NULL AND OLD.sent_at IS NULL) OR (NEW.status = 'dead' AND OLD.status IS DISTINCT FROM 'dead')) THEN
    NEW.payload := NEW.payload - 'token';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_email_outbox_scrub_reset_token ON email_outbox;
CREATE TRIGGER trg_email_outbox_scrub_reset_token BEFORE UPDATE ON email_outbox FOR EACH ROW EXECUTE FUNCTION email_outbox_scrub_reset_token();
