// backend/pkg/utils/rate_limiter_test.go

package utils

import (
	"testing"

	"golang.org/x/time/rate"
)

func TestSkipLocalhostFrom(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
		want bool
	}{
		{"nothing set", map[string]string{}, false},
		{"explicitly on", map[string]string{"SKIP_LOCALHOST_RATE_LIMIT": "true"}, true},
		{"explicitly off", map[string]string{"SKIP_LOCALHOST_RATE_LIMIT": "false"}, false},
		{"unexpected value", map[string]string{"SKIP_LOCALHOST_RATE_LIMIT": "yes"}, false},
		{"debug mode", map[string]string{"GIN_MODE": "debug"}, true},
		{"test mode", map[string]string{"GIN_MODE": "test"}, true},
		{"release mode", map[string]string{"GIN_MODE": "release"}, false},
		{"release mode with the flag on", map[string]string{"GIN_MODE": "release", "SKIP_LOCALHOST_RATE_LIMIT": "true"}, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := skipLocalhostFrom(func(key string) string { return tc.env[key] })
			if got != tc.want {
				t.Fatalf("skipLocalhostFrom(%v) = %v, want %v", tc.env, got, tc.want)
			}
		})
	}
}

func TestIPRateLimiter_OneBucketPerIdentifier(t *testing.T) {
	l := NewIPRateLimiter(rate.Limit(0.00001), 2)
	a := l.GetVisitor("203.0.113.5")
	if !a.Allow() || !a.Allow() {
		t.Fatal("a burst of 2 should pass")
	}
	if a.Allow() {
		t.Fatal("the third request must be refused")
	}
	if !l.GetVisitor("203.0.113.6").Allow() {
		t.Fatal("another identifier has its own bucket")
	}
	if l.GetVisitor("203.0.113.5").Allow() {
		t.Fatal("the same identifier gets the same, already used, bucket back")
	}
}

func TestParseExemptNets(t *testing.T) {
	if got := len(parseExemptNets(" 172.16.0.0/12 , not-a-cidr, ,10.0.0.0/8")); got != 2 {
		t.Fatalf("got %d networks, want 2: invalid entries are ignored", got)
	}
	if len(parseExemptNets("")) != 0 {
		t.Fatal("empty means no exemption")
	}
}

func TestIsExemptPeer(t *testing.T) {
	old := ExemptNets
	t.Cleanup(func() { ExemptNets = old })
	ExemptNets = parseExemptNets("172.16.0.0/12")
	for host, want := range map[string]bool{
		"172.18.0.1": true, "172.31.255.255": true, "172.32.0.1": false,
		"203.0.113.5": false, "": false, "garbage": false,
	} {
		if got := IsExemptPeer(host); got != want {
			t.Errorf("IsExemptPeer(%q) = %v, want %v", host, got, want)
		}
	}
	ExemptNets = nil
	if IsExemptPeer("172.18.0.1") {
		t.Fatal("nothing is exempt by default")
	}
}