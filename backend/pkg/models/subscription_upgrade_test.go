// backend/pkg/models/subscription_upgrade_test.go

package models

import (
    "errors"
    "testing"
    "time"
)

var upBase = time.Date(2027, time.January, 1, 0, 0, 0, 0, time.UTC)

func upDay(n int) time.Time { return upBase.AddDate(0, 0, n) }

func upBuy(amount int64, months, from, to int) PaymentSlice {
    return PaymentSlice{AmountKobo: amount, PeriodMonths: months, From: upDay(from), To: upDay(to)}
}

func upDiff(amount int64, from, to int) PaymentSlice {
    return PaymentSlice{AmountKobo: amount, From: upDay(from), To: upDay(to), IsUpgrade: true}
}

func upQuote(t *testing.T, from, to SubscriptionTier, slices []PaymentSlice, expiresDay, nowDay int) UpgradeQuote {
    t.Helper()
    q, err := QuoteUpgrade(from, to, slices, upDay(expiresDay), upDay(nowDay))
    if err != nil {
        t.Fatalf("QuoteUpgrade: %v", err)
    }
    return q
}

func upWant(t *testing.T, q UpgradeQuote, amount, credit, newValue int64) {
    t.Helper()
    if q.AmountKobo != amount || q.CreditKobo != credit || q.NewValueKobo != newValue {
        t.Fatalf("got amount %d, credit %d, new value %d; want %d, %d, %d",
            q.AmountKobo, q.CreditKobo, q.NewValueKobo, amount, credit, newValue)
    }
}

func TestUpgradeQuote_WorkedExample(t *testing.T) {
    // Main Stage for 6 months (N54,000), 90 of 180 days left, moving up to Headliner.
    q := upQuote(t, TierPremium, TierFeatured, []PaymentSlice{upBuy(5_400_000, 6, 0, 180)}, 180, 90)
    upWant(t, q, 3_900_000, 2_700_000, 6_600_000)
    if q.RemainingDays != 90 {
        t.Errorf("remaining days %d, want 90", q.RemainingDays)
    }
    if q.FromTier != TierPremium || q.ToTier != TierFeatured || !q.ExpiresAt.Equal(upDay(180)) {
        t.Errorf("unexpected quote header: %+v", q)
    }
}

func TestUpgradeQuote_AFullTermLeftPaysTheListDifference(t *testing.T) {
    q := upQuote(t, TierPremium, TierFeatured, []PaymentSlice{upBuy(5_400_000, 6, 0, 180)}, 180, 0)
    upWant(t, q, 7_800_000, 5_400_000, 13_200_000)
}

func TestUpgradeQuote_StackedRenewalsCountEveryUnusedSlice(t *testing.T) {
    slices := []PaymentSlice{upBuy(5_400_000, 6, 0, 180), upBuy(5_400_000, 6, 180, 360)}
    q := upQuote(t, TierPremium, TierFeatured, slices, 360, 90)
    upWant(t, q, 11_700_000, 8_100_000, 19_800_000)
    if q.RemainingDays != 270 {
        t.Errorf("remaining days %d, want 270", q.RemainingDays)
    }
}

func TestUpgradeQuote_AnEarlierUpgradeKeepsItsCredit(t *testing.T) {
    purchase := upBuy(3_350_000, 12, 0, 360)
    first := upQuote(t, TierBasic, TierPremium, []PaymentSlice{purchase}, 360, 120)
    upWant(t, first, 4_100_000, 2_233_333, 6_333_333)

    slices := []PaymentSlice{purchase, upDiff(first.AmountKobo, 120, 360)}
    second := upQuote(t, TierPremium, TierFeatured, slices, 360, 240)
    upWant(t, second, 4_333_300, 3_166_667, 7_500_000)
}

func TestUpgradeQuote_MixedPlanLengthsArePricedSliceBySlice(t *testing.T) {
    slices := []PaymentSlice{upBuy(350_000, 1, 0, 30), upBuy(3_350_000, 12, 30, 390)}
    q := upQuote(t, TierBasic, TierPremium, slices, 390, 15)
    upWant(t, q, 6_475_000, 3_525_000, 10_000_000)
}

func TestUpgradeQuote_RoundsToWholeNaira(t *testing.T) {
    q := upQuote(t, TierPremium, TierFeatured, []PaymentSlice{upBuy(5_400_000, 6, 0, 180)}, 180, 100)
    upWant(t, q, 3_466_700, 2_400_000, 5_866_667)
    if q.AmountKobo%100 != 0 {
        t.Errorf("amount %d is not a whole number of naira", q.AmountKobo)
    }
}

func TestUpgradeQuote_HasAMinimumCharge(t *testing.T) {
    slices := []PaymentSlice{upBuy(1_000_000, 1, 0, 30)}
    q, err := QuoteUpgrade(TierPremium, TierFeatured, slices, upDay(30), upDay(30).Add(-time.Hour))
    if err != nil {
        t.Fatal(err)
    }
    if q.AmountKobo != MinUpgradeChargeKobo || q.CreditKobo != 1389 || q.NewValueKobo != 3472 {
        t.Errorf("got %+v", q)
    }
}

func TestUpgradeQuote_RefusesDowngradesAndRepeats(t *testing.T) {
    slices := []PaymentSlice{upBuy(5_400_000, 6, 0, 180)}
    cases := []struct{ from, to SubscriptionTier }{
        {TierFeatured, TierPremium}, {TierPremium, TierPremium}, {TierFeatured, TierFeatured},
        {TierPremium, TierBasic}, {TierPremium, TierFree}, {TierPremium, "gold"},
    }
    for _, c := range cases {
        if _, err := QuoteUpgrade(c.from, c.to, slices, upDay(180), upDay(90)); !errors.Is(err, ErrNotAnUpgrade) {
            t.Errorf("%s to %s: got %v, want ErrNotAnUpgrade", c.from, c.to, err)
        }
    }
}

func TestUpgradeQuote_NothingLeftToUpgrade(t *testing.T) {
    slices := []PaymentSlice{upBuy(5_400_000, 6, 0, 180)}
    for _, now := range []int{180, 200} {
        if _, err := QuoteUpgrade(TierPremium, TierFeatured, slices, upDay(180), upDay(now)); !errors.Is(err, ErrNothingToUpgrade) {
            t.Errorf("now at day %d: got %v, want ErrNothingToUpgrade", now, err)
        }
    }
}

func TestUpgradeQuote_NeedsPaymentHistory(t *testing.T) {
    if _, err := QuoteUpgrade(TierBasic, TierPremium, nil, upDay(180), upDay(90)); !errors.Is(err, ErrNoPaymentHistory) {
        t.Errorf("no slices: got %v, want ErrNoPaymentHistory", err)
    }
    ended := []PaymentSlice{upBuy(350_000, 1, 0, 10)}
    if _, err := QuoteUpgrade(TierBasic, TierPremium, ended, upDay(180), upDay(90)); !errors.Is(err, ErrNoPaymentHistory) {
        t.Errorf("only finished slices: got %v, want ErrNoPaymentHistory", err)
    }
}

func TestUpgradeQuote_IgnoresSlicesAlreadyUsedUp(t *testing.T) {
    slices := []PaymentSlice{upBuy(5_400_000, 6, -180, 0), upBuy(5_400_000, 6, 0, 180)}
    q := upQuote(t, TierPremium, TierFeatured, slices, 180, 90)
    upWant(t, q, 3_900_000, 2_700_000, 6_600_000)
}

func TestUpgradeQuote_AnUnknownPlanLengthCannotBePriced(t *testing.T) {
    slices := []PaymentSlice{upBuy(5_400_000, 5, 0, 180)}
    if _, err := QuoteUpgrade(TierPremium, TierFeatured, slices, upDay(180), upDay(90)); !errors.Is(err, ErrUpgradePriceInvalid) {
        t.Errorf("got %v, want ErrUpgradePriceInvalid", err)
    }
}

func TestUpgradeQuote_PartOfADayCountsAsADay(t *testing.T) {
    slices := []PaymentSlice{upBuy(1_000_000, 1, 0, 31)}
    q, err := QuoteUpgrade(TierPremium, TierFeatured, slices, upDay(31), upDay(29).Add(12*time.Hour))
    if err != nil {
        t.Fatal(err)
    }
    if q.RemainingDays != 2 {
        t.Errorf("36 hours left must read 2 days, got %d", q.RemainingDays)
    }
}