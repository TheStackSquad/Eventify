// backend/pkg/middleware/client_ip_test.go

package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/eventify/backend/pkg/utils"
	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
)

// A limiter that refills so slowly that only its burst matters inside one test.
func slowLimiter(burst int) *utils.IPRateLimiter {
	return utils.NewIPRateLimiter(rate.Limit(0.00001), burst)
}

func routerWith(t *testing.T, platformHeader string, burst int) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	t.Setenv("CLIENT_IP_HEADER", platformHeader)
	engine := gin.New()
	ConfigureClientIP(engine)
	engine.GET("/ping", RateLimit(slowLimiter(burst)), func(c *gin.Context) { c.Status(http.StatusOK) })
	return engine
}

func get(engine *gin.Engine, peer string, headers map[string]string) int {
	req := httptest.NewRequest(http.MethodGet, "/ping", nil)
	req.RemoteAddr = peer
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	engine.ServeHTTP(w, req)
	return w.Code
}

func skipLocalhost(t *testing.T, value bool) {
	t.Helper()
	old := utils.SkipLocalhostRateLimit
	utils.SkipLocalhostRateLimit = value
	t.Cleanup(func() { utils.SkipLocalhostRateLimit = old })
}

func TestRateLimit_SamePeerNewConnectionsShareOneBucket(t *testing.T) {
	skipLocalhost(t, false)
	engine := routerWith(t, "", 3)
	for i := 0; i < 3; i++ {
		if code := get(engine, "203.0.113.5:1111", nil); code != http.StatusOK {
			t.Fatalf("request %d: got %d, want 200", i+1, code)
		}
	}
	// a new connection has a new source port, and must still be the same client
	if code := get(engine, "203.0.113.5:2222", nil); code != http.StatusTooManyRequests {
		t.Fatalf("got %d, want 429: the port must not be part of the identity", code)
	}
}

func TestRateLimit_NoHeaderIsTrustedByDefault(t *testing.T) {
	skipLocalhost(t, false)
	engine := routerWith(t, "", 1)
	if code := get(engine, "203.0.113.5:1", map[string]string{"X-Real-IP": "198.51.100.1", "X-Forwarded-For": "198.51.100.9"}); code != http.StatusOK {
		t.Fatalf("first request: got %d", code)
	}
	if code := get(engine, "203.0.113.5:2", map[string]string{"X-Real-IP": "198.51.100.2", "X-Forwarded-For": "198.51.100.8"}); code != http.StatusTooManyRequests {
		t.Fatalf("got %d, want 429: a caller must not get a new bucket by changing headers", code)
	}
}

func TestRateLimit_LoopbackHeaderDoesNotSwitchLimitingOff(t *testing.T) {
	skipLocalhost(t, true)
	engine := routerWith(t, "X-Real-IP", 1)
	headers := map[string]string{"X-Real-IP": "127.0.0.1"}
	if code := get(engine, "203.0.113.9:1000", headers); code != http.StatusOK {
		t.Fatalf("first request: got %d", code)
	}
	if code := get(engine, "203.0.113.9:1001", headers); code != http.StatusTooManyRequests {
		t.Fatalf("got %d, want 429: only the TCP peer may earn the localhost exemption", code)
	}
}

func TestRateLimit_RealLoopbackPeerIsSkippedWhenConfigured(t *testing.T) {
	skipLocalhost(t, true)
	engine := routerWith(t, "", 1)
	for i := 0; i < 5; i++ {
		if code := get(engine, "127.0.0.1:5555", nil); code != http.StatusOK {
			t.Fatalf("request %d: got %d, want 200", i+1, code)
		}
	}
	skipLocalhost(t, false)
	engine = routerWith(t, "", 1)
	get(engine, "127.0.0.1:5555", nil)
	if code := get(engine, "127.0.0.1:5556", nil); code != http.StatusTooManyRequests {
		t.Fatalf("got %d, want 429 when the exemption is off", code)
	}
}

func TestRateLimit_BehindTheEdgeThePlatformHeaderIsTheIdentity(t *testing.T) {
	skipLocalhost(t, false)
	engine := routerWith(t, "X-Real-IP", 1)
	edge := "100.64.0.1:4000" // every request arrives from the proxy
	if code := get(engine, edge, map[string]string{"X-Real-IP": "198.51.100.1"}); code != http.StatusOK {
		t.Fatalf("client A first request: got %d", code)
	}
	if code := get(engine, "100.64.0.1:4001", map[string]string{"X-Real-IP": "198.51.100.1"}); code != http.StatusTooManyRequests {
		t.Fatalf("client A second request: got %d, want 429", code)
	}
	if code := get(engine, "100.64.0.1:4002", map[string]string{"X-Real-IP": "198.51.100.2"}); code != http.StatusOK {
		t.Fatalf("client B: got %d, want 200: one client's usage must not throttle another behind the same proxy", code)
	}
}

func TestRateLimit_MissingPlatformHeaderFallsBackToThePeer(t *testing.T) {
	skipLocalhost(t, false)
	engine := routerWith(t, "X-Real-IP", 1)
	if code := get(engine, "203.0.113.7:1", nil); code != http.StatusOK {
		t.Fatalf("first request: got %d", code)
	}
	if code := get(engine, "203.0.113.7:2", nil); code != http.StatusTooManyRequests {
		t.Fatalf("got %d, want 429", code)
	}
}