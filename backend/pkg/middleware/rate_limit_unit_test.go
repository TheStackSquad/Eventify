// backend/pkg/middleware/rate_limit_unit_test.go
//
// Unit tests for the two pure functions in rate_limit_middleware.go:
//
//   isLocalhost(addr string) bool
//   getClientIP(c *gin.Context) string
//
// No router, no middleware wiring, no rate limiter involved.
//
// Run just this file:
//
//	go test ./pkg/middleware/ -v -run TestIsLocalhost|TestGetClientIP

package middleware

import (
	"net/http/httptest"
	"net/http"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
)

// ─── isLocalhost ──────────────────────────────────────────────────────────────

func TestIsLocalhost_IPv4Loopback(t *testing.T) {
	t.Parallel()
	assert.True(t, isLocalhost("127.0.0.1"), "127.0.0.1 must be localhost")
}

func TestIsLocalhost_IPv6Loopback(t *testing.T) {
	t.Parallel()
	assert.True(t, isLocalhost("::1"), "::1 must be localhost")
}

func TestIsLocalhost_LocalhostString(t *testing.T) {
	t.Parallel()
	assert.True(t, isLocalhost("localhost"), "localhost string must be localhost")
}

func TestIsLocalhost_127Prefix(t *testing.T) {
	t.Parallel()
	assert.True(t, isLocalhost("127.0.0.2"), "127.0.0.2 must be localhost")
	assert.True(t, isLocalhost("127.255.255.255"), "127.255.255.255 must be localhost")
	assert.True(t, isLocalhost("127.1.2.3"), "127.1.2.3 must be localhost")
}

func TestIsLocalhost_Empty(t *testing.T) {
	t.Parallel()
	assert.True(t, isLocalhost(""), "empty address must be treated as localhost")
}

func TestIsLocalhost_WithPort_IPv4(t *testing.T) {
	t.Parallel()
	assert.True(t, isLocalhost("127.0.0.1:8080"),
		"127.0.0.1:8080 must be localhost — port must be stripped")
}

func TestIsLocalhost_WithPort_IPv6(t *testing.T) {
	t.Parallel()
	assert.True(t, isLocalhost("[::1]:8080"),
		"[::1]:8080 must be localhost — port and brackets must be stripped")
}

func TestIsLocalhost_WithPort_Localhost(t *testing.T) {
	t.Parallel()
	assert.True(t, isLocalhost("localhost:3000"),
		"localhost:3000 must be localhost — port must be stripped")
}

func TestIsLocalhost_NonLocal_PublicIPv4(t *testing.T) {
	t.Parallel()
	assert.False(t, isLocalhost("192.168.1.1"), "192.168.1.1 must not be localhost")
	assert.False(t, isLocalhost("10.0.0.1"), "10.0.0.1 must not be localhost")
	assert.False(t, isLocalhost("8.8.8.8"), "8.8.8.8 must not be localhost")
}

func TestIsLocalhost_NonLocal_WithPort(t *testing.T) {
	t.Parallel()
	assert.False(t, isLocalhost("192.168.1.1:443"),
		"192.168.1.1:443 must not be localhost after port stripping")
}

func TestIsLocalhost_NonLocal_128Prefix(t *testing.T) {
	t.Parallel()
	assert.False(t, isLocalhost("128.0.0.1"),
		"128.0.0.1 must not be localhost — only 127.x.x.x is loopback")
}

func TestIsLocalhost_NonLocal_PublicIPv6(t *testing.T) {
	t.Parallel()
	assert.False(t, isLocalhost("2001:db8::1"),
		"public IPv6 address must not be localhost")
}

// ─── getClientIP ──────────────────────────────────────────────────────────────

// newGinContextWithHeaders builds a gin.Context with the given HTTP headers set.
func newGinContextWithHeaders(headers map[string]string, remoteAddr string) *gin.Context {
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	if remoteAddr != "" {
		req.RemoteAddr = remoteAddr
	}
	c.Request = req
	return c
}
