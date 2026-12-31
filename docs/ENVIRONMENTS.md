# Environments and settings

How Bandhit runs in each place and which setting does what. This file lists setting names only: values never go in the repo, in chat or in email. If a secret is ever exposed, rotate it first and tell the team second.

## The three setups

| | Local | Staging (no domain yet) | Production (with a domain) |
|---|---|---|---|
| The browser talks to | localhost:3000; the API on :8081 (same site) | the Vercel address only; /backend/* is forwarded to Railway | app.DOMAIN; the API on api.DOMAIN (same site) |
| Frontend API setting | NEXT_PUBLIC_API_URL | NEXT_PUBLIC_API_PROXY_PATH=/backend, API_ORIGIN, PROXY_SHARED_SECRET (NEXT_PUBLIC_API_URL stays for server-side fetches) | NEXT_PUBLIC_API_URL=https://api.DOMAIN |
| Cookies | Lax, not Secure | Lax, Secure, no COOKIE_DOMAIN (the proxy makes them first-party) | Lax, Secure, COOKIE_DOMAIN=.DOMAIN |
| Visitor address (rate limits) | the connection itself | CLIENT_IP_HEADER=X-Bandhit-Client-IP and PROXY_SHARED_SECRET on the API | CLIENT_IP_HEADER=X-Real-IP (Railway sets it) |
| CORS | the default list | not needed (same origin) | CORS_ALLOWED_ORIGINS=https://app.DOMAIN |
| Email | SMTP to Mailpit | provider test senders | Resend (auth., billing.) and Brevo (tickets.) |
| Paystack | test keys | test keys | live keys, later |
| GIN_MODE | debug | release | release |

## Backend (the Go API)

- GIN_MODE: debug locally; release in staging and production.
- COOKIE_SECURE: true wherever the site is served over HTTPS. In release mode the server warns at startup without it.
- COOKIE_SAMESITE: strict, lax or none, in lowercase. Anything else means lax. none forces Secure.
- COOKIE_DOMAIN: empty (host-only) everywhere except production with an api. subdomain, where it is a bare domain such as .DOMAIN: no scheme, port or path.
- CLIENT_IP_HEADER: the header that carries the visitor address. Without it, behind a proxy or an edge, every visitor shares one rate-limit allowance; release mode warns at startup.
- PROXY_SHARED_SECRET: a long random value, the same on the API and on the frontend host. With it set, the visitor address is believed only when the request also carries the secret in X-Proxy-Secret.
- CORS_ALLOWED_ORIGINS: comma-separated origins (scheme and host, no path, no wildcard) that may call the API directly from a browser.
- SKIP_LOCALHOST_RATE_LIMIT, RATE_LIMIT_EXEMPT_CIDRS: for local and test runs only. Never set them in production.
- FRONTEND_URL: where the site lives; used for links in emails.
- FRONTEND_BASE_URL: read by the password-reset email builder. Today it exists only in audit/docker/.env, so reset emails fail outside the audit rig until the email branch makes it fall back to FRONTEND_URL.

## Frontend (Next.js on Vercel)

- NEXT_PUBLIC_API_URL: the API's own address, used by server-side code and whenever no proxy path is set.
- NEXT_PUBLIC_API_PROXY_PATH: /backend turns the proxy on for the browser.
- API_ORIGIN: the API's origin (scheme and host only) that the proxy forwards to. Server-only.
- PROXY_SHARED_SECRET: server-only. Never make it a NEXT_PUBLIC variable.
- COOKIE_DOMAIN: used only by the middleware, so that clearing an expired session cookie names the same domain it was set with.

## The proxy (frontend/src/app/backend/[...path]/route.js)

- Only /auth/*, /api/* and /health go through. Dot segments, encoded slashes and double slashes are refused.
- Only a short list of request headers goes upstream. Origin and Referer are dropped, so the API sees a plain server-to-server call and CORS plays no part.
- The visitor address comes from Vercel's own forwarded-address headers, which, as far as we know, Vercel overwrites at its edge so a visitor cannot fake them. It goes to the API in X-Bandhit-Client-IP together with the secret.
- Set-Cookie is passed through with its Domain removed, so cookies belong to the site host. Answers are never cached.
- Limits: 1 MB request body, 28 second timeout.
- Known limitation (F435): server-side fetches (the events, leaderboard and for-you pages, requireUser) do not use the proxy, so on Vercel they all arrive from the same few addresses and share one rate-limit allowance.

## The two .env files

- The root .env is for Docker Compose (substitutions in the compose files).
- backend/.env is read when the Go server runs. main.go tries .env and then backend/.env from the folder it starts in, and the first file that loads wins; the other is ignored.
- Both are ignored by git. Keep them in step by hand, or remove the one you do not use.
- audit/docker/.env belongs to the audit rig.

## Staging checklist

1. Railway: the API and Postgres in EU West. API variables: GIN_MODE=release, COOKIE_SECURE=true, COOKIE_SAMESITE=lax, no COOKIE_DOMAIN, CLIENT_IP_HEADER=X-Bandhit-Client-IP, PROXY_SHARED_SECRET, FRONTEND_URL, the database and signing keys, the Paystack test keys.
2. Vercel: NEXT_PUBLIC_API_PROXY_PATH=/backend, API_ORIGIN, NEXT_PUBLIC_API_URL (the same Railway address), PROXY_SHARED_SECRET (the same value as on Railway).
3. Check that /backend/health answers, then log in, reload, log out, reset a password.
4. Run the AUTH and subscription suites against staging.

## Production checklist

1. Buy the domain. app.DOMAIN for the site, api.DOMAIN for the API, auth., billing. and tickets. for email.
2. API: COOKIE_SECURE=true, COOKIE_SAMESITE=lax, COOKIE_DOMAIN=.DOMAIN, CLIENT_IP_HEADER=X-Real-IP, CORS_ALLOWED_ORIGINS=https://app.DOMAIN, no PROXY_SHARED_SECRET.
3. Frontend: NEXT_PUBLIC_API_URL=https://api.DOMAIN, no proxy path.
4. Verify the email sender domains, then switch Paystack to live keys.
## Docker

- Production uses one Docker file from this repo: backend/dockerfile, which Railway builds the API from. Vercel builds the site itself.
- docker-compose.yml (root) is a throwaway local stack: Postgres 18 on 127.0.0.1:5433, the baseline schema plus every migration (docker compose run --rm migrate) and Mailpit. Set DEV_DB_PASSWORD first. Day to day, run Go and Next natively; the dev database is the Windows PostgreSQL service on port 5432.
- audit/docker/docker-compose.loadtest.yml is the audit rig: its own database on RIG_DB_PORT, the API on 8081, Mailpit and the Paystack stub. The suites start it through audit/runner/run-matrix.ps1. All its ports are bound to 127.0.0.1; a rig that is already running keeps its old bindings until it is recreated.
- frontend/Dockerfile builds the site for prod-like checks only.
- The old Makefile, README.docker.md, MIGRATION.md, docker-command.txt, postgres/init.sql and the dev and prod compose files were removed in December 2026: they described a stack nothing used. They remain in git history.
