# audit/suites/auth/hints-auth.ps1 : where to look for a failed check, the claims a pass supports, and the limits.

$AuthHints = @{
    'AUTH-X'  = 'A check group crashed. Read the message under it: usually the backend or the database stopped answering.'
    'AUTH-S1' = 'A column the auth code reads is missing. The rig database must be built from the baseline plus all migrations.'
    'AUTH-S2' = 'token_blacklist.token_hash must be char(64), or logout cannot store the SHA-256 hash.'
    'AUTH-S3' = 'F403: login_attempts.last_attempt_at has no time zone. Migrate the column to timestamptz and write UTC.'
    'AUTH-A2' = 'The role must be forced to customer in Signup (it is today). If this fails, a sign-up can pick its role.'
    'AUTH-A3' = 'F417: the sign-up body binds straight into models.User, so id (and other fields) can be set by the caller. Bind into a request struct with only name, email and password.'
    'AUTH-A4' = 'F412: CreateUser turns every database error into "already exists" and the handler answers 500. Detect the unique violation (SQLSTATE 23505) and answer 409; report real errors as 500.'
    'AUTH-A5' = 'F416: emails are not normalised. Trim and lower-case them on sign-up, login and reset, and add a unique index on lower(email).'
    'AUTH-A6' = 'The binding rules (required, email, min=6) should give 400 for each of these.'
    'AUTH-A7' = 'F418: bcrypt uses at most 72 bytes. Refuse longer passwords with 400; a 500 or a silently truncated password are both wrong.'
    'AUTH-L1' = 'The login answer must never contain a password, hash or reset token.'
    'AUTH-L2' = 'A wrong password and an unknown email must look the same. Compare status and body.'
    'AUTH-L3' = 'F419: Login records a failed attempt even when the email does not exist, so anyone can fill login_attempts. Record attempts only for existing accounts, or throttle by IP.'
    'AUTH-L4' = 'F401: an unknown email is refused without hashing a password, so it answers faster than a known email and reveals which emails exist. Compare the password with a dummy hash for unknown emails.'
    'AUTH-L5' = 'F416: login looks the email up with exact letter case. Normalise emails (trim, lower-case) on sign-up and login, and look them up with lower(email).'
    'AUTH-K1' = 'Five wrong passwords must lock the account for 10 minutes, even for the right password.'
    'AUTH-K2' = 'F403: the time is written as the server local time into a column without a time zone, then read back as UTC. Write UTC and use timestamptz.'
    'AUTH-K3' = 'F403: with the time stored wrongly, the lock lasts longer than 10 minutes on a server that does not run in UTC.'
    'AUTH-T8' = 'F404: RefreshToken reads whether the token was consumed and then consumes it in a separate step, so simultaneous refreshes each mint a new token pair and the session splits into several valid children. Make the consume step atomic (UPDATE ... WHERE consumed_at IS NULL RETURNING) and let the loser take the grace-window path. A pass here means no split was seen in 3 rounds.'
    'AUTH-T9' = 'F405: RefreshToken never reads refresh_tokens.expires_at, so the 24-hour life stored for a session login is ignored and only the 30-day JWT expiry applies. Refuse a token whose stored expiry has passed.'
    'AUTH-T10' = 'F406: the 30-day absolute limit is measured from the created_at of the current token, which restarts at every refresh, so a session never ends. Measure from the first login of the chain.'
    'AUTH-T11' = 'Reusing a refresh token after its grace window must revoke the whole chain and answer 403 SECURITY_VIOLATION.'
    'AUTH-T12' = 'A repeat refresh with the same old token inside the grace window must return the same new tokens, so no second session appears.'
    'AUTH-T13' = 'F405: every refresh gives the new token 30 days, so a browser session stored with a 24-hour life silently becomes a 30-day session. A rotated token must live as long as the one it replaces.'
    'AUTH-T14' = 'A "remember me" session must keep its 30-day life across a refresh (a guard against making the T13 fix too strict).'
    'AUTH-P1' = 'Admin routes must answer 401 without a session.'
    'AUTH-P2' = 'AdminMiddleware must refuse a customer with 403.'
    'AUTH-P3' = 'An admin action must be refused for a customer before it runs.'
    'AUTH-P4' = 'An admin must reach the admin routes.'
    'AUTH-P5' = 'F420: AdminMiddleware compares the lookup error with errors.Is on a fresh errors.New, which never matches, so a user deleted after login gets a 500. The repository must return a shared ErrUserNotFound and the middleware must compare with it.'
    'AUTH-T15' = 'F422: refresh_tokens.parent_id is ON DELETE CASCADE and the clean-up job in main.go deletes expired tokens. A rotated token always expires after its parent, so removing an expired parent deleted the live token below it and ended the session early. The foreign key must be ON DELETE SET NULL.'
    'AUTH-P6' = 'F423: ExtractVendorID (middleware/context_helpers.go) dereferences a vendor id that is nil for a user without a vendor profile, so the request panics and gin answers 500. Vendor-only routes must answer 403 for such a user: return an error from ExtractVendorID and let the handlers (or a middleware) turn it into 403.'
    'AUTH-P7' = 'F423: /subscription/me for a customer with no vendor profile reached the same nil dereference and answered 500. It must answer 403 VENDOR_PROFILE_REQUIRED, like the other vendor-only subscription routes. If the frontend needs a softer answer (200 with the free tier), change the handler and this check together.'
    'AUTH-R1' = 'F411: ForgotPassword creates a token and throws it away, so nothing emails it and nobody can reset a password. It must queue one PASSWORD_RESET email in the outbox, in the same transaction as the hashed token.'
    'AUTH-R2' = 'A request for an unknown email must look identical to one for a known email and send nothing, so the form cannot be used to find out which emails have accounts.'
    'AUTH-R3' = 'F409: users.reset_token holds the token itself, so anyone who can read that column can take over the account. Store only a SHA-256 hash of the token and hash the presented token before comparing.'
    'AUTH-R4' = 'The reset flow: POST /auth/verify-reset-token with the token in the body, then POST /auth/reset-password; afterwards the new password logs in and the old one does not.'
    'AUTH-R5' = 'A reset token must work once.'
    'AUTH-R6' = 'F421: two simultaneous resets with one token can both succeed, because the token is read first and cleared after the password update. Consume the token and change the password in one UPDATE ... WHERE reset_token = hash AND reset_token_expiry > now() RETURNING. A pass here means no double success was seen in 3 rounds.'
    'AUTH-R7' = 'F407: after a reset, access tokens issued before it keep working for up to 24 hours. Record users.password_changed_at and refuse access tokens issued before it; refresh tokens are already revoked.'
    'AUTH-R8' = 'F410: the request logger writes the full query string, so a token in a URL lands in the log. Reset tokens travel only in request bodies, and the query string of the reset routes is dropped before the loggers run.'
    'AUTH-R9' = 'An expired token (users.reset_token_expiry in the past) must be refused.'
    'AUTH-R10' = 'A new reset request replaces the previous token: only the latest one works.'
    'AUTH-R11' = 'At most 3 reset emails per address per hour, so the form cannot be used to flood a mailbox.'
    'AUTH-R12' = 'A password over 72 bytes must be refused with 400 before the token is used, and a refused request must not use up the token.'
    'AUTH-R13' = 'A successful reset queues a PASSWORD_CHANGED email so the owner notices a takeover.'
    'AUTH-R14' = 'The raw token must not stay in the outbox after the email is sent: a database trigger removes it when sent_at is set.'
    'AUTH-R15' = 'The token must not travel in a URL: GET /auth/verify-reset-token is removed, the verify route takes a POST body.'
    'AUTH-A8' = 'F424: sign-up accepts passwords of 6 and 7 characters (binding min=6). The rule is at least 8 characters, checked with the shared password policy; answer 400 with code PASSWORD_TOO_SHORT.'
    'AUTH-A9' = 'F424: very common passwords (the policy blocklist, matched whole and case-insensitively) must be refused with 400 PASSWORD_TOO_COMMON.'
    'AUTH-A10' = 'A guard: a good password with symbols (including . and $) must still be accepted, so the policy is not too strict. There is no composition rule.'
    'AUTH-A11' = 'A guard: exactly 72 bytes is the most bcrypt can use and must still be accepted.'
    'AUTH-R16' = 'F424: the reset route needs the same password policy as sign-up, checked BEFORE the token is used, so a refused password does not use up the token.'
    'AUTH-R17' = 'F425: login_attempts rows survive a password reset, so a locked account stays locked after a successful reset. Delete the account login_attempts rows in the same statement that consumes the token.'
    'AUTH-M1' = 'Known error messages get a stable code from the ErrorCodes middleware (backend/pkg/middleware/error_codes.go); the frontend words its messages by code. A wrong password must answer INVALID_CREDENTIALS.'
    'AUTH-M2' = 'A locked account must answer ACCOUNT_LOCKED (message: Account temporarily locked.).'
    'AUTH-M3' = 'A duplicate sign-up must answer EMAIL_TAKEN.'
    'AUTH-M4' = 'A request without a session must answer AUTH_REQUIRED.'
    'AUTH-M5' = 'An invalid, expired or used reset token must answer RESET_LINK_INVALID.'
    'AUTH-M6' = 'A customer on an admin route must answer ADMIN_ONLY.'
    'AUTH-M7' = 'A guard: success responses must never gain a code.'
    'AUTH-M8' = 'A guard: a code that a handler sets itself must be kept (VENDOR_PROFILE_REQUIRED).'
    'AUTH-Q0' = 'The AUTH suite starts its main backend with SKIP_LOCALHOST_RATE_LIMIT=true so the limiter does not throttle the suite itself (the orchestrator sets it before Start-Backend). If many checks answer 429 and sessions have no cookies, the main backend was started without that variable.'
    'AUTH-Q1' = 'The credential routes sit behind AuthLimiter: a burst of 10, then one request per 10 seconds per client address. A run of wrong passwords from one address must be answered with 429 after about 10 attempts. If it is never refused, localhost is exempt in this copy: check GIN_MODE and SKIP_LOCALHOST_RATE_LIMIT.'
    'AUTH-Q2' = 'The 429 must carry the code RATE_LIMITED. Its message, "Rate limit exceeded. Please try again later.", is listed in backend/pkg/middleware/error_code_table.go.'
    'AUTH-Q3' = 'F400: without CLIENT_IP_HEADER no address header is believed. X-Forwarded-For and X-Real-IP must not give a fresh allowance.'
    'AUTH-Q4' = 'F400: a request must never switch the limiter off by claiming to be localhost. The exemption looks at the TCP peer address only.'
    'AUTH-Q5' = 'F427: AuthLimiter covers the whole /auth group, including /auth/me, /auth/refresh and /auth/logout, which the app calls all the time, so a normal session gets refused after about 10 calls. Keep the strict limiter on the credential routes (sign-up, login, forgot-password, verify-reset-token, reset-password) and give the session routes the generous PublicLimiter.'
    'AUTH-Q7' = 'F432: behind the site proxy the API sees only the proxy address, so the visitor address travels in the header named by CLIENT_IP_HEADER, guarded by PROXY_SHARED_SECRET (GuardClientIPHeader in client_ip_guard.go). A request without the secret must not be able to claim an address: the header is dropped and the real peer address is used.'
    'AUTH-Q8' = 'A guard: with the right secret the forwarded address must be believed, so each visitor has an allowance of their own and one busy visitor does not throttle the rest.'
    'AUTH-Q6' = 'F426: in production the client address comes from CLIENT_IP_HEADER (X-Real-IP behind Railway). With it set, each client has its own allowance. Without it every visitor shares one allowance, so production must set it.'
    'AUTH-C1' = 'Session cookies must be HttpOnly with SameSite; the CSRF cookie must stay readable by the page.'
    'AUTH-C2' = 'F414: Secure depends on COOKIE_SECURE (default off). Production must set it, and logout must clear cookies with the same flags.'
    'AUTH-C3' = 'Authenticated state-changing routes must demand the X-CSRF-Token header.'
    'AUTH-C4' = 'The CSRF header must equal the cookie.'
    'AUTH-T1' = 'Protected routes must answer 401 without a token.'
    'AUTH-T2' = 'GetCurrentUser must return the profile only.'
    'AUTH-T3' = 'Tokens must be verified with RS256 only: no alg none, no tampered signature, no swapped payload.'
    'AUTH-T4' = 'Logout must blacklist the access token and revoke the refresh token.'
    'AUTH-T5' = 'F408: Logout reads the tokens from cookies only. A client that authenticates with a Bearer header is never revoked. Read the Authorization header as well.'
    'AUTH-T6' = 'Refresh must rotate both tokens.'
    'AUTH-T7' = 'Refresh without a cookie must be 401.'
    'AUTH-E1' = 'F413: /health tells anyone whether localhost is exempt from rate limits. Return status only.'
    'AUTH-E2' = 'CORS must name its origins. An unknown origin must get no Access-Control-Allow-Origin.'
    'AUTH-E3' = 'The site origin must get Access-Control-Allow-Origin and Allow-Credentials: true.'
}

function Get-AuthClaims {
    @(
        @{ Text = 'A sign-up cannot choose its own role, and invalid sign-ups are rejected.'; Needs = @('AUTH-A2', 'AUTH-A6') }
        @{ Text = 'A sign-up cannot choose its own user id.'; Needs = @('AUTH-A3') }
        @{ Text = 'A duplicate email is refused cleanly, in any letter case, and login works in any letter case.'; Needs = @('AUTH-A4', 'AUTH-A5', 'AUTH-L5') }
        @{ Text = 'Login answers never expose secrets, and a wrong password and an unknown email look the same, in answer and in time.'; Needs = @('AUTH-L1', 'AUTH-L2', 'AUTH-L4') }
        @{ Text = 'Accounts lock after five wrong passwords and unlock after ten minutes, whatever the time zone of the server.'; Needs = @('AUTH-K1', 'AUTH-K2', 'AUTH-K3') }
        @{ Text = 'Session cookies are HttpOnly with SameSite, and state-changing requests need a matching CSRF token.'; Needs = @('AUTH-C1', 'AUTH-C3', 'AUTH-C4') }
        @{ Text = 'Forged, unsigned and re-signed tokens are refused.'; Needs = @('AUTH-T3') }
        @{ Text = 'Logout kills the access and the refresh token, whichever way the client authenticated.'; Needs = @('AUTH-T4', 'AUTH-T5') }
        @{ Text = 'Refresh rotates both tokens and needs a session.'; Needs = @('AUTH-T6', 'AUTH-T7') }
        @{ Text = 'A refresh token cannot be used past its expiry, and a session ends at its absolute limit.'; Needs = @('AUTH-T9', 'AUTH-T10') }
        @{ Text = 'Reusing an old refresh token ends the whole session, and simultaneous refreshes never split a session.'; Needs = @('AUTH-T8', 'AUTH-T11', 'AUTH-T12') }
        @{ Text = 'A refreshed session keeps the life it was given at login: 24 hours for a browser session, 30 days for "remember me".'; Needs = @('AUTH-T13', 'AUTH-T14') }
        @{ Text = 'Admin routes need a session and the admin role, and a deleted account is refused cleanly.'; Needs = @('AUTH-P1', 'AUTH-P2', 'AUTH-P3', 'AUTH-P4', 'AUTH-P5') }
        @{ Text = 'The clean-up of old refresh tokens never ends a session that is still live.'; Needs = @('AUTH-T15') }
        @{ Text = 'A signed-in user without a vendor profile is refused vendor-only actions with 403, not a server error.'; Needs = @('AUTH-P6', 'AUTH-P7') }
        @{ Text = 'A password is reset by an emailed link: one email, a token stored only as a hash, valid once and for a short time, never in a log or a URL.'; Needs = @('AUTH-R1', 'AUTH-R3', 'AUTH-R4', 'AUTH-R5', 'AUTH-R8', 'AUTH-R9', 'AUTH-R10', 'AUTH-R14', 'AUTH-R15') }
        @{ Text = 'Resetting a password ends every old session, cannot be raced, and tells the owner by email.'; Needs = @('AUTH-R6', 'AUTH-R7', 'AUTH-R13') }
        @{ Text = 'The reset form cannot be used to find out which emails have accounts or to flood a mailbox.'; Needs = @('AUTH-R2', 'AUTH-R11') }
        @{ Text = 'An over-long password is refused cleanly before a reset token is used.'; Needs = @('AUTH-R12') }
        @{ Text = 'Passwords need 8 characters to 72 bytes and may not be a very common one, at sign-up and at reset, and a refused password never uses up a reset token.'; Needs = @('AUTH-A8', 'AUTH-A9', 'AUTH-A10', 'AUTH-A11', 'AUTH-R16') }
        @{ Text = 'A successful password reset lifts the account lock.'; Needs = @('AUTH-R17') }
        @{ Text = 'Known error messages carry a stable code that the frontend turns into wording; codes set by a handler are kept and success responses are untouched.'; Needs = @('AUTH-M1', 'AUTH-M2', 'AUTH-M3', 'AUTH-M4', 'AUTH-M5', 'AUTH-M6', 'AUTH-M7', 'AUTH-M8') }
        @{ Text = 'Password attempts are throttled per client address, a made-up address header or a claim to be localhost does not help, and the limiter does not get in the way of the calls the app makes all the time.'; Needs = @('AUTH-Q0', 'AUTH-Q1', 'AUTH-Q2', 'AUTH-Q3', 'AUTH-Q4', 'AUTH-Q5', 'AUTH-Q6', 'AUTH-Q7', 'AUTH-Q8') }
        @{ Text = 'Only the named website origin receives CORS permission.'; Needs = @('AUTH-E2', 'AUTH-E3') }
    )
}

function Get-AuthLimits {
    @(
        '- This run uses a local backend and the rig database; no tunnel is used.',
        '- Rate limiting is not exercised: the limiter skips localhost, so those checks need rig mode (a later piece).',
        '- Expiry and session-lifetime checks move rows back in time in the database, because waiting 30 days is not possible.',
        '- The password-reset flow and the rate limits (rig mode) are covered by later pieces.'
    )
}
