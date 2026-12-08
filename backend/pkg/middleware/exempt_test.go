// backend/pkg/middleware/exempt_test.go

package middleware

import (
	"net"
	"net/http"
	"testing"

	"github.com/eventify/backend/pkg/utils"
)

func withExemptNet(t *testing.T, cidr string) {
	t.Helper()
	_, network, err := net.ParseCIDR(cidr)
	if err != nil {
		t.Fatal(err)
	}
	old := utils.ExemptNets
	t.Cleanup(func() { utils.ExemptNets = old })
	utils.ExemptNets = []*net.IPNet{network}
}

func TestRateLimit_ExemptPeerIsNotLimited(t *testing.T) {
	skipLocalhost(t, false)
	withExemptNet(t, "172.16.0.0/12")
	engine := routerWith(t, "X-Real-IP", 1)
	for i := 0; i < 5; i++ {
		if code := get(engine, "172.18.0.1:1000", nil); code != http.StatusOK {
			t.Fatalf("request %d from the exempt network: got %d, want 200", i+1, code)
		}
	}
}

func TestRateLimit_AHeaderCannotEarnTheExemption(t *testing.T) {
	skipLocalhost(t, false)
	withExemptNet(t, "172.16.0.0/12")
	engine := routerWith(t, "X-Real-IP", 1)
	headers := map[string]string{"X-Real-IP": "172.18.0.1"}
	if code := get(engine, "203.0.113.9:1", headers); code != http.StatusOK {
		t.Fatalf("first request: got %d", code)
	}
	if code := get(engine, "203.0.113.9:2", headers); code != http.StatusTooManyRequests {
		t.Fatalf("got %d, want 429: only the TCP peer may earn the exemption", code)
	}
}