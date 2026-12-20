// backend/pkg/handlers/auth/cookie_flags_test.go

package auth

import (
    "net/http"
    "net/http/httptest"
    "testing"

    "github.com/gin-gonic/gin"
)

var ckNames = []string{AccessTokenCookieName, RefreshTokenCookieName, RememberMeCookieName, "csrf_token"}

func ckEnv(t *testing.T, secure, sameSite, domain string) {
    t.Helper()
    t.Setenv("COOKIE_SECURE", secure)
    t.Setenv("COOKIE_SAMESITE", sameSite)
    t.Setenv("COOKIE_DOMAIN", domain)
}

func ckContext() (*gin.Context, *httptest.ResponseRecorder) {
    gin.SetMode(gin.TestMode)
    w := httptest.NewRecorder()
    c, _ := gin.CreateTestContext(w)
    c.Request = httptest.NewRequest(http.MethodPost, "/auth/login", nil)
    return c, w
}

func ckCookies(t *testing.T, w *httptest.ResponseRecorder) map[string]*http.Cookie {
    t.Helper()
    got := map[string]*http.Cookie{}
    for _, ck := range w.Result().Cookies() {
        got[ck.Name] = ck
    }
    for _, name := range ckNames {
        if got[name] == nil {
            t.Fatalf("the response has no %s cookie", name)
        }
    }
    return got
}

func TestCookies_SecureSettingMakesEverySetCookieSecure(t *testing.T) {
    ckEnv(t, "true", "", "")
    c, w := ckContext()
    setAuthCookies(c, "access-value", "refresh-value", true)
    for name, ck := range ckCookies(t, w) {
        if !ck.Secure {
            t.Errorf("%s must be Secure when COOKIE_SECURE=true", name)
        }
    }
}

func TestCookies_ClearingCarriesTheSameFlagsAsSetting(t *testing.T) {
    ckEnv(t, "true", "", "")
    c, w := ckContext()
    clearAuthCookies(c)
    for name, ck := range ckCookies(t, w) {
        if ck.MaxAge >= 0 {
            t.Errorf("%s must be expired when cleared", name)
        }
        if !ck.Secure {
            t.Errorf("%s must be cleared with the Secure flag it was set with", name)
        }
    }
}

func TestCookies_SameSiteNoneIsSecureOnSetAndOnClear(t *testing.T) {
    ckEnv(t, "", "none", "")
    setCtx, setW := ckContext()
    setAuthCookies(setCtx, "access-value", "refresh-value", true)
    clearCtx, clearW := ckContext()
    clearAuthCookies(clearCtx)
    for label, w := range map[string]*httptest.ResponseRecorder{"set": setW, "cleared": clearW} {
        for name, ck := range ckCookies(t, w) {
            if !ck.Secure || ck.SameSite != http.SameSiteNoneMode {
                t.Errorf("%s (%s) must be Secure with SameSite=None, got secure=%v samesite=%v", name, label, ck.Secure, ck.SameSite)
            }
        }
    }
}

func TestCookies_DomainIsTheSameOnSetAndClear(t *testing.T) {
    ckEnv(t, "", "", ".example.test")
    setCtx, setW := ckContext()
    setAuthCookies(setCtx, "access-value", "refresh-value", true)
    clearCtx, clearW := ckContext()
    clearAuthCookies(clearCtx)
    for label, w := range map[string]*httptest.ResponseRecorder{"set": setW, "cleared": clearW} {
        for name, ck := range ckCookies(t, w) {
            if ck.Domain != "example.test" {
                t.Errorf("%s (%s) must carry Domain=example.test, got %q", name, label, ck.Domain)
            }
        }
    }
}

func TestCookies_DefaultsAreLaxNotSecureAndHttpOnlyWhereItMatters(t *testing.T) {
    ckEnv(t, "", "", "")
    c, w := ckContext()
    setAuthCookies(c, "access-value", "refresh-value", false)
    httpOnly := map[string]bool{AccessTokenCookieName: true, RefreshTokenCookieName: true, RememberMeCookieName: false, "csrf_token": false}
    for name, ck := range ckCookies(t, w) {
        if ck.Secure {
            t.Errorf("%s must not be Secure by default (local HTTP)", name)
        }
        if ck.SameSite != http.SameSiteLaxMode {
            t.Errorf("%s must be SameSite=Lax by default, got %v", name, ck.SameSite)
        }
        if ck.HttpOnly != httpOnly[name] {
            t.Errorf("%s HttpOnly must be %v", name, httpOnly[name])
        }
    }
}

func TestCookies_HttpOnlyFlagsDoNotChangeWhenCookiesAreSecure(t *testing.T) {
    ckEnv(t, "true", "", "")
    setCtx, setW := ckContext()
    setAuthCookies(setCtx, "access-value", "refresh-value", true)
    clearCtx, clearW := ckContext()
    clearAuthCookies(clearCtx)
    httpOnly := map[string]bool{AccessTokenCookieName: true, RefreshTokenCookieName: true, RememberMeCookieName: false, "csrf_token": false}
    for label, w := range map[string]*httptest.ResponseRecorder{"set": setW, "cleared": clearW} {
        for name, ck := range ckCookies(t, w) {
            if ck.HttpOnly != httpOnly[name] {
                t.Errorf("%s (%s) HttpOnly must be %v", name, label, httpOnly[name])
            }
        }
    }
}
