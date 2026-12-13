-- backend/scripts/dev-seed/dev_unseed.sql
-- Removes everything dev_seed.sql added (all rows tied to an @seed.bandhit.test email). Safe to run twice.
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE seed_vendor_ids ON COMMIT DROP AS SELECT id FROM vendors WHERE email LIKE '%@seed.bandhit.test';
DELETE FROM reviews   WHERE vendor_id IN (SELECT id FROM seed_vendor_ids);
DELETE FROM inquiries WHERE vendor_id IN (SELECT id FROM seed_vendor_ids);
-- the review and inquiry triggers rewrite the trust score rows, so delete them last
DELETE FROM vendor_trust_score WHERE vendor_id IN (SELECT id FROM seed_vendor_ids);
DELETE FROM vendors WHERE id IN (SELECT id FROM seed_vendor_ids);   -- also removes views and subscriptions
DELETE FROM users WHERE email LIKE '%@seed.bandhit.test';
DO $$
DECLARE m record; pass int;
BEGIN
  FOR pass IN 1..2 LOOP
    FOR m IN SELECT matviewname FROM pg_matviews WHERE schemaname = 'public' ORDER BY matviewname LOOP
      EXECUTE format('REFRESH MATERIALIZED VIEW public.%I', m.matviewname);
    END LOOP;
  END LOOP;
END $$;
SELECT (SELECT count(*) FROM users WHERE email LIKE '%@seed.bandhit.test') AS seed_users_left,
       (SELECT count(*) FROM vendors WHERE email LIKE '%@seed.bandhit.test') AS seed_vendors_left;
COMMIT;