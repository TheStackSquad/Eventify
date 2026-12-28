// backend/pkg/middleware/client_ip_guard.go

package middleware

import (
    "crypto/subtle"
    "net"
    "os"
    "strings"

    "github.com/eventify/backend/pkg/utils"
    "github.com/gin-gonic/gin"
    "github.com/rs/zerolog/log"
)

const proxySecretHeader = "X-Proxy-Secret"

// ConfigureProxyAndLimits is the one startup call for "who is this client": it re-reads the rate-limit settings now that the .env file
// is loaded (F431), decides which header may name the client (ConfigureClientIP), warns when production has none (F428) and installs
// the guard below. Call it right after the engine is created.
func ConfigureProxyAndLimits(engine *gin.Engine) {
    utils.ReloadRateLimitConfig()
    ConfigureClientIP(engine)
    warnIfClientIPUnset(gin.Mode(), strings.TrimSpace(os.Getenv("CLIENT_IP_HEADER")))
    logCookieStartupWarnings(gin.Mode()) // COOKIE_SECURE and COOKIE_DOMAIN checks (F414)
    engine.Use(GuardClientIPHeader())
}

// GuardClientIPHeader makes the client-address header believable only when the request comes through the site's own proxy (the Next.js
// middleware in front of the API). The proxy sees the real visitor and sends the address in CLIENT_IP_HEADER together with
// PROXY_SHARED_SECRET. Without the right secret, or with a value that is not an IP address, the header is dropped and the real peer
// address is used, so nobody who calls the API directly can claim another visitor's rate-limit allowance (F432).
// With PROXY_SHARED_SECRET unset it does nothing: the edge (Railway's X-Real-IP) is then the only thing that sets the header.
func GuardClientIPHeader() gin.HandlerFunc {
    header := strings.TrimSpace(os.Getenv("CLIENT_IP_HEADER"))
    secret := os.Getenv("PROXY_SHARED_SECRET")
    if header == "" || secret == "" {
        return func(c *gin.Context) { c.Next() }
    }
    return func(c *gin.Context) {
        given := c.GetHeader(proxySecretHeader)
        c.Request.Header.Del(proxySecretHeader) // never reaches a handler or a log
        trusted := given != "" && subtle.ConstantTimeCompare([]byte(given), []byte(secret)) == 1
        value := strings.TrimSpace(c.GetHeader(header))
        if !trusted || net.ParseIP(value) == nil {
            c.Request.Header.Del(header)
        } else {
            c.Request.Header.Set(header, value)
        }
        c.Next()
    }
}

// warnIfClientIPUnset says so at startup when production runs without CLIENT_IP_HEADER: behind a proxy or an edge every visitor would
// then share one rate-limit allowance (F428). It reports whether it warned.
func warnIfClientIPUnset(ginMode, header string) bool {
    if ginMode != gin.ReleaseMode || header != "" {
        return false
    }
    log.Warn().Msg("CLIENT_IP_HEADER is not set in release mode: behind a proxy or an edge every visitor shares one rate-limit allowance (on Railway set CLIENT_IP_HEADER=X-Real-IP)")
    return true
}
