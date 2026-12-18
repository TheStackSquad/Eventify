// backend/pkg/utils/rate_limit_reload_test.go

package utils

import "testing"

func TestReloadRateLimitConfigReadsTheEnvironmentAgain(t *testing.T) {
    wasSkip, wasNets := SkipLocalhostRateLimit, ExemptNets
    t.Cleanup(func() { SkipLocalhostRateLimit, ExemptNets = wasSkip, wasNets })

    t.Setenv("GIN_MODE", "")
    t.Setenv("SKIP_LOCALHOST_RATE_LIMIT", "true")
    t.Setenv("RATE_LIMIT_EXEMPT_CIDRS", "172.16.0.0/12")
    ReloadRateLimitConfig()
    if !SkipLocalhostRateLimit {
        t.Error("SKIP_LOCALHOST_RATE_LIMIT=true must switch the localhost exemption on")
    }
    if !IsExemptPeer("172.17.0.2") {
        t.Error("an address inside RATE_LIMIT_EXEMPT_CIDRS must be exempt")
    }

    t.Setenv("SKIP_LOCALHOST_RATE_LIMIT", "false")
    t.Setenv("RATE_LIMIT_EXEMPT_CIDRS", "")
    ReloadRateLimitConfig()
    if SkipLocalhostRateLimit {
        t.Error("the exemption must switch off again when the setting says so")
    }
    if IsExemptPeer("172.17.0.2") {
        t.Error("with no CIDRs set nothing is exempt")
    }
}
