-- Down: give virtual events a placeholder so the columns can be NOT NULL again. This changes data (NULL becomes 'Online').
ALTER TABLE events DROP CONSTRAINT IF EXISTS chk_events_physical_has_venue;
UPDATE events SET venue_name = 'Online' WHERE venue_name IS NULL;
UPDATE events SET city = 'Online' WHERE city IS NULL;
UPDATE events SET state = 'Online' WHERE state IS NULL;
ALTER TABLE events ALTER COLUMN venue_name SET NOT NULL;
ALTER TABLE events ALTER COLUMN city SET NOT NULL;
ALTER TABLE events ALTER COLUMN state SET NOT NULL;
