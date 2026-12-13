-- backend/scripts/dev-seed/dev_seed.sql
--
-- DEV ONLY. Adds demo vendors, reviews, inquiries, profile views and subscriptions so the pages have
-- something to render. Every row is tied to an email ending in @seed.bandhit.test, and dev_unseed.sql
-- removes exactly those rows. Run it with:  psql "<dev database url>" -f dev_seed.sql
-- Seed vendor logins: seed.vendor.1@seed.bandhit.test ... seed.vendor.48@seed.bandhit.test, password Seed#Pass2026
\set ON_ERROR_STOP on
BEGIN;

DO $$
BEGIN
  IF inet_server_addr() IS NOT NULL
     AND NOT (inet_server_addr() <<= '127.0.0.0/8'::inet
           OR inet_server_addr() <<= '::1/128'::inet
           OR inet_server_addr() <<= '172.16.0.0/12'::inet) THEN
    RAISE EXCEPTION 'dev seed refuses to run: the database server address % is not local', inet_server_addr();
  END IF;
  IF EXISTS (SELECT 1 FROM users WHERE email LIKE '%@seed.bandhit.test') THEN
    RAISE EXCEPTION 'already seeded: run dev_unseed.sql first';
  END IF;
END $$;

SELECT setseed(0.42);

CREATE TEMP TABLE seed_pw ON COMMIT DROP AS SELECT '$2a$10$Uwg99/enWcovMm5275ArKecTSubLB9GdCGjpKUgnZBrintMh5hyE2'::text AS hash;

-- Categories: the ones your database already uses (so labels and filters match), or a default set.
CREATE TEMP TABLE seed_cats ON COMMIT DROP AS
WITH existing AS (
  SELECT DISTINCT category FROM vendors
  WHERE btrim(category) <> '' AND email NOT LIKE '%@seed.bandhit.test'
), chosen AS (
  SELECT category FROM existing
  UNION ALL
  SELECT d FROM unnest(ARRAY['Catering','DJ & Entertainment','Event Planning & Coordination','Photography & Videography','Decoration & Styling']) AS d
  WHERE (SELECT count(*) FROM existing) < 3
)
SELECT category, (row_number() OVER (ORDER BY category))::int - 1 AS k FROM chosen;

CREATE TEMP TABLE seed_v ON COMMIT DROP AS
SELECT b.*, (b.fname || ' ' || b.w2 || ' ' || b.w3) AS vname
FROM (
  SELECT i,
    gen_random_uuid() AS uid,
    gen_random_uuid() AS vid,
    (ARRAY['Ade','Tola','Kemi','Bisi','Emeka','Ngozi','Seyi','Funke','Chidi','Yemi','Zainab','Tunde'])[((i - 1) % 12) + 1] AS fname,
    (ARRAY['Adeyemi','Okafor','Bello','Nwosu','Balogun','Eze','Ogunleye','Mohammed','Obi','Adebayo','Lawal','Okonkwo'])[((i * 5) % 12) + 1] AS lname,
    (ARRAY['Royal','Elite','Signature','Prime'])[((i - 1) / 12) + 1] AS w2,
    (ARRAY['Studio','Collective','Services'])[(i % 3) + 1] AS w3,
    (SELECT category FROM seed_cats WHERE k = (i - 1) % (SELECT count(*) FROM seed_cats)) AS category,
    (ARRAY['Lagos','Lagos','Lagos','Lagos','Lagos','Rivers','Oyo','Edo','Enugu'])[((i * 4) % 9) + 1] AS state,
    (ARRAY['Ikeja','Lekki','Victoria Island','Surulere','Yaba','Port Harcourt','Ibadan','Benin City','Enugu'])[((i * 4) % 9) + 1] AS city,
    CASE WHEN i % 8 = 0 THEN 'featured'
         WHEN i % 5 = 0 THEN 'premium'
         WHEN i % 3 = 0 OR i % 4 = 0 THEN 'basic'
         ELSE 'free' END AS tier
  FROM generate_series(1, 48) AS i
) b;

CREATE TEMP TABLE seed_c ON COMMIT DROP AS
SELECT n, gen_random_uuid() AS uid,
  (ARRAY['Chioma','Ibrahim','Aisha','Femi','Uche','Halima','Segun','Amaka','Kunle','Blessing','Dayo','Ireti'])[((n - 1) % 12) + 1]
  || ' ' || (ARRAY['A.','B.','C.','D.','E.'])[((n - 1) % 5) + 1] AS cname
FROM generate_series(1, 60) AS n;

INSERT INTO users (id, name, email, password_hash)
SELECT uid, fname || ' ' || lname, 'seed.vendor.' || i || '@seed.bandhit.test', (SELECT hash FROM seed_pw) FROM seed_v;
INSERT INTO users (id, name, email, password_hash)
SELECT uid, cname, 'seed.customer.' || n || '@seed.bandhit.test', (SELECT hash FROM seed_pw) FROM seed_c;

INSERT INTO vendors (id, owner_id, name, category, image_url, status, is_identity_verified, is_business_registered,
                     state, city, phone_number, min_price, pvs_score, review_count, profile_completion, inquiry_count,
                     responded_count, created_at, first_name, last_name, description, email, cac_number,
                     is_business_verified, subscription_tier)
SELECT vid, uid, vname, category,
       '/seed/vendor-' || (((i - 1) % 12) + 1) || '.jpg',
       'active'::vendor_status,
       (i % 16 <> 7),
       (i % 3 <> 0),
       state, city,
       '+23480' || lpad((10000000 + i * 77123)::text, 8, '0'),
       CASE WHEN i % 7 = 0 THEN NULL ELSE (50 + (i * 13) % 450) * 1000 END,
       0, 0,
       (45 + (i * 7) % 56)::real,
       0, 0,
       now() - make_interval(days => 30 + (i * 9) % 330),
       fname, lname,
       format('%s offers dependable %s for weddings, birthdays and corporate events across %s. From the first call to the final applause, our team handles planning, setup and coordination so you can enjoy the day.', vname, lower(category), city),
       'seed.vendor.' || i || '@seed.bandhit.test',
       CASE WHEN i % 3 <> 0 THEN 'RC' || (1000000 + i * 137) ELSE '' END,
       ((i % 16 <> 7) AND (i % 3 <> 0) AND (i % 2 = 0 OR tier <> 'free')),
       tier
FROM seed_v;

CREATE TEMP TABLE seed_plan ON COMMIT DROP AS
SELECT i, vid, tier,
  CASE tier WHEN 'featured' THEN 25 + (i % 30) WHEN 'premium' THEN 12 + (i % 20) WHEN 'basic' THEN 4 + (i % 12) ELSE GREATEST(0, (i % 6) - 1) END AS n_reviews,
  (ARRAY[4.9, 4.6, 4.3, 4.0, 3.6, 3.2])[(i % 6) + 1] AS quality,
  CASE tier WHEN 'featured' THEN 20 + (i % 25) WHEN 'premium' THEN 10 + (i % 15) WHEN 'basic' THEN 4 + (i % 8) ELSE i % 5 END AS n_inq,
  CASE tier WHEN 'featured' THEN 400 + (i * 37) % 500 WHEN 'premium' THEN 200 + (i * 29) % 300 WHEN 'basic' THEN 60 + (i * 17) % 140 ELSE 12 + (i * 11) % 50 END AS n_views
FROM seed_v;

INSERT INTO reviews (vendor_id, user_id, rating, comment, ip_address, created_at, user_name, email, is_verified)
SELECT p.vid,
       CASE WHEN r % 4 = 0 THEN NULL ELSE c.uid END,
       rt.rating,
       CASE WHEN rt.rating >= 4 THEN (ARRAY['Professional from start to finish. Our guests are still talking about it.','Arrived early, set up beautifully and handled everything calmly.','Great communication and worth every naira. We will book again.','Exactly what we asked for, delivered on time.','Warm, reliable and very easy to work with.','Our event ran smoothly because of this team.'])[1 + (r + p.i) % 6]
            WHEN rt.rating = 3 THEN (ARRAY['Good overall, though they started a little late.','Nice work, but communication could be quicker.'])[1 + (r + p.i) % 2]
            ELSE (ARRAY['Did not match what was agreed, and replies were slow.','Disappointing on the day. I expected better.'])[1 + (r + p.i) % 2] END,
       CASE WHEN r % 4 = 0 THEN '198.51.100.' || r ELSE NULL END,
       now() - make_interval(days => (r * 11 + p.i * 3) % 200, hours => (r * 7) % 24),
       CASE WHEN r % 4 = 0 THEN 'Guest reviewer ' || r ELSE c.cname END,
       CASE WHEN r % 4 = 0 THEN 'seed.guest.' || p.i || '.' || r || '@seed.bandhit.test' ELSE 'seed.customer.' || c.n || '@seed.bandhit.test' END,
       (r % 5 <> 0)
FROM seed_plan p
CROSS JOIN LATERAL generate_series(1, p.n_reviews) AS r
JOIN seed_c c ON c.n = ((p.i * 7 + r) % 60) + 1
CROSS JOIN LATERAL (SELECT GREATEST(1, LEAST(5, round(p.quality + (random() - 0.5) * 3.0)))::smallint AS rating) rt;

INSERT INTO inquiries (vendor_id, name, email, message, ip_address, created_at, guest_id)
SELECT p.vid,
       (ARRAY['Chioma O.','Ibrahim S.','Aisha B.','Femi A.','Uche N.','Halima Y.'])[(q % 6) + 1],
       'seed.inquiry.' || p.i || '.' || q || '@seed.bandhit.test',
       (ARRAY['Hello, are you free on the last Saturday of next month? About 150 guests.','Please send your packages and prices for a wedding in January.','Do you cover events outside the city? We are planning a 40th birthday.','We need a quote for a corporate end-of-year party, roughly 80 people.'])[(q % 4) + 1],
       '198.51.100.' || ((q % 250) + 1),
       now() - make_interval(days => (q * 5 + p.i) % 60, hours => (q * 3) % 24),
       'seed-guest-' || p.i || '-' || q
FROM seed_plan p CROSS JOIN LATERAL generate_series(1, p.n_inq) AS q;

INSERT INTO profile_views (vendor_id, viewer_ip, user_agent, session_id, viewed_at)
SELECT p.vid,
       '203.0.113.' || (1 + (g * 7) % 254),
       'seed-data',
       'seed-' || p.i || '-' || g,
       (now() - make_interval(secs => power(random(), 1.7) * 40 * 86400))::timestamp
FROM seed_plan p CROSS JOIN LATERAL generate_series(1, p.n_views) AS g;

-- Subscriptions for paying tiers. Prices are assumed to be stored in kobo; change if yours are in naira.
DO $$
BEGIN
  INSERT INTO subscriptions (vendor_id, tier, status, starts_at, expires_at, auto_renew, price, currency,
                             payment_reference, payment_method, last_payment_date, next_payment_date)
  SELECT vid, tier, 'active', now() - interval '10 days', now() + interval '20 days', true,
         CASE tier WHEN 'basic' THEN 350000 WHEN 'premium' THEN 1000000 ELSE 2500000 END,
         'NGN', 'SEED-' || i, 'card', now() - interval '10 days', now() + interval '20 days'
  FROM seed_v WHERE tier <> 'free';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'subscription rows not seeded (%): vendors.subscription_tier is still set, but analytics reads the subscriptions table', SQLERRM;
END $$;

UPDATE vendors v SET review_count = r.c
FROM (SELECT vendor_id, count(*)::int AS c FROM reviews GROUP BY vendor_id) r
WHERE v.id = r.vendor_id AND v.email LIKE '%@seed.bandhit.test';

UPDATE vendors v SET inquiry_count = p.n_inq,
                     responded_count = floor(p.n_inq * (0.55 + (p.i % 5) * 0.1))::int
FROM seed_plan p WHERE v.id = p.vid;

-- Same formula as CalculatePVS in the Go code.
UPDATE vendors SET pvs_score = LEAST(100,
    (CASE WHEN is_identity_verified THEN 30 + (CASE WHEN COALESCE(is_business_verified, false) THEN 40 ELSE 0 END) ELSE 0 END)
  + floor(15.0 * profile_completion / 100.0)::int
  + (CASE WHEN review_count >= 20 THEN 10 WHEN review_count >= 10 THEN 7 WHEN review_count >= 1 THEN 3 ELSE 0 END)
  + (CASE WHEN inquiry_count > 0 THEN floor(5.0 * responded_count::float / inquiry_count)::int ELSE 0 END))
WHERE email LIKE '%@seed.bandhit.test';

-- Refresh every materialized view, twice, so views that depend on other views are current.
DO $$
DECLARE m record; pass int;
BEGIN
  FOR pass IN 1..2 LOOP
    FOR m IN SELECT matviewname FROM pg_matviews WHERE schemaname = 'public' ORDER BY matviewname LOOP
      EXECUTE format('REFRESH MATERIALIZED VIEW public.%I', m.matviewname);
    END LOOP;
  END LOOP;
END $$;

SELECT subscription_tier AS tier, count(*) AS vendors, round(avg(pvs_score)) AS avg_pvs, sum(review_count) AS reviews,
       sum(inquiry_count) AS inquiries
FROM vendors WHERE email LIKE '%@seed.bandhit.test' GROUP BY 1 ORDER BY 1;

COMMIT;
