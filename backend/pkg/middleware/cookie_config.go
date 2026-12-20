// backend/pkg/middleware/cookie_config.go

package middleware

import (
    "net/http"
    "os"
    "strings"

    "github.com/gin-gonic/gin"
    "github.com/rs/zerolog/log"
)

// CookieConfig is how every cookie the API sets is flagged. Login, logout, the CSRF cookie, the remember-me cookie and the guest cookie
// all read it, so a cookie that is cleared carries the flags it was set with: a browser ignores a SameSite=None cookie without Secure,
// so a logout that dropped Secure would leave the session cookies in place.
type CookieConfig struct {
    Domain   string
    SameSite http.SameSite
    Secure   bool
}

// CookieSettings reads COOKIE_DOMAIN, COOKIE_SAMESITE and COOKIE_SECURE from the environment on every call (after the .env file is
// loaded). The reading is exact, as it always was: COOKIE_SAMESITE is strict, lax or none in lowercase and anything else means lax;
// COOKIE_SECURE is Secure only when it is exactly "true". SameSite=None always means Secure, because browsers refuse it otherwise.
// cookieStartupWarnings says so when a value is not read the way it was probably meant.
func CookieSettings() CookieConfig {
    domain := strings.TrimSpace(os.Getenv("COOKIE_DOMAIN"))
    if domain == "localhost" {
        domain = ""
    }
    sameSite := http.SameSiteLaxMode
    switch os.Getenv("COOKIE_SAMESITE") {
    case "strict":
        sameSite = http.SameSiteStrictMode
    case "none":
        sameSite = http.SameSiteNoneMode
    }
    secure := os.Getenv("COOKIE_SECURE") == "true"
    if sameSite == http.SameSiteNoneMode {
        secure = true
    }
    return CookieConfig{Domain: domain, SameSite: sameSite, Secure: secure}
}

// cookieStartupWarnings lists what is wrong with the cookie settings for the given Gin mode (F414).
func cookieStartupWarnings(ginMode string) []string {
    var out []string
    cfg := CookieSettings()
    if v := os.Getenv("COOKIE_SAMESITE"); v != "" && v != "strict" && v != "lax" && v != "none" {
        out = append(out, "COOKIE_SAMESITE must be strict, lax or none, in lowercase: any other value is treated as lax")
    }
    if v := os.Getenv("COOKIE_SECURE"); v != "" && v != "true" && v != "false" {
        out = append(out, "COOKIE_SECURE must be exactly true or false: any other value means not secure")
    }
    if ginMode == gin.ReleaseMode && !cfg.Secure {
        out = append(out, "COOKIE_SECURE is not true in release mode: the session cookies would travel over plain HTTP (set COOKIE_SECURE=true)")
    }
    if cfg.Domain != "" {
        d := strings.TrimPrefix(cfg.Domain, ".")
        if strings.ContainsAny(d, ":/ \t,;") || !strings.Contains(d, ".") {
            out = append(out, "COOKIE_DOMAIN must be a bare domain such as .example.com (no scheme, port or path); it is ignored otherwise and the cookies stay host-only")
        }
    }
    return out
}

func logCookieStartupWarnings(ginMode string) {
    for _, w := range cookieStartupWarnings(ginMode) {
        log.Warn().Msg(w)
    }
}
