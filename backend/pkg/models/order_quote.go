package models

// PricingVersion names the fee schedule a quote was made with.
const PricingVersion = "2026-12"

type OrderQuoteRequest struct {
	Items []OrderInitializationItem `json:"items" binding:"required,min=1,dive"`
}

// Validate applies the same item rules as checkout (the contact fields are placeholders).
func (r *OrderQuoteRequest) Validate() error {
	probe := OrderInitializationRequest{Email: "quote@local", FirstName: "q", LastName: "q", Items: r.Items}
	return probe.Validate()
}

type OrderQuoteLine struct {
	TicketTierID        string `json:"ticketTierId"`
	EventID             string `json:"eventId"`
	EventTitle          string `json:"eventTitle"`
	TierName            string `json:"tierName"`
	Quantity            int32  `json:"quantity"`
	FeeBearer           string `json:"feeBearer"`
	UnitPriceKobo       int64  `json:"unitPriceKobo"`
	DisplayPriceKobo    int64  `json:"displayPriceKobo"`
	LineSubtotalKobo    int64  `json:"lineSubtotalKobo"`
	LineServiceFeeKobo  int64  `json:"lineServiceFeeKobo"`
	LineVATKobo         int64  `json:"lineVatKobo"`
	LineTotalKobo       int64  `json:"lineTotalKobo"`
	Purchasable         bool   `json:"purchasable"`
}

type OrderQuote struct {
	Currency        string           `json:"currency"`
	PricingVersion  string           `json:"pricingVersion"`
	RequiresPayment bool             `json:"requiresPayment"`
	Lines           []OrderQuoteLine `json:"lines"`
	SubtotalKobo    int64            `json:"subtotalKobo"`
	ServiceFeeKobo  int64            `json:"serviceFeeKobo"`
	VATKobo         int64            `json:"vatKobo"`
	OrderFeeKobo    int64            `json:"orderFeeKobo"`
	OrderVATKobo    int64            `json:"orderVatKobo"`
	TotalKobo       int64            `json:"totalKobo"`
}

// BuildOrderQuote lays out a priced order. Each line carries its percentage fee; the N100 and the VAT on the
// whole fee belong to the order, so they are reported once at order level.
func BuildOrderQuote(order *Order) OrderQuote {
	q := OrderQuote{Currency: "NGN", PricingVersion: PricingVersion, Lines: []OrderQuoteLine{}}
	var lineFees int64
	for _, item := range order.Items {
		ticketFee := TicketPercentFeeKobo(item.UnitPrice)
		fee := ticketFee * int64(item.Quantity)
		lineFees += fee
		q.Lines = append(q.Lines, OrderQuoteLine{
			TicketTierID: item.TicketTierID.String(), EventID: item.EventID.String(),
			EventTitle: item.EventTitle, TierName: item.TierName, Quantity: item.Quantity, FeeBearer: "buyer",
			UnitPriceKobo: item.UnitPrice, DisplayPriceKobo: item.UnitPrice + ticketFee,
			LineSubtotalKobo: item.Subtotal, LineServiceFeeKobo: fee, LineVATKobo: 0,
			LineTotalKobo: item.Subtotal + fee, Purchasable: true,
		})
	}
	q.SubtotalKobo = order.Subtotal
	q.ServiceFeeKobo = order.ServiceFee
	q.VATKobo = order.VATAmount
	q.OrderFeeKobo = order.ServiceFee - lineFees
	q.OrderVATKobo = order.VATAmount
	q.TotalKobo = order.FinalTotal
	q.RequiresPayment = order.FinalTotal > 0
	return q
}
