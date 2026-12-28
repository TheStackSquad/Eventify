// backend/pkg/models/subscription_view.go

package models

import "time"

// EffectiveTier is the tier whose perks a vendor has right now. Only an active plan that has not reached its end counts, so an expired
// plan, a cancelled row and a plan that has run out but has not been swept yet all read as free.
func (s *Subscription) EffectiveTier(now time.Time) SubscriptionTier {
    if s == nil || s.Status != SubStatusActive {
        return TierFree
    }
    if s.ExpiresAt.Valid && !s.ExpiresAt.Time.After(now) {
        return TierFree
    }
    return s.Tier
}

// TrialStatus is what the app needs to show the Backstage Pass banner.
type TrialStatus struct {
    Phase     TrialPhase       `json:"phase"`
    EndsAt    time.Time        `json:"endsAt"`
    Countdown TrialCountdown   `json:"countdown"`
    Tier      SubscriptionTier `json:"tier"`
}

// TrialStatusFor returns the pass status for a trial row, or nil for anything else. A trial that became a paid plan is cancelled and
// no longer shown.
func TrialStatusFor(sub *Subscription, now time.Time) *TrialStatus {
    if sub == nil || sub.Source != SourceTrial || sub.Status == SubStatusCancelled || !sub.ExpiresAt.Valid {
        return nil
    }
    end := sub.ExpiresAt.Time.UTC()
    phase := TrialPhaseAt(now, end)
    if sub.Status != SubStatusActive {
        phase = TrialEnded
    }
    return &TrialStatus{Phase: phase, EndsAt: end, Countdown: CountdownTo(now, end), Tier: sub.Tier}
}

// MySubscriptionResponse is the body of GET /subscription/me. It keeps the earlier keys and adds the display name, the plan length,
// how the plan began, the server clock and the Backstage Pass countdown. Tier and features are the effective ones, so a plan that has
// ended stops showing its perks while the subscription object stays for the app to offer a renewal.
func MySubscriptionResponse(v *VendorWithSubscription, now time.Time) map[string]interface{} {
    out := map[string]interface{}{"serverTime": now.UTC().Format(time.RFC3339)}
    if v == nil || v.Subscription == nil {
        out["tier"] = TierFree
        out["tierName"] = "Free"
        out["features"] = GetFeatures(TierFree)
        return out
    }
    sub := v.Subscription
    effective := sub.EffectiveTier(now)

    out["subscription"] = sub
    out["tier"] = effective
    out["tierName"] = "Free"
    if effective != TierFree {
        out["tierName"] = tierDisplayFor(effective).Name
    }
    out["features"] = GetFeatures(effective)
    out["isFeatured"] = effective == TierFeatured && v.IsFeatured
    out["badgeColor"] = ""
    if effective != TierFree {
        out["badgeColor"] = v.BadgeColor
    }

    months := sub.PeriodMonths
    if months < 1 {
        months = 1
    }
    source := sub.Source
    if source == "" {
        source = SourcePaid
    }
    out["periodMonths"] = months
    out["source"] = source
    if trial := TrialStatusFor(sub, now); trial != nil {
        out["trial"] = trial
    }
    return out
}