// frontend/src/__fixtures__/pricingVectors.js

// frontend/src/__fixtures__/pricingVectors.js
//
// The eleven golden pricing vectors agreed with the owner (2026-12-04), in kobo.
// They come from the pricing handover and are NOT computed by the app: the client never computes fees.
// The rule behind them: service fee = 10,000 + rate x price, VAT = 7.5% of the service fee, each
// rounded half up to a whole kobo, per ticket; the service fee is capped at 1,500,000 kobo.
export const PRICING_VECTORS = [
  {
    naira: 1000,
    priceKobo: 100000,
    serviceFeeKobo: 20000,
    vatKobo: 1500,
    totalFeeKobo: 21500,
    buyerPaysKobo: 121500,
  },
  {
    naira: 2499,
    priceKobo: 249900,
    serviceFeeKobo: 34990,
    vatKobo: 2624,
    totalFeeKobo: 37614,
    buyerPaysKobo: 287514,
  },
  {
    naira: 2500,
    priceKobo: 250000,
    serviceFeeKobo: 31250,
    vatKobo: 2344,
    totalFeeKobo: 33594,
    buyerPaysKobo: 283594,
  },
  {
    naira: 4999,
    priceKobo: 499900,
    serviceFeeKobo: 52492,
    vatKobo: 3937,
    totalFeeKobo: 56429,
    buyerPaysKobo: 556329,
  },
  {
    naira: 5000,
    priceKobo: 500000,
    serviceFeeKobo: 42500,
    vatKobo: 3188,
    totalFeeKobo: 45688,
    buyerPaysKobo: 545688,
  },
  {
    naira: 19999,
    priceKobo: 1999900,
    serviceFeeKobo: 139994,
    vatKobo: 10500,
    totalFeeKobo: 150494,
    buyerPaysKobo: 2150394,
  },
  {
    naira: 49999,
    priceKobo: 4999900,
    serviceFeeKobo: 334994,
    vatKobo: 25125,
    totalFeeKobo: 360119,
    buyerPaysKobo: 5360019,
  },
  {
    naira: 50000,
    priceKobo: 5000000,
    serviceFeeKobo: 235000,
    vatKobo: 17625,
    totalFeeKobo: 252625,
    buyerPaysKobo: 5252625,
  },
  {
    naira: 100000,
    priceKobo: 10000000,
    serviceFeeKobo: 460000,
    vatKobo: 34500,
    totalFeeKobo: 494500,
    buyerPaysKobo: 10494500,
  },
  {
    naira: 331112,
    priceKobo: 33111200,
    serviceFeeKobo: 1500000,
    vatKobo: 112500,
    totalFeeKobo: 1612500,
    buyerPaysKobo: 34723700,
  },
  {
    naira: 5000000,
    priceKobo: 500000000,
    serviceFeeKobo: 1500000,
    vatKobo: 112500,
    totalFeeKobo: 1612500,
    buyerPaysKobo: 501612500,
  },
];


// Builders for contract-shaped quote answers, used by tests.
export const buildLine = (v, quantity, over = {}) => ({
  ticketTierId: `tier-${v.naira}`,
  eventId: "event-1",
  eventTitle: "Lagos Fest",
  tierName: "Regular",
  quantity,
  feeBearer: "buyer",
  unitPriceKobo: v.priceKobo,
  displayPriceKobo: v.buyerPaysKobo,
  lineSubtotalKobo: v.priceKobo * quantity,
  lineServiceFeeKobo: v.serviceFeeKobo * quantity,
  lineVatKobo: v.vatKobo * quantity,
  lineTotalKobo: v.buyerPaysKobo * quantity,
  available: 100,
  purchasable: true,
  ...over,
});

export const buildQuote = (lines, over = {}) => {
  const sum = (key) => lines.reduce((total, l) => total + l[key], 0);
  return {
    status: "success",
    data: {
      currency: "NGN",
      pricingVersion: "2026-12",
      requiresPayment: sum("lineTotalKobo") > 0,
      lines,
      subtotalKobo: sum("lineSubtotalKobo"),
      serviceFeeKobo: sum("lineServiceFeeKobo"),
      vatKobo: sum("lineVatKobo"),
      totalKobo: sum("lineTotalKobo"),
      ...over,
    },
  };
};