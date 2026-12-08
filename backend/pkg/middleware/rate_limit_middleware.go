// backend/pkg/middleware/rate_limit_middleware.go

package middleware

import (
	"net"
	"strings"

	"github.com/eventify/backend/pkg/utils"

	"github.com/gin-gonic/gin"
	"github.com/rs/zerolog/log"
)

// RateLimit creates a rate limiting middleware using the provided IPRateLimiter.
//
// Two questions are answered from two different places on purpose:
//   - Who is this client? c.ClientIP(). The engine decides which header, if any, to believe
//     (see ConfigureClientIP), and the result never contains a port.
//   - Is this a local developer? The TCP peer address only. A header a caller can send must
//     never switch rate limiting off.
func RateLimit(limiter *utils.IPRateLimiter) gin.HandlerFunc {
	return func(c *gin.Context) {
		if (utils.SkipLocalhostRateLimit && isLocalhost(peerHost(c))) || utils.IsExemptPeer(peerHost(c)) {
			c.Next()
			return
		}

		identifier := c.ClientIP()
		clientLimiter := limiter.GetVisitor(identifier)

		if !clientLimiter.Allow() {
			log.Warn().
				Str("ip", identifier).
				Str("path", c.Request.URL.Path).
				Msg("Rate limit exceeded")

			c.JSON(429, gin.H{
				"error":   "too_many_requests",
				"message": "Rate limit exceeded. Please try again later.",
			})
			c.Abort()
			return
		}

		c.Next()
	}
}

// peerHost is the host part of the TCP peer address (the proxy, when there is one).
func peerHost(c *gin.Context) string {
	host, _, err := net.SplitHostPort(c.Request.RemoteAddr)
	if err != nil {
		return c.Request.RemoteAddr
	}
	return host
}

// isLocalhost checks if the given address is localhost
func isLocalhost(addr string) bool {
	// Strip port correctly for both IPv4 ("127.0.0.1:8080") and
	// IPv6 ("[::1]:8080"). net.SplitHostPort handles both formats.
	// If it fails (no port present — e.g. bare "::1"), addr is used as-is.
	if host, _, err := net.SplitHostPort(addr); err == nil {
		addr = host
	}

	// Remove brackets from bare IPv6 addresses like [::1] (no port).
	addr = strings.Trim(addr, "[]")

	return addr == "127.0.0.1" ||
		addr == "::1" ||
		addr == "localhost" ||
		strings.HasPrefix(addr, "127.") ||
		addr == "" // Empty means local connection
}