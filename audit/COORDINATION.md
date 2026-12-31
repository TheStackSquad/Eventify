# audit/ COORDINATION.md

DECISIONS v1 (ORD agent + SUB/rig agent, applied by the owner)
- Manifests: audit/suites/<id>/suite.psd1 (Id, Title, Tags, Modes, Orchestrator, NeedsStub,
  NeedsTunnel, CheckPrefix, FixturePrefix, Requires, Order, Destructive). Direct launchers
  work until the manifest-scanning launch.ps1 lands (SUB agent, L1).
- Run lock: audit/results/.run.lock via core/lock.ps1 (Enter-RunLock/Exit-RunLock, try/finally).
- Findings: SUB/shared F1-F199 (SUB is at F96), ORD F200-F299, ANL F300-F399, AUTH F400-F499.
  Each suite has its own findings file; audit/FINDINGS.md holds the index.
- Migrations: append-only, claim a number here before use, renumber before merge if a
  lower number would land after a higher one. schema.sql is the pre-migration baseline and is
  never regenerated from a migrated DB. Rig runs migrate up on every -Up.
- Ownership: SUB = dispatcher HandlePaystackWebhook, handleSubscriptionWebhook, webhook inbox,
  subscription code. ORD = order webhook handler (own file), order service/repo/handler,
  serviceorder.IsRetryable, pricing, ticket utils. New files in frozen packages are allowed;
  edits to existing functions go by request; router.go/main.go get one-line
  // WIRING:<suite> additions only.
- Held payments: commit the review row and alert in the same transaction, answer 200, mark the
  inbox row processed with last_error "HELD:...". No new inbox status.
- Stub: additive only, new files, never touch /__reset. Webhook bodies come from real fixtures.
- Branches: desh/ord-*, desh/sub-*. The owner applies patches and merges.


## SUB/rig agent

### Status
- L1a: core/lock.ps1, core/suites.ps1, audit/suites/sub/suite.psd1, QueueAdminAlert (log-only).
- L1b: manifest-driven launcher (-List), run lock in the door, Doctor checks (suites, migration order vs origin/main,
  baseline snapshot, database version, lock), parametrised Write-Report, scoped SUB reset, rig compose
  (migrate service, stub command), -DbTimezone for rig mode.

### Claims
- Migrations 000010 to 000013 (confirmed free by ORD): 000010 order money columns to bigint (F218),
  000011 non-negative CHECKs on order tables (F211), 000012 exact-duplicate index and constraint cleanup (F212),
  000013 order_items event dates to timestamptz (F214). Authored by SUB/rig at ORD's request; Go changes stay with ORD.

### Decisions v2 (proposed)
1. -Reset: the door resets SUB's rows only when SUB is selected (webhook_inbox delete scoped to SUB's references);
   each suite resets itself through its own -Reset.
2. Evidence files are <id>-matrix-<ts>; SUB moves from subscription-matrix to sub-matrix.
3. The stub folder holds no *_test.go files (the compose runs `go run *.go`).
4. Manifest required keys: Id, Orchestrator, Modes, Order. Unknown keys are ignored.
5. The Doctor checks each suite's Requires against the migration files and the database version.
6. A suite's orchestrator receives only the options it declares as parameters.
7. schema.sql is rebuilt, never hand-edited: dump the migrated rig, walk a scratch copy down with the .down.sql files, dump that.
8. Proof of a baseline or a migration set: schema-fingerprint.ps1 on the live rig equals the fingerprint of a fresh volume plus migrate up.
9. Migrations use guards (IF EXISTS, type checks) so a second run cannot change data; migration 000004 predates this rule and is not idempotent.
10. Always `docker compose up -d`, never `start`: the backend depends on the one-shot migrate service.
11. Migration numbers are the next free number, claimed here. SUB's old reservation (000006-000009) is void.
12. QueueAdminAlert(ctx, exec, kind, reference, detail) is the shared alert call. Kinds: payment_held, webhook_orphan,
    webhook_failed, or a new lowercase_underscore kind. One email per kind and reference. Inside a transaction it uses
    a savepoint, so it can never abort the caller's transaction. ORD: call it from the held-payment path, in the same
    transaction as the review row.

### Claims
- 000015 (SUB): v_money_attention view (subscription needs_review, webhook_inbox orphan and failed).
  ORD adds its held-payment select later with CREATE OR REPLACE VIEW (same columns).
- 000014 (ORD): order status transition guard. ORD to confirm.
13. Fingerprints (schema-fingerprint.ps1) are compared strictly between databases built the same way (baseline plus
    migrate up). A database with a different history is compared with -Canonical, which normalises only the spelling of
    "= ANY (ARRAY[...])" CHECK constraints. The old rig and a rebuilt rig differ in exactly the two sp_valid_* constraints;
    constraint-behaviour.sql shows they accept and reject the same values.

    
### Requests to ORD
- Raise Requires in suite.psd1 as your migrations land (13 when 000013 merges).
- After 000010, update the ORD-S schema checks for bigint money columns.
- Use forward slashes in Orchestrator (backslashes are accepted but won't work off Windows).
- Raise Requires in suite.psd1 to 13 when this merges.
- Update ORD-S checks: bigint money, the six CHECK names, no duplicate pairs, timestamptz event dates.
- Go: money fields that scan into int32 must become int64; order_items dates now arrive as timestamptz.
- Send the legal order status transitions so a transition-guard trigger can follow as 000014.

### Done
- Migrations 000010 to 000013 authored (bigint money, order CHECKs, exact-duplicate cleanup, order_items dates). Down files included.
- audit/sql/precheck-m10-m13.sql, audit/runner/schema-fingerprint.ps1.
- Baseline rebuilt at m0 by walking the migrated rig down (schema.sql no longer contains migration objects).
- Migration 000014 claimed by ORD: orders status-transition guard (strict lifecycle). Late-payment
  fulfilment (expired/failed -> success) is NOT allowed yet; widened later once the policy is decided.
- ORD also claims 000016 (idempotency), 000017 (payment ledger), 000018 (reaper index).



### AUTH (SUB/rig agent)
- Claims: migration 000020 (unique index on lower(email), F416) and 000021 (login_attempts.last_attempt_at to timestamptz, F403). Findings F400-F421: audit/suites/auth/FINDINGS-AUTH.md.
- router.go: AUTH removes the rate_limiting block from GET /health (F413). No other shared file is edited.
- Reminder to ORD: golang-migrate never applies a number below the database version. If 000017 or 000018 merge after 000020/000021, renumber them above main's highest; the Doctor's "order vs main" check fails when this happens.

- AUTH claims migration 000022 (refresh_tokens.session_started_at and a trigger that copies it down the token chain, F406). The next free number is 000023.

- AUTH claims migration 000023 (refresh_tokens.parent_id ON DELETE SET NULL, F422). The next free number is 000024.

- AUTH claims migration 000024 (password reset: users.password_changed_at, hashed reset tokens, outbox scrub trigger; F407, F409, F410, F411, F421). The next free number is 000025. POST /auth/verify-reset-token replaces the GET route; router.go gets one WIRING line (DropAuthQuery).

- AUTH (PR #80): known error messages get a stable code from the ErrorCodes middleware. Every new literal error message in a handler needs a line in backend/pkg/middleware/error_code_table.go (cd backend; go test ./pkg/middleware -run TestEveryErrorMessageHasACode names the missing ones); a handler that sets its own code keeps it. The frontend wording is keyed by code: every new code also needs a line in frontend/src/utils/messages/catalogue.js (the frontend contract test names the missing ones). The pre-push gate now runs the auth, middleware and utils Go tests.

- AUTH: production (Railway) must set CLIENT_IP_HEADER=X-Real-IP, otherwise every visitor shares one rate-limit allowance (F426; AUTH-Q6 checks the configuration). The strict AuthLimiter now covers only sign-up, login, forgot-password, verify-reset-token and reset-password; /auth/refresh, /auth/me and /auth/logout use the generous PublicLimiter (F427; router.go carries one WIRING comment).

- AUTH: the suite starts its main backend with SKIP_LOCALHOST_RATE_LIMIT=true and clears CLIENT_IP_HEADER and RATE_LIMIT_EXEMPT_CIDRS itself (AUTH-Q0 checks it), so a run no longer depends on the shell. The report auth-matrix-20261212-075057 was recorded without that and is removed. If a script stops on a guard, send the output; do not edit the guard.

- AUTH: behind the site proxy (staging) the API needs CLIENT_IP_HEADER=X-Bandhit-Client-IP and PROXY_SHARED_SECRET (the same value in the frontend env); the proxy sends the visitor address in that header with X-Proxy-Secret, and the API believes it only with the secret (F432). CORS_ALLOWED_ORIGINS lists the browser origins that may call the API directly (comma separated). SKIP_LOCALHOST_RATE_LIMIT and RATE_LIMIT_EXEMPT_CIDRS in .env now work (F431). router.go: two WIRING lines.

- AUTH: every cookie the API sets (access, refresh, remember_me, CSRF, guest_id) is flagged by one CookieSettings (COOKIE_SECURE, COOKIE_SAMESITE, COOKIE_DOMAIN), and logout clears them with the same flags (F414, F433, F434). The values are read exactly: COOKIE_SAMESITE is strict, lax or none in lowercase, COOKIE_SECURE is the word true. Production must set COOKIE_SECURE=true: the server warns at startup when it runs in release mode without it. COOKIE_DOMAIN must be a bare domain such as .example.com.

- AUTH: the frontend has a same-origin proxy, /backend/* to API_ORIGIN (docs/ENVIRONMENTS.md): in staging set NEXT_PUBLIC_API_PROXY_PATH=/backend, API_ORIGIN and PROXY_SHARED_SECRET on Vercel, and CLIENT_IP_HEADER=X-Bandhit-Client-IP with the same PROXY_SHARED_SECRET on Railway. The proxy drops Origin and Referer and strips Domain from Set-Cookie. Server-side fetches do not use it yet (F435).

- SUB: migration 000025 is taken by the subscription work (plan length, payment kind and the free trial: new columns on subscriptions and subscription_payments, and the table subscription_trials). The next free number is 26. Subscription prices for 1, 6 and 12 months live only in backend/pkg/models/subscription_pricing.go; a client must read them from /api/v1/subscription/plans and never hold prices of its own.

- DOCKER: the root docker-compose.yml is now a throwaway local stack (Postgres 18, baseline plus migrations, Mailpit; see docs/ENVIRONMENTS.md); the stale dev and prod compose files, the Makefile, three old Docker docs, postgres/init.sql and the .bak and .dev Dockerfiles are gone, and the rig ports are bound to 127.0.0.1. Eventify_test was dropped and rebuilt on 25 December from the baseline plus migrations 1 to 26 (the empty lowercase eventify_test is gone). As of this commit the next free migration number is 27 (25 subscriptions, 26 events).
