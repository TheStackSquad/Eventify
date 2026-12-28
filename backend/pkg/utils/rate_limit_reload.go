// backend/pkg/utils/rate_limit_reload.go

package utils

import "os"

// ReloadRateLimitConfig reads the rate-limit settings from the environment again. init() reads them when the program starts, which is
// before main() has loaded the .env file, so a SKIP_LOCALHOST_RATE_LIMIT or RATE_LIMIT_EXEMPT_CIDRS line in .env was ignored (F431).
// middleware.ConfigureProxyAndLimits calls this once at startup, after the .env file is loaded.
func ReloadRateLimitConfig() {
    SkipLocalhostRateLimit = skipLocalhostFrom(os.Getenv)
    ExemptNets = parseExemptNets(os.Getenv("RATE_LIMIT_EXEMPT_CIDRS"))
}
