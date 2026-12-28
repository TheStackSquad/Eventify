// backend/pkg/middleware/cookie_config_test.go

package middleware

import (
    "net/http"
    "testing"

    "github.com/gin-gonic/gin"
)

func ccEnv(t *testing.T, secure, sameSite, domain string) {
    t.Helper()
    t.Setenv("COOKIE_SECURE", secure)
    t.Setenv("COOKIE_SAMESITE", sameSite)
    t.Setenv("COOKIE_DOMAIN", domain)
}

func TestCookieSettings(t *testing.T) {
    lax := http.SameSiteLaxMode
    cases := []struct {
        name, secure, sameSite, domain string
        want                           CookieConfig
    }{
        {name: "defaults", want: CookieConfig{SameSite: lax}},
        {name: "secure", secure: "true", want: CookieConfig{SameSite: lax, Secure: true}},
        {name: "only the exact word true is secure: TRUE is not", secure: "TRUE", want: CookieConfig{SameSite: lax}},
        {name: "only the exact word true is secure: yes is not", secure: "yes", want: CookieConfig{SameSite: lax}},
        {name: "none forces secure", sameSite: "none", want: CookieConfig{SameSite: http.SameSiteNoneMode, Secure: true}},
        {name: "samesite is read exactly: None with a capital is lax", sameSite: "None", want: CookieConfig{SameSite: lax}},
        {name: "strict", sameSite: "strict", want: CookieConfig{SameSite: http.SameSiteStrictMode}},
        {name: "samesite is read exactly: STRICT is lax", sameSite: "STRICT", want: CookieConfig{SameSite: lax}},
        {name: "unknown falls back to lax", sameSite: "weird", want: CookieConfig{SameSite: lax}},
        {name: "localhost is no domain", domain: "localhost", want: CookieConfig{SameSite: lax}},
        {name: "a domain is trimmed and kept", domain: " .example.com ", want: CookieConfig{Domain: ".example.com", SameSite: lax}},
    }
    for _, c := range cases {
        t.Run(c.name, func(t *testing.T) {
            ccEnv(t, c.secure, c.sameSite, c.domain)
            if got := CookieSettings(); got != c.want {
                t.Fatalf("got %+v, want %+v", got, c.want)
            }
        })
    }
}

func TestCookieStartupWarnings(t *testing.T) {
    cases := []struct {
        name, mode, secure, sameSite, domain string
        want                                 int
    }{
        {name: "release without secure warns", mode: gin.ReleaseMode, want: 1},
        {name: "release with secure is quiet", mode: gin.ReleaseMode, secure: "true"},
        {name: "release with none is quiet", mode: gin.ReleaseMode, sameSite: "none"},
        {name: "debug without secure is quiet", mode: gin.DebugMode},
        {name: "a bare domain is quiet", mode: gin.ReleaseMode, secure: "true", domain: ".example.com"},
        {name: "a domain with a scheme warns", mode: gin.DebugMode, domain: "https://example.com", want: 1},
        {name: "a domain with a port warns", mode: gin.DebugMode, domain: "example.com:8080", want: 1},
        {name: "a single-label domain warns", mode: gin.DebugMode, domain: "example", want: 1},
        {name: "a capital letter in COOKIE_SAMESITE warns", mode: gin.DebugMode, sameSite: "None", want: 1},
        {name: "TRUE in COOKIE_SECURE warns", mode: gin.DebugMode, secure: "TRUE", want: 1},
        {name: "release with yes warns twice", mode: gin.ReleaseMode, secure: "yes", want: 2},
    }
    for _, c := range cases {
        t.Run(c.name, func(t *testing.T) {
            ccEnv(t, c.secure, c.sameSite, c.domain)
            if got := cookieStartupWarnings(c.mode); len(got) != c.want {
                t.Fatalf("got %d warnings %v, want %d", len(got), got, c.want)
            }
        })
    }
}
