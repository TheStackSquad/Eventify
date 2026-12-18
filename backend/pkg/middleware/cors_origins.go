// backend/pkg/middleware/cors_origins.go

package middleware

import (
    "net/url"
    "os"
    "strings"
)

var defaultAllowedOrigins = []string{"http://localhost:3000", "https://eventify-tix.vercel.app"}

// AllowedOrigins returns the browser origins that may call the API directly: CORS_ALLOWED_ORIGINS, comma separated, such as
// "http://localhost:3000,https://app.example.com". Entries must be an origin (scheme and host, no path) and never a wildcard, because
// the API answers with credentials. When the variable is unset or holds nothing usable, the old pair is used.
func AllowedOrigins() []string {
    raw := strings.TrimSpace(os.Getenv("CORS_ALLOWED_ORIGINS"))
    if raw == "" {
        return append([]string(nil), defaultAllowedOrigins...)
    }
    seen := map[string]bool{}
    var out []string
    for _, part := range strings.Split(raw, ",") {
        origin := strings.TrimRight(strings.TrimSpace(part), "/")
        u, err := url.Parse(origin)
        if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || strings.Contains(origin, "*") {
            continue
        }
        if !seen[origin] {
            seen[origin] = true
            out = append(out, origin)
        }
    }
    if len(out) == 0 {
        return append([]string(nil), defaultAllowedOrigins...)
    }
    return out
}
