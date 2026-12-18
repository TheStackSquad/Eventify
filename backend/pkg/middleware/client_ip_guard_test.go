// backend/pkg/middleware/client_ip_guard_test.go

package middleware

import (
    "encoding/json"
    "net/http"
    "net/http/httptest"
    "testing"

    "github.com/gin-gonic/gin"
)

const (
    guardSecret = "proxy-secret-for-tests-only-0123456789abcdef"
    guardPeer   = "10.0.0.9"
    guardHeader = "X-Bandhit-Client-IP"
)

type whoReply struct {
    IP     string `json:"ip"`
    Secret string `json:"secret"`
}

func guardWho(t *testing.T, ipHeader, secret string, headers map[string]string) whoReply {
    t.Helper()
    gin.SetMode(gin.TestMode)
    t.Setenv("CLIENT_IP_HEADER", ipHeader)
    t.Setenv("PROXY_SHARED_SECRET", secret)
    r := gin.New()
    ConfigureClientIP(r)
    r.Use(GuardClientIPHeader())
    r.GET("/who", func(c *gin.Context) {
        c.JSON(http.StatusOK, whoReply{IP: c.ClientIP(), Secret: c.GetHeader(proxySecretHeader)})
    })
    req := httptest.NewRequest(http.MethodGet, "/who", nil)
    req.RemoteAddr = guardPeer + ":5555"
    for k, v := range headers {
        req.Header.Set(k, v)
    }
    w := httptest.NewRecorder()
    r.ServeHTTP(w, req)
    var out whoReply
    if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
        t.Fatalf("unreadable answer %q: %v", w.Body.String(), err)
    }
    return out
}

func TestGuard_WithNoSecretConfiguredTheEdgeHeaderIsBelieved(t *testing.T) {
    if got := guardWho(t, "X-Real-IP", "", map[string]string{"X-Real-IP": "198.51.100.7"}); got.IP != "198.51.100.7" {
        t.Fatalf("the edge header must be believed when no secret is configured, got %q", got.IP)
    }
}

func TestGuard_ARequestWithoutTheSecretCannotClaimAnAddress(t *testing.T) {
    if got := guardWho(t, guardHeader, guardSecret, map[string]string{guardHeader: "198.51.100.7"}); got.IP != guardPeer {
        t.Fatalf("an unsigned claim must give the peer address %s, got %q", guardPeer, got.IP)
    }
}

func TestGuard_AWrongSecretCannotClaimAnAddress(t *testing.T) {
    h := map[string]string{guardHeader: "198.51.100.7", proxySecretHeader: guardSecret + "x"}
    if got := guardWho(t, guardHeader, guardSecret, h); got.IP != guardPeer {
        t.Fatalf("a wrong secret must give the peer address, got %q", got.IP)
    }
}

func TestGuard_TheRightSecretMakesTheAddressBelievedAndStaysHidden(t *testing.T) {
    h := map[string]string{guardHeader: "203.0.113.50", proxySecretHeader: guardSecret}
    got := guardWho(t, guardHeader, guardSecret, h)
    if got.IP != "203.0.113.50" {
        t.Fatalf("the signed address must be believed, got %q", got.IP)
    }
    if got.Secret != "" {
        t.Fatal("the secret must be removed before any handler sees the request")
    }
}

func TestGuard_ASignedValueThatIsNotAnIPIsDropped(t *testing.T) {
    for _, bad := range []string{"not-an-ip", "1.2.3.4, 5.6.7.8", "", "999.1.1.1"} {
        h := map[string]string{proxySecretHeader: guardSecret}
        if bad != "" {
            h[guardHeader] = bad
        }
        if got := guardWho(t, guardHeader, guardSecret, h); got.IP != guardPeer {
            t.Fatalf("value %q must give the peer address, got %q", bad, got.IP)
        }
    }
}

func TestWarnIfClientIPUnset(t *testing.T) {
    cases := []struct {
        mode, header string
        want         bool
    }{
        {gin.ReleaseMode, "", true},
        {gin.ReleaseMode, "X-Real-IP", false},
        {gin.DebugMode, "", false},
        {gin.TestMode, "", false},
    }
    for _, c := range cases {
        if got := warnIfClientIPUnset(c.mode, c.header); got != c.want {
            t.Errorf("mode %q header %q: got %v, want %v", c.mode, c.header, got, c.want)
        }
    }
}
