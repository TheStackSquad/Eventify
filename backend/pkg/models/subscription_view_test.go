// backend/pkg/models/subscription_view_test.go

package models

import (
    "database/sql"
    "encoding/json"
    "testing"
    "time"

    "github.com/google/uuid"
)

var svNow = time.Date(2027, time.March, 10, 12, 0, 0, 0, time.UTC)

func svSub(tier SubscriptionTier, status SubscriptionStatus, source string, months int, expires time.Time) *Subscription {
    return &Subscription{
        ID: uuid.New(), VendorID: uuid.New(), Tier: tier, Status: status, Source: source, PeriodMonths: months,
        ExpiresAt: sql.NullTime{Time: expires, Valid: true}, Currency: "NGN",
    }
}

func svVendor(sub *Subscription) *VendorWithSubscription {
    v := &VendorWithSubscription{Subscription: sub}
    if sub != nil {
        v.Features = GetFeatures(sub.Tier)
        v.IsFeatured = sub.Tier == TierFeatured && sub.Status == SubStatusActive
        v.BadgeColor = v.ResolveBadgeColor()
    }
    return v
}

func svJSON(t *testing.T, v interface{}) map[string]interface{} {
    t.Helper()
    b, err := json.Marshal(v)
    if err != nil {
        t.Fatal(err)
    }
    var m map[string]interface{}
    if err := json.Unmarshal(b, &m); err != nil {
        t.Fatal(err)
    }
    return m
}

func svDig(m map[string]interface{}, path ...string) interface{} {
    var cur interface{} = m
    for _, key := range path {
        next, ok := cur.(map[string]interface{})
        if !ok {
            return nil
        }
        cur = next[key]
    }
    return cur
}

func TestEffectiveTier(t *testing.T) {
    future, past := svNow.Add(24*time.Hour), svNow.Add(-time.Hour)
    cases := []struct {
        name string
        sub  *Subscription
        want SubscriptionTier
    }{
        {"active and current", svSub(TierPremium, SubStatusActive, SourcePaid, 1, future), TierPremium},
        {"active but past its end and not swept yet", svSub(TierPremium, SubStatusActive, SourcePaid, 1, past), TierFree},
        {"expired", svSub(TierPremium, SubStatusExpired, SourcePaid, 1, past), TierFree},
        {"cancelled", svSub(TierFeatured, SubStatusCancelled, SourceTrial, 1, future), TierFree},
        {"pending", svSub(TierBasic, SubStatusPending, SourcePaid, 1, future), TierFree},
        {"active with no end date", &Subscription{Tier: TierBasic, Status: SubStatusActive}, TierBasic},
        {"no subscription", nil, TierFree},
    }
    for _, c := range cases {
        if got := c.sub.EffectiveTier(svNow); got != c.want {
            t.Errorf("%s: got %s, want %s", c.name, got, c.want)
        }
    }
}

func TestTrialStatusFor(t *testing.T) {
    if TrialStatusFor(nil, svNow) != nil {
        t.Error("no subscription is no trial")
    }
    if TrialStatusFor(svSub(TierPremium, SubStatusActive, SourcePaid, 1, svNow.Add(48*time.Hour)), svNow) != nil {
        t.Error("a paid plan is not a trial")
    }
    if TrialStatusFor(svSub(TierPremium, SubStatusCancelled, SourceTrial, 1, svNow.Add(48*time.Hour)), svNow) != nil {
        t.Error("a trial that became a paid plan is no longer shown")
    }

    running := TrialStatusFor(svSub(TierPremium, SubStatusActive, SourceTrial, 1, svNow.Add(5*24*time.Hour+7*time.Hour+20*time.Minute)), svNow)
    if running == nil || running.Phase != TrialRunning || running.Countdown.Days != 5 || running.Countdown.Hours != 7 || running.Tier != TierPremium {
        t.Errorf("running trial: %+v", running)
    }
    ending := TrialStatusFor(svSub(TierPremium, SubStatusActive, SourceTrial, 1, svNow.Add(36*time.Hour)), svNow)
    if ending == nil || ending.Phase != TrialEnding || ending.Countdown.Days != 1 || ending.Countdown.Hours != 12 {
        t.Errorf("ending trial: %+v", ending)
    }
    expired := TrialStatusFor(svSub(TierPremium, SubStatusExpired, SourceTrial, 1, svNow.Add(-time.Hour)), svNow)
    if expired == nil || expired.Phase != TrialEnded || !expired.Countdown.Over {
        t.Errorf("expired trial: %+v", expired)
    }
    lapsed := TrialStatusFor(svSub(TierPremium, SubStatusActive, SourceTrial, 1, svNow.Add(-time.Minute)), svNow)
    if lapsed == nil || lapsed.Phase != TrialEnded {
        t.Errorf("a trial past its end that is not swept yet must read ended: %+v", lapsed)
    }
}

func TestMySubscriptionResponse_NoSubscriptionIsFree(t *testing.T) {
    for _, v := range []*VendorWithSubscription{nil, {}} {
        out := svJSON(t, MySubscriptionResponse(v, svNow))
        if out["tier"] != "free" || out["tierName"] != "Free" || out["serverTime"] != "2027-03-10T12:00:00Z" {
            t.Errorf("unexpected free response: %v", out)
        }
        if svDig(out, "features", "verifiedBadge") != false {
            t.Error("a vendor with no plan has no perks")
        }
        if _, has := out["subscription"]; has {
            t.Error("there is no subscription to show")
        }
        if _, has := out["trial"]; has {
            t.Error("there is no trial to show")
        }
    }
}

func TestMySubscriptionResponse_ActivePaidPlan(t *testing.T) {
    sub := svSub(TierPremium, SubStatusActive, SourcePaid, 6, svNow.Add(90*24*time.Hour))
    out := svJSON(t, MySubscriptionResponse(svVendor(sub), svNow))
    if out["tier"] != "premium" || out["tierName"] != "Main Stage" || out["source"] != "paid" || out["periodMonths"] != float64(6) {
        t.Errorf("unexpected response: %v", out)
    }
    if svDig(out, "features", "verifiedBadge") != true {
        t.Error("a current Main Stage plan has the verified badge")
    }
    if svDig(out, "subscription", "periodMonths") != float64(6) {
        t.Error("the subscription object must carry the plan length")
    }
    if _, has := out["trial"]; has {
        t.Error("a paid plan has no trial block")
    }
}

func TestMySubscriptionResponse_FeaturedPlanIsFeaturedWithAGoldBadge(t *testing.T) {
    sub := svSub(TierFeatured, SubStatusActive, SourcePaid, 12, svNow.Add(200*24*time.Hour))
    out := svJSON(t, MySubscriptionResponse(svVendor(sub), svNow))
    if out["tierName"] != "Headliner" || out["isFeatured"] != true || out["badgeColor"] != "gold" {
        t.Errorf("unexpected response: %v", out)
    }
}

func TestMySubscriptionResponse_APlanThatHasEndedStopsShowingItsPerks(t *testing.T) {
    cases := []*Subscription{
        svSub(TierFeatured, SubStatusActive, SourcePaid, 1, svNow.Add(-time.Hour)),
        svSub(TierFeatured, SubStatusExpired, SourcePaid, 1, svNow.Add(-time.Hour)),
    }
    for _, sub := range cases {
        v := svVendor(sub)
        v.IsFeatured = true
        v.BadgeColor = "gold"
        out := svJSON(t, MySubscriptionResponse(v, svNow))
        if out["tier"] != "free" || out["isFeatured"] != false || out["badgeColor"] != "" {
            t.Errorf("%s plan: unexpected response: %v", sub.Status, out)
        }
        if svDig(out, "features", "goldBadge") != false || svDig(out, "features", "featuredPlacement") != false {
            t.Errorf("%s plan: perks must be off", sub.Status)
        }
        if svDig(out, "subscription", "status") == nil {
            t.Errorf("%s plan: the subscription object stays so the app can offer a renewal", sub.Status)
        }
    }
}

func TestMySubscriptionResponse_TheBackstagePass(t *testing.T) {
    running := svSub(TierPremium, SubStatusActive, SourceTrial, 1, svNow.Add(5*24*time.Hour+7*time.Hour+20*time.Minute))
    out := svJSON(t, MySubscriptionResponse(svVendor(running), svNow))
    if out["tier"] != "premium" || out["tierName"] != "Main Stage" || out["source"] != "trial" {
        t.Errorf("a running pass gives Main Stage perks: %v", out)
    }
    if svDig(out, "trial", "phase") != "running" || svDig(out, "trial", "countdown", "days") != float64(5) ||
        svDig(out, "trial", "countdown", "hours") != float64(7) || svDig(out, "trial", "countdown", "over") != false {
        t.Errorf("unexpected trial block: %v", out["trial"])
    }
    if end, _ := svDig(out, "trial", "endsAt").(string); end != svNow.Add(5*24*time.Hour+7*time.Hour+20*time.Minute).Format(time.RFC3339) {
        t.Errorf("endsAt is %q", end)
    }

    ending := svSub(TierPremium, SubStatusActive, SourceTrial, 1, svNow.Add(36*time.Hour))
    if got := svDig(svJSON(t, MySubscriptionResponse(svVendor(ending), svNow)), "trial", "phase"); got != "ending" {
        t.Errorf("36 hours left reads %v, want ending", got)
    }

    ended := svSub(TierPremium, SubStatusExpired, SourceTrial, 1, svNow.Add(-time.Hour))
    endedOut := svJSON(t, MySubscriptionResponse(svVendor(ended), svNow))
    if endedOut["tier"] != "free" || svDig(endedOut, "trial", "phase") != "ended" || svDig(endedOut, "trial", "countdown", "over") != true {
        t.Errorf("an ended pass gives no perks and says so: %v", endedOut)
    }
}

func TestMySubscriptionResponse_ABoughtPlanAfterTheTrialShowsNoTrial(t *testing.T) {
    converted := svSub(TierPremium, SubStatusCancelled, SourceTrial, 1, svNow.Add(24*time.Hour))
    out := svJSON(t, MySubscriptionResponse(svVendor(converted), svNow))
    if _, has := out["trial"]; has {
        t.Error("a converted trial has no trial block")
    }
    if out["tier"] != "free" {
        t.Errorf("a cancelled trial row gives no perks: %v", out["tier"])
    }
}

func TestMySubscriptionResponse_OldRowsReadAsAMonthlyPaidPlan(t *testing.T) {
    sub := svSub(TierBasic, SubStatusActive, "", 0, svNow.Add(10*24*time.Hour))
    out := svJSON(t, MySubscriptionResponse(svVendor(sub), svNow))
    if out["periodMonths"] != float64(1) || out["source"] != "paid" {
        t.Errorf("unexpected defaults: %v", out)
    }
}