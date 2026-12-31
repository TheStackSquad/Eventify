-- Optimistic concurrency for event edits (EVENT finding D9).
-- Every successful edit adds 1. A client sends the version it last read in the If-Match header; if someone else saved in between,
-- the edit is refused with 412 instead of silently overwriting their change.
-- Existing events start at version 1. Nothing in the backend reads events with SELECT *, so adding the column cannot break a scan.
ALTER TABLE events ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
