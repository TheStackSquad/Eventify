// backend/pkg/middleware/client_ip.go

// backend/pkg/middleware/client_ip.go

package middleware

import (
	"os"
	"strings"

	"github.com/gin-gonic/gin"
)

// ConfigureClientIP decides which client-supplied header c.ClientIP() may believe. Call it once,
// right after the engine is created.
//
// Behind Railway's HTTP edge, X-Real-IP is set by the edge itself (a value the caller sends is
// replaced), so production sets CLIENT_IP_HEADER=X-Real-IP. With it unset (local development,
// tests, the audit rig) no header is trusted and c.ClientIP() is the TCP peer address.
// X-Forwarded-For is never parsed.
func ConfigureClientIP(engine *gin.Engine) {
	if header := strings.TrimSpace(os.Getenv("CLIENT_IP_HEADER")); header != "" {
		engine.TrustedPlatform = header
	}
	_ = engine.SetTrustedProxies(nil)
}