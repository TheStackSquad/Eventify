// backend/pkg/utils/rate_limiter.go

package utils

import (
	"os"
	"sync"
	"time"
	"net"
	"strings"

	"golang.org/x/time/rate"
)

// Visitor represents a unique client
type Visitor struct {
	limiter  *rate.Limiter
	lastSeen time.Time
}

type IPRateLimiter struct {
	visitors map[string]*Visitor
	mu       sync.Mutex
	r        rate.Limit
	b        int
}

func NewIPRateLimiter(r rate.Limit, b int) *IPRateLimiter {
	i := &IPRateLimiter{
		visitors: make(map[string]*Visitor),
		r:        r,
		b:        b,
	}

	// Cleanup goroutine to remove old entries every hour
	go i.cleanupVisitors()

	return i
}

func (i *IPRateLimiter) GetVisitor(identifier string) *rate.Limiter {
	i.mu.Lock()
	defer i.mu.Unlock()

	v, exists := i.visitors[identifier]
	if !exists {
		limiter := rate.NewLimiter(i.r, i.b)
		i.visitors[identifier] = &Visitor{limiter, time.Now()}
		return limiter
	}

	v.lastSeen = time.Now()
	return v.limiter
}

func (i *IPRateLimiter) cleanupVisitors() {
	for {
		time.Sleep(time.Hour)
		i.mu.Lock()
		for id, v := range i.visitors {
			if time.Since(v.lastSeen) > 24*time.Hour {
				delete(i.visitors, id)
			}
		}
		i.mu.Unlock()
	}
}

// Global configuration
var (
	// SkipLocalhostRateLimit - Whether to skip rate limiting for localhost
	SkipLocalhostRateLimit bool
)

// skipLocalhostFrom decides whether traffic from the local machine is exempt from rate limiting.
// Unset means "do not skip": the exemption is for local development only.
func skipLocalhostFrom(getenv func(string) string) bool {
	if mode := getenv("GIN_MODE"); mode == "debug" || mode == "test" {
		return true
	}
	return getenv("SKIP_LOCALHOST_RATE_LIMIT") == "true"
}

func init() {
	SkipLocalhostRateLimit = skipLocalhostFrom(os.Getenv)
	ExemptNets = parseExemptNets(os.Getenv("RATE_LIMIT_EXEMPT_CIDRS"))
}

// Global instances for different route types
var (
	// PublicLimiter: 10 requests per second per client, with a burst of 100.
	// Generous on purpose: many mobile users share one carrier IP.
	PublicLimiter = NewIPRateLimiter(rate.Limit(10), 100)

	// AuthLimiter: one attempt every 10 seconds (about 6 a minute) once the burst of 10 is used.
	AuthLimiter = NewIPRateLimiter(rate.Every(time.Second*10), 10)

	// WriteLimiter: one write every 5 seconds once the burst of 3 is used (prevents spam).
	WriteLimiter = NewIPRateLimiter(rate.Every(time.Second*5), 3)
)

// ExemptNets are networks whose TCP peers skip rate limiting. Set RATE_LIMIT_EXEMPT_CIDRS
// (comma separated, for example "172.16.0.0/12") only for the audit rig, where every request
// arrives from the Docker bridge. Empty by default. Never set it in production.
var ExemptNets []*net.IPNet

func parseExemptNets(raw string) []*net.IPNet {
	var nets []*net.IPNet
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if _, network, err := net.ParseCIDR(part); err == nil {
			nets = append(nets, network) // an invalid entry exempts nothing
		}
	}
	return nets
}

// IsExemptPeer reports whether the TCP peer host (an IP without a port) is in an exempt network.
func IsExemptPeer(host string) bool {
	ip := net.ParseIP(strings.Trim(host, "[]"))
	if ip == nil {
		return false
	}
	for _, network := range ExemptNets {
		if network.Contains(ip) {
			return true
		}
	}
	return false
}