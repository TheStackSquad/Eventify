// backend/pkg/middleware/localhost_test.go

package middleware

import "testing"

func TestIsLocalhost(t *testing.T) {
	cases := map[string]bool{
		"127.0.0.1":       true,
		"127.0.0.1:8080":  true,
		"127.5.5.5":       true,
		"::1":             true,
		"[::1]":           true,
		"[::1]:8080":      true,
		"localhost":       true,
		"":                true, // empty means a local connection
		"128.0.0.1":       false,
		"203.0.113.5":     false,
		"203.0.113.5:80":  false,
		"10.0.0.1":        false,
		"172.18.0.1:5555": false,
	}
	for addr, want := range cases {
		if got := isLocalhost(addr); got != want {
			t.Errorf("isLocalhost(%q) = %v, want %v", addr, got, want)
		}
	}
}