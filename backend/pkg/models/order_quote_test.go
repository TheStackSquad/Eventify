package models

import "testing"

func TestBuildOrderQuote_TotalsAddUp(t *testing.T) {
	order := &Order{Items: []OrderItem{{Quantity: 2, UnitPrice: 500000, Subtotal: 1000000}}}
	fees := ComputeFeeSchedule([]FeeScheduleLine{{UnitPriceKobo: 500000, Quantity: 2}})
	order.Subtotal, order.ServiceFee, order.VATAmount = 1000000, fees.ServiceFeeKobo, fees.VATKobo
	order.FinalTotal = order.Subtotal + fees.TotalFeesKobo
	q := BuildOrderQuote(order)
	if q.TotalKobo != 1080625 || q.OrderFeeKobo != 10000 || q.Lines[0].DisplayPriceKobo != 532500 {
		t.Fatalf("unexpected quote: %+v", q)
	}
	if q.Lines[0].LineTotalKobo+q.OrderFeeKobo+q.OrderVATKobo != q.TotalKobo {
		t.Fatalf("lines plus order fees do not equal the total: %+v", q)
	}
}
