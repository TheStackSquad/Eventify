// backend/pkg/models/fee_schedule.go
//
// The owner's final fee schedule (December 2026), integer kobo only, no floats. See docs/PRICING-SPEC.md.
//
//   per ticket, by the ticket's UNIT price:  below N2,500: 10% | below N5,000: 8.5% | below N50,000: 6.5% | from N50,000: 4.5%
//   the percentage fee is capped at N15,000 per ticket, and rounded half up to the kobo per ticket
//   plus N100 ONCE per order that has at least one paid ticket (Paystack's flat fee, paid by the buyer)
//   VAT = 7.5% of the whole service fee (the N100 included), rounded half up
//
// This file only defines the calculation. It is not wired into order pricing yet, so nothing changes until
// pricing_service.go calls ComputeFeeSchedule.
package models

const (
	// FeeScheduleFlatFeeKobo is N100: Paystack's flat fee, passed to the buyer, once per order with a paid ticket.
	FeeScheduleFlatFeeKobo int64 = 10000
	// FeeScheduleTicketCapKobo is N15,000: the largest percentage fee on a single ticket, before VAT.
	FeeScheduleTicketCapKobo int64 = 1500000

	feeTierOneBelowKobo   int64 = 250000  // below N2,500
	feeTierTwoBelowKobo   int64 = 500000  // below N5,000
	feeTierThreeBelowKobo int64 = 5000000 // below N50,000
)

// FeeScheduleLine is one kind of ticket in an order: its unit price and how many are bought.
type FeeScheduleLine struct {
	UnitPriceKobo int64
	Quantity      int64
}

// FeeScheduleResult is the buyer-paid fee breakdown of an order.
type FeeScheduleResult struct {
	FlatFeeKobo    int64 // N100, or 0 when every ticket is free
	PercentFeeKobo int64 // sum over tickets of the tiered percentage fee
	ServiceFeeKobo int64 // flat + percent
	VATKobo        int64 // 7.5% of the service fee
	TotalFeesKobo  int64 // service fee + VAT
}

// feeHalfUp returns numerator/denominator rounded half up, for non-negative numbers.
func feeHalfUp(numerator, denominator int64) int64 {
	return (2*numerator + denominator) / (2 * denominator)
}

// TicketPercentFeeKobo is the percentage fee for ONE ticket of the given unit price (0 for a free ticket).
func TicketPercentFeeKobo(unitPriceKobo int64) int64 {
	if unitPriceKobo <= 0 {
		return 0
	}
	var fee int64
	switch {
	case unitPriceKobo < feeTierOneBelowKobo:
		fee = feeHalfUp(unitPriceKobo*1, 10) // 10%
	case unitPriceKobo < feeTierTwoBelowKobo:
		fee = feeHalfUp(unitPriceKobo*17, 200) // 8.5%
	case unitPriceKobo < feeTierThreeBelowKobo:
		fee = feeHalfUp(unitPriceKobo*13, 200) // 6.5%
	default:
		fee = feeHalfUp(unitPriceKobo*9, 200) // 4.5%
	}
	if fee > FeeScheduleTicketCapKobo {
		return FeeScheduleTicketCapKobo
	}
	return fee
}

// ComputeFeeSchedule prices the fees of a whole order. Lines with a price or quantity of zero or less are ignored.
func ComputeFeeSchedule(lines []FeeScheduleLine) FeeScheduleResult {
	var percent int64
	anyPaid := false
	for _, line := range lines {
		if line.UnitPriceKobo <= 0 || line.Quantity <= 0 {
			continue
		}
		anyPaid = true
		percent += TicketPercentFeeKobo(line.UnitPriceKobo) * line.Quantity
	}
	var flat int64
	if anyPaid {
		flat = FeeScheduleFlatFeeKobo
	}
	service := flat + percent
	vat := feeHalfUp(service*3, 40) // 7.5%
	return FeeScheduleResult{
		FlatFeeKobo:    flat,
		PercentFeeKobo: percent,
		ServiceFeeKobo: service,
		VATKobo:        vat,
		TotalFeesKobo:  service + vat,
	}
}
