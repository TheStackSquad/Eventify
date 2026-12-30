// backend/pkg/models/fee_schedule_test.go
package models

import "testing"

// The expected values were computed independently (decimal arithmetic with half-up rounding) and are in pricing-vectors.json.
func TestComputeFeeSchedule_Vectors(t *testing.T) {
	cases := []struct {
		name                                    string
		lines                                   []FeeScheduleLine
		flat, percent, service, vat, totalFees int64
	}{
		{"free only order, no fee at all", []FeeScheduleLine{{UnitPriceKobo: 0, Quantity: 5}}, 0, 0, 0, 0, 0},
		{"minimum paid price N100", []FeeScheduleLine{{UnitPriceKobo: 10000, Quantity: 1}}, 10000, 1000, 11000, 825, 11825},
		{"N1,000", []FeeScheduleLine{{UnitPriceKobo: 100000, Quantity: 1}}, 10000, 10000, 20000, 1500, 21500},
		{"N2,499.99 is still the 10% tier", []FeeScheduleLine{{UnitPriceKobo: 249999, Quantity: 1}}, 10000, 25000, 35000, 2625, 37625},
		{"N2,500 drops to the 8.5% tier", []FeeScheduleLine{{UnitPriceKobo: 250000, Quantity: 1}}, 10000, 21250, 31250, 2344, 33594},
		{"N4,999.99 is still 8.5%", []FeeScheduleLine{{UnitPriceKobo: 499999, Quantity: 1}}, 10000, 42500, 52500, 3938, 56438},
		{"N5,000 drops to the 6.5% tier", []FeeScheduleLine{{UnitPriceKobo: 500000, Quantity: 1}}, 10000, 32500, 42500, 3188, 45688},
		{"N49,999.99 is still 6.5%", []FeeScheduleLine{{UnitPriceKobo: 4999999, Quantity: 1}}, 10000, 325000, 335000, 25125, 360125},
		{"N50,000 drops to the 4.5% tier", []FeeScheduleLine{{UnitPriceKobo: 5000000, Quantity: 1}}, 10000, 225000, 235000, 17625, 252625},
		{"two N5,000 tickets: the N100 is charged once", []FeeScheduleLine{{UnitPriceKobo: 500000, Quantity: 2}}, 10000, 65000, 75000, 5625, 80625},
		{"three N5,000 tickets", []FeeScheduleLine{{UnitPriceKobo: 500000, Quantity: 3}}, 10000, 97500, 107500, 8063, 115563},
		{"cap boundary: N333,333.33 gives exactly the N15,000 cap", []FeeScheduleLine{{UnitPriceKobo: 33333333, Quantity: 1}}, 10000, 1500000, 1510000, 113250, 1623250},
		{"just above the cap boundary", []FeeScheduleLine{{UnitPriceKobo: 33333334, Quantity: 1}}, 10000, 1500000, 1510000, 113250, 1623250},
		{"N400,000 ticket is capped at N15,000", []FeeScheduleLine{{UnitPriceKobo: 40000000, Quantity: 1}}, 10000, 1500000, 1510000, 113250, 1623250},
		{"maximum price N5,000,000 is capped at N15,000", []FeeScheduleLine{{UnitPriceKobo: 500000000, Quantity: 1}}, 10000, 1500000, 1510000, 113250, 1623250},
		{"free tickets plus one paid ticket: the N100 applies", []FeeScheduleLine{{UnitPriceKobo: 0, Quantity: 2}, {UnitPriceKobo: 500000, Quantity: 1}}, 10000, 32500, 42500, 3188, 45688},
		{"N1,000 and N20,000 in one order", []FeeScheduleLine{{UnitPriceKobo: 100000, Quantity: 1}, {UnitPriceKobo: 2000000, Quantity: 1}}, 10000, 140000, 150000, 11250, 161250},
		{"30,000 tickets of N10,000", []FeeScheduleLine{{UnitPriceKobo: 1000000, Quantity: 30000}}, 10000, 1950000000, 1950010000, 146250750, 2096260750},
		{"half-up at the 10% tier (1000.5 becomes 1001)", []FeeScheduleLine{{UnitPriceKobo: 10005, Quantity: 1}}, 10000, 1001, 11001, 825, 11826},
		{"half-up at the 10% tier (1001.5 becomes 1002)", []FeeScheduleLine{{UnitPriceKobo: 10015, Quantity: 1}}, 10000, 1002, 11002, 825, 11827},
		{"half-up at the 8.5% tier (21258.5 becomes 21259)", []FeeScheduleLine{{UnitPriceKobo: 250100, Quantity: 1}}, 10000, 21259, 31259, 2344, 33603},
		{"half-up at the 6.5% tier (32506.5 becomes 32507)", []FeeScheduleLine{{UnitPriceKobo: 500100, Quantity: 1}}, 10000, 32507, 42507, 3188, 45695},
		{"half-up at the 4.5% tier (225004.5 becomes 225005)", []FeeScheduleLine{{UnitPriceKobo: 5000100, Quantity: 1}}, 10000, 225005, 235005, 17625, 252630},
		{"VAT half-up (3187.5 becomes 3188)", []FeeScheduleLine{{UnitPriceKobo: 500000, Quantity: 1}}, 10000, 32500, 42500, 3188, 45688},
		{"zero quantity lines are ignored", []FeeScheduleLine{{UnitPriceKobo: 500000, Quantity: 0}, {UnitPriceKobo: 100000, Quantity: 1}}, 10000, 10000, 20000, 1500, 21500},
		{"empty order", []FeeScheduleLine{}, 0, 0, 0, 0, 0},
	}
	for _, c := range cases {
		got := ComputeFeeSchedule(c.lines)
		if got.FlatFeeKobo != c.flat || got.PercentFeeKobo != c.percent || got.ServiceFeeKobo != c.service ||
			got.VATKobo != c.vat || got.TotalFeesKobo != c.totalFees {
			t.Errorf("%s: got flat=%d percent=%d service=%d vat=%d total=%d, want flat=%d percent=%d service=%d vat=%d total=%d",
				c.name, got.FlatFeeKobo, got.PercentFeeKobo, got.ServiceFeeKobo, got.VATKobo, got.TotalFeesKobo,
				c.flat, c.percent, c.service, c.vat, c.totalFees)
		}
	}
}

func TestTicketPercentFeeKobo_Tiers(t *testing.T) {
	cases := []struct{ price, want int64 }{
		{0, 0}, {-5, 0}, {10000, 1000}, {249999, 25000}, {250000, 21250}, {499999, 42500}, {500000, 32500},
		{4999999, 325000}, {5000000, 225000}, {33333333, 1500000}, {500000000, 1500000},
	}
	for _, c := range cases {
		if got := TicketPercentFeeKobo(c.price); got != c.want {
			t.Errorf("TicketPercentFeeKobo(%d) = %d, want %d", c.price, got, c.want)
		}
	}
}

// The schedule has step-down edges on purpose (the owner's decision): a slightly dearer ticket can cost the buyer less.
// This test documents the edges so nobody "fixes" them by accident.
func TestComputeFeeSchedule_StepDownEdgesAreIntentional(t *testing.T) {
	total := func(price int64) int64 {
		return price + ComputeFeeSchedule([]FeeScheduleLine{{UnitPriceKobo: price, Quantity: 1}}).TotalFeesKobo
	}
	for _, edge := range []int64{250000, 500000, 5000000} {
		if total(edge) >= total(edge-1) {
			t.Errorf("expected the ticket at %d kobo to cost the buyer less than the one at %d kobo", edge, edge-1)
		}
	}
}
