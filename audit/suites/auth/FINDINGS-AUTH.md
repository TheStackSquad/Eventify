# AUTH findings register (F400-F499)

Status "Confirmed" means a check in this suite failed against the code on 2026-11-21. "Suspected" comes from reading the code; a check will confirm or clear it. Severities are provisional.

| ID | Sev | Status | Finding | Check |
|---|---|---|---|---|
| F400 | High | Fixed (client address and limiter hardening by another pull request; checked from outside by AUTH-Q1 to Q4 and Q6) | Rate limits on sign-up and login can be bypassed: the limiter key includes the source port, and a client-set header skips it for "localhost" | rig mode |
| F401 | Med | Fixed | An unknown email gets its answer faster than a known one (no password hashing happens) | AUTH-L4 |
| F402 | Med | Suspected | Anyone can lock a victim's account for 10 minutes with 5 wrong passwords | AUTH-K |
| F403 | Med | Fixed | login_attempts.last_attempt_at has no time zone; behaviour under a Lagos-time server to be tested | AUTH-S3, AUTH-K |
| F404 | Med | Mitigated (single-instance lock; race never reproduced, T8 guards it) | Two refreshes at once with one token both succeed and mint different tokens | AUTH-T8 |
| F405 | Med | Fixed | Refresh ignores the stored expiry of the token | AUTH-T9 |
| F406 | Med | Fixed | A session never reaches an absolute end: every refresh restarts the 30-day life | AUTH-T10 |
| F407 | Med | Fixed | Old access tokens keep working for up to 24 hours after a password reset | AUTH-R |
| F408 | Med | Fixed | Logging out with a Bearer token does not revoke it | AUTH-T5 |
| F409 | Med | Fixed | Reset tokens are stored in plain text | AUTH-R |
| F410 | High | Fixed | Reset tokens are written to the request log (query string) | AUTH-R |
| F411 | High | Fixed | Forgot-password sends no email, so the reset flow cannot work | AUTH-R |
| F412 | Low | Fixed | Signing up twice with one email returns 500 | AUTH-A4 |
| F413 | Low | Fixed | /health discloses the rate-limit configuration | AUTH-E1 |
| F414 | Med | Fixed in code (production must set COOKIE_SECURE=true; a startup warning says so) | Cookie Secure defaults to off; logout clears cookies with Secure off | AUTH-C2 |
| F415 | Low | Suspected | An IP or browser change on refresh is only logged; /auth/refresh skips CSRF | AUTH-T |
| F416 | Med | Fixed | Emails are not normalised: the same address in another letter case is a second account | AUTH-A5 |
| F417 | Med | Fixed | A sign-up can choose its own user id | AUTH-A3 |
| F418 | Low | Fixed | A password longer than 72 bytes gives a 500 | AUTH-A7 |
| F419 | Med | Fixed | Failed logins for emails that do not exist write rows to login_attempts | AUTH-L3 |
| F420 | Low | Fixed | AdminMiddleware compares errors with errors.Is on a fresh error, so a deleted admin gets 500 instead of 403 | AUTH-P |
| F421 | Med | Fixed | Two simultaneous resets with one token can both succeed | AUTH-R |
| F422 | Med | Fixed | refresh_tokens.parent_id is ON DELETE CASCADE: deleting an expired root token deletes its live descendants and logs the user out | AUTH-T15 |
| F423 | Med | Fixed | A signed-in customer without a vendor profile that calls a vendor-only route (subscription initiate) triggers a nil-pointer panic in ExtractVendorID (middleware/context_helpers.go) and gets a 500 instead of 403 | AUTH-P6 |
| F424 | Low | Fixed (decided 2026-12-06: at least 8 characters, at most 72 bytes, common-password blocklist) | Passwords need only 6 characters at sign-up and reset and are not checked against lists of common passwords | AUTH-A |
| F425 | Low | Fixed (decided 2026-12-06: a successful reset clears the lock) | A locked account stays locked for its 10 minutes even after a successful password reset, so a user who forgot the password and failed a few times cannot log in with the new one right away | AUTH-R |
| F426 | Med | Open (deployment) | In production the client address is trusted only from the header named in CLIENT_IP_HEADER (X-Real-IP behind Railway); when it is not set, every visitor shares one rate-limit allowance and a few requests lock the whole site. AUTH-Q6 shows the configuration works; production must set it | AUTH-Q6 |
| F427 | Med | Fixed | The strict AuthLimiter (burst 10, then one request per 10 seconds per address) covers the whole /auth group, including /auth/me, /auth/refresh and /auth/logout, which the app calls all the time; on a shared carrier address people would see errors or be logged out, and localhost is exempt so nobody notices in development | AUTH-Q5 |
| F428 | Low | Fixed | The server starts in release mode without CLIENT_IP_HEADER and says nothing | AUTH-Q6 |
| F429 | Med | Fixed | The axios interceptor treated a 401 from the reset-link and forgot-password calls as an expired session, so an expired or used link showed the wrong screen. Fixed in pull request 85 | AUTH-FE |
| F430 | Low | Fixed | The AUTH suite relied on the shell having SKIP_LOCALHOST_RATE_LIMIT set, so in a fresh shell the main test backend throttled the suite own calls: logins answered 429, sessions had no cookies, AUTH-K2 read 99999 and a group crashed (the report of 12 December 07:50). The orchestrator now sets it itself | AUTH-Q0 |
| F431 | Low | Fixed | SKIP_LOCALHOST_RATE_LIMIT and RATE_LIMIT_EXEMPT_CIDRS were read in init(), before main() loads the .env file, so lines in .env were ignored and only real process variables worked; ConfigureProxyAndLimits now re-reads them at startup | AUTH-Q |
| F432 | Med | Fixed | Behind the site proxy the API sees only the proxy address, so the visitor address must travel in a header; believing it without a secret would let any caller claim another visitor allowance. GuardClientIPHeader believes it only with PROXY_SHARED_SECRET | AUTH-Q7 |
| F433 | Med | Fixed | Logout cleared the session cookies with Secure=false, which a browser ignores for a SameSite=None cookie, and the remember_me cookie took Secure from a forwarded-protocol header instead of COOKIE_SECURE; login, logout, the CSRF cookie and remember_me now read one CookieSettings | cookie_flags_test.go |
| F434 | Low | Fixed | The guest_id cookie ignored the COOKIE_* settings: its Secure flag came from NODE_ENV, which the Go server never sets, so it was never Secure in production, and it had no SameSite or Domain; it now follows CookieSettings | guest_cookie_test.go |
| F435 | Low | Suspected | Server-side fetches (the events, leaderboard and for-you pages, requireUser) go from the site host straight to the API, so on Vercel they all arrive from the same few addresses and share one rate-limit allowance; they should send the proxy secret and the visitor address as the /backend proxy does | AUTH-Q7 |
