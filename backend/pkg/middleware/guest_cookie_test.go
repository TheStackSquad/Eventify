// backend/pkg/middleware/guest_cookie_test.go

package middleware

import (
    "net/http"
    "net/http/httptest"
    "testing"

    "github.com/gin-gonic/gin"
)

func gcGuestCookie(t *testing.T) *http.Cookie {
    t.Helper()
    gin.SetMode(gin.TestMode)
    r := gin.New()
    r.Use(GuestMiddleware())
    r.GET("/ping", func(c *gin.Context) { c.Status(http.StatusNoContent) })
    w := httptest.NewRecorder()
    r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/ping", nil))
    for _, ck := range w.Result().Cookies() {
        if ck.Name == "guest_id" {
            return ck
        }
    }
    t.Fatal("the response has no guest_id cookie")
    return nil
}

func TestGuestCookie_FollowsTheSharedCookieSettings(t *testing.T) {
    t.Setenv("NODE_ENV", "") // the Go server is not a Node process: it never sets this
    t.Setenv("COOKIE_SECURE", "true")
    t.Setenv("COOKIE_SAMESITE", "none")
    t.Setenv("COOKIE_DOMAIN", ".example.test")
    ck := gcGuestCookie(t)
    if !ck.Secure {
        t.Error("guest_id must be Secure when COOKIE_SECURE=true")
    }
    if ck.SameSite != http.SameSiteNoneMode {
        t.Errorf("guest_id must follow COOKIE_SAMESITE, got %v", ck.SameSite)
    }
    if ck.Domain != "example.test" {
        t.Errorf("guest_id must follow COOKIE_DOMAIN, got %q", ck.Domain)
    }
    if !ck.HttpOnly {
        t.Error("guest_id must stay HttpOnly")
    }
}

func TestGuestCookie_StaysSecureInProductionMode(t *testing.T) {
    t.Setenv("NODE_ENV", "production")
    t.Setenv("COOKIE_SECURE", "")
    t.Setenv("COOKIE_SAMESITE", "")
    t.Setenv("COOKIE_DOMAIN", "")
    if !gcGuestCookie(t).Secure {
        t.Error("with NODE_ENV=production the guest cookie keeps its old Secure flag")
    }
}
