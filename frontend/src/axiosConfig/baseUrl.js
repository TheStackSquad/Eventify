// frontend/src/axiosConfig/baseUrl.js
//
// Where the browser sends its API calls: the site's own proxy path (such as /backend) when one is configured, otherwise the API itself.
// Server-side code never uses the proxy path: a relative address means nothing to Node.

export function resolveApiBaseUrl({ proxyPath, apiUrl, isBrowser }) {
  const cleaned = String(proxyPath || "").trim().replace(/\/+$/, "");
  if (isBrowser && cleaned) return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
  return apiUrl || "http://localhost:8081";
}