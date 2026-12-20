// frontend/src/app/backend/[...path]/route.js
//
// The same-origin proxy to the Go API: /backend/auth/login on the site becomes API_ORIGIN/auth/login. See docs/ENVIRONMENTS.md.

import { handleProxy } from "@/utils/server/apiProxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const handler = (request) => handleProxy(request);

export const GET = handler;
export const HEAD = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;