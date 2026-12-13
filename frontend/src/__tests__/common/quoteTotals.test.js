// frontend/src/__tests__/common/quoteTotals.test.js

import {
  EMPTY_TOTALS,
  QuoteIntegrityError,
  quoteErrorMessage,
  quoteToCartTotals,
  toQuoteItems,
} from "@/utils/quote";
import {
  PRICING_VECTORS,
  buildLine,
  buildQuote,
} from "@/__fixtures__/pricingVectors";

const V5000 = PRICING_VECTORS.find((v) => v.naira === 5000);
const cart = [
  {
    cartId: "c1",
    eventId: "e1",
    tierId: "t1",
    quantity: 2,
    price: 5000,
    eventTitle: "Lagos Fest",
    tierName: "Regular",
  },
];
const quoteFor = (lines) => buildQuote(lines).data;

describe("toQuoteItems", () => {
  it("sends only what the server needs to price the cart", () => {
    expect(toQuoteItems(cart)).toEqual([
      { eventId: "e1", ticketTierId: "t1", quantity: 2 },
    ]);
  });

  it("defaults a missing or zero quantity to 1, and no cart to no lines", () => {
    expect(toQuoteItems([{ eventId: "e", tierId: "t" }])[0].quantity).toBe(1);
    expect(
      toQuoteItems([{ eventId: "e", tierId: "t", quantity: 0 }])[0].quantity,
    ).toBe(1);
    expect(toQuoteItems(undefined)).toEqual([]);
  });
});

describe("quoteErrorMessage", () => {
  it.each([
    ["SOLD_OUT", 409, /sold out/],
    ["TICKET_UNAVAILABLE", 404, /no longer available/],
    ["INVALID_ORDER", 400, /not valid/],
    ["ORDER_TOTAL_TOO_LARGE", 400, /maximum/],
    ["RATE_LIMITED", 429, /Too many requests/],
  ])("%s", (code, status, text) => {
    expect(quoteErrorMessage({ response: { status, data: { code } } })).toMatch(
      text,
    );
  });

  it("falls back on the HTTP status when there is no code", () => {
    expect(quoteErrorMessage({ response: { status: 429, data: {} } })).toMatch(
      /Too many requests/,
    );
    expect(quoteErrorMessage({ response: { status: 409, data: {} } })).toMatch(
      /sold out/,
    );
  });

  it("says so when the server cannot be reached, and gives a generic message otherwise", () => {
    expect(quoteErrorMessage(new Error("Network Error"))).toMatch(
      /reach the server/,
    );
    expect(quoteErrorMessage({ response: { status: 500, data: {} } })).toMatch(
      /couldn't price/,
    );
  });

  it("explains a quote that did not add up without showing its reason", () => {
    expect(
      quoteErrorMessage(new QuoteIntegrityError("the total is wrong")),
    ).toMatch(/confirm your total/);
  });
});

describe("quoteToCartTotals", () => {
  const totals = quoteToCartTotals(
    quoteFor([buildLine(V5000, 2, { ticketTierId: "t1", eventId: "e1" })]),
    cart,
  );

  it("turns kobo into the naira numbers the pages read", () => {
    expect(totals).toMatchObject({
      subtotal: 10000,
      serviceFee: 850,
      vat: 63.76,
      totalFees: 913.76,
      finalTotal: 10913.76,
      finalTotalKobo: 1091376,
      itemCount: 2,
      requiresPayment: true,
      hasCalculationError: false,
      hasUnavailable: false,
    });
  });

  it("joins each line to its cart item by tier and keeps the cart id", () => {
    expect(totals.itemsBreakdown[0]).toMatchObject({
      cartId: "c1",
      eventTitle: "Lagos Fest",
      pricePerTicket: 5000,
      buyerPricePerTicket: 5456.88,
      quantity: 2,
      subtotal: 10000,
      tier: null,
    });
  });

  it("copes with a line whose tier is not in the cart", () => {
    const result = quoteToCartTotals(
      quoteFor([buildLine(V5000, 1, { ticketTierId: "elsewhere" })]),
      cart,
    );
    expect(result.itemsBreakdown[0].cartId).toBeUndefined();
    expect(result.finalTotalKobo).toBe(V5000.buyerPaysKobo);
  });

  it("flags a line that cannot be bought, and treats a missing flag as buyable", () => {
    const blocked = quoteToCartTotals(
      quoteFor([buildLine(V5000, 1, { purchasable: false })]),
      cart,
    );
    expect(blocked.hasUnavailable).toBe(true);
    const line = buildLine(V5000, 1);
    delete line.purchasable;
    expect(quoteToCartTotals(quoteFor([line]), cart).hasUnavailable).toBe(
      false,
    );
  });

  it("a free-only cart needs no payment", () => {
    const free = buildLine(V5000, 3, {
      unitPriceKobo: 0,
      displayPriceKobo: 0,
      lineSubtotalKobo: 0,
      lineServiceFeeKobo: 0,
      lineVatKobo: 0,
      lineTotalKobo: 0,
    });
    const result = quoteToCartTotals(quoteFor([free]), cart);
    expect(result.requiresPayment).toBe(false);
    expect(result.finalTotalKobo).toBe(0);
  });

  it("an empty answer is all zeros and cannot be changed by a caller", () => {
    expect(EMPTY_TOTALS.finalTotalKobo).toBe(0);
    expect(Object.isFrozen(EMPTY_TOTALS)).toBe(true);
  });
});