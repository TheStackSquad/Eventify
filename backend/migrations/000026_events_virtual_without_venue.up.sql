-- A virtual event has no venue (EVENT finding E4). The apply script gives this file the next free migration number.
-- venue_name, city and state were NOT NULL, so a virtual event could not be created at all (the insert failed with a 500).
-- They now accept NULL, and a CHECK keeps physical events honest: a physical event still needs all three.
-- Existing rows are untouched, and every one of them already has the three values, so the CHECK validates at once.
-- Before deploying: any code that reads venue_name, city or state into a plain string (not a pointer or sql.NullString)
-- will fail on a virtual event's NULL. Search the backend for those columns (see the patch notes).
ALTER TABLE events ALTER COLUMN venue_name DROP NOT NULL;
ALTER TABLE events ALTER COLUMN city DROP NOT NULL;
ALTER TABLE events ALTER COLUMN state DROP NOT NULL;

ALTER TABLE events
    ADD CONSTRAINT chk_events_physical_has_venue
    CHECK (event_type::text <> 'physical' OR (venue_name IS NOT NULL AND city IS NOT NULL AND state IS NOT NULL));
