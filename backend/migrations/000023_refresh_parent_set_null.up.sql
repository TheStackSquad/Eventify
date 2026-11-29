-- F422: refresh_tokens.parent_id was ON DELETE CASCADE. A rotated token always expires after its parent, so the clean-up job
-- (which deletes expired tokens) also deleted the live token below an expired parent and ended the session early.
-- SET NULL keeps the live token: it simply becomes the oldest token still stored. Each token carries session_started_at itself,
-- so the absolute session limit is not affected.
ALTER TABLE refresh_tokens DROP CONSTRAINT IF EXISTS refresh_tokens_parent_id_fkey;
ALTER TABLE refresh_tokens ADD CONSTRAINT refresh_tokens_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES refresh_tokens(id) ON DELETE SET NULL;
