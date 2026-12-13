// frontend/src/__tests__/common/quote.test.js

import { parseQuote } from "@/utils/quote";
import { PRICING_VECTORS } from "@/__fixtures__/pricingVectors";

const line = (v, quantity, over = {}) => ({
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

const quoteOf = (lines, over = {}) => {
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

const clone = (value) => JSON.parse(JSON.stringify(value));
const V5000 = PRICING_VECTORS.find((v) => v.naira === 5000);

// An independent integer check of the agreed rule. It verifies the TEST DATA only; the app has no fee code.
const bandBps = (priceKobo) =>
  priceKobo < 250000
    ? 1000
    : priceKobo < 500000
      ? 850
      : priceKobo < 5000000
        ? 650
        : 450;
const halfUp = (numerator, denominator) =>
  Math.floor((2 * numerator + denominator) / (2 * denominator));

describe("the agreed pricing vectors", () => {
  PRICING_VECTORS.forEach((v) => {
    it(`₦${v.naira} follows the agreed rule`, () => {
      const service = Math.min(
        10000 + halfUp(v.priceKobo * bandBps(v.priceKobo), 10000),
        1500000,
      );
      expect(v.serviceFeeKobo).toBe(service);
      expect(v.vatKobo).toBe(halfUp(service * 75, 1000));
      expect(v.totalFeeKobo).toBe(v.serviceFeeKobo + v.vatKobo);
      expect(v.buyerPaysKobo).toBe(v.priceKobo + v.totalFeeKobo);
    });
  });

  it("the buyer's total falls only at the three agreed step-down edges", () => {
    const sorted = [...PRICING_VECTORS].sort((a, b) => a.naira - b.naira);
    const drops = [];
    for (let i = 0; i < sorted.length - 1; i += 1) {
      if (sorted[i + 1].buyerPaysKobo < sorted[i].buyerPaysKobo)
        drops.push([sorted[i].naira, sorted[i + 1].naira]);
    }
    expect(drops).toEqual([
      [2499, 2500],
      [4999, 5000],
      [49999, 50000],
    ]);
  });
});

describe("parseQuote accepts what the server's own arithmetic supports", () => {
  PRICING_VECTORS.forEach((v) => {
    [1, 3, 10].forEach((quantity) => {
      it(`₦${v.naira} x ${quantity}`, () => {
        const result = parseQuote(quoteOf([line(v, quantity)]));
        expect(result.ok).toBe(true);
        expect(result.quote.totalKobo).toBe(v.buyerPaysKobo * quantity);
      });
    });
  });

  it("a cart across events with different fee bearers, plus a free ticket", () => {
    const organizerPays = line(V5000, 2, {
      feeBearer: "organizer",
      displayPriceKobo: V5000.priceKobo,
      lineServiceFeeKobo: 0,
      lineVatKobo: 0,
      lineTotalKobo: V5000.priceKobo * 2,
    });
    const free = line(V5000, 4, {
      ticketTierId: "tier-free",
      unitPriceKobo: 0,
      displayPriceKobo: 0,
      lineSubtotalKobo: 0,
      lineServiceFeeKobo: 0,
      lineVatKobo: 0,
      lineTotalKobo: 0,
    });
    expect(
      parseQuote(quoteOf([line(PRICING_VECTORS[0], 1), organizerPays, free]))
        .ok,
    ).toBe(true);
  });

  it("a free-only cart needs no payment", () => {
    const free = line(V5000, 2, {
      unitPriceKobo: 0,
      displayPriceKobo: 0,
      lineSubtotalKobo: 0,
      lineServiceFeeKobo: 0,
      lineVatKobo: 0,
      lineTotalKobo: 0,
    });
    const result = parseQuote(quoteOf([free]));
    expect(result.ok).toBe(true);
    expect(result.quote.requiresPayment).toBe(false);
  });
});

describe("parseQuote refuses an answer that does not add up", () => {
  const base = () => quoteOf([line(V5000, 2)]);
  const cases = [
    [
      "a status that is not success",
      (q) => {
        q.status = "error";
      },
      /not a success/,
    ],
    [
      "no data",
      (q) => {
        delete q.data;
      },
      /not a success/,
    ],
    [
      "another currency",
      (q) => {
        q.data.currency = "USD";
      },
      /naira/,
    ],
    [
      "no pricing version",
      (q) => {
        delete q.data.pricingVersion;
      },
      /pricing version/,
    ],
    [
      "no lines",
      (q) => {
        q.data.lines = [];
      },
      /no lines/,
    ],
    [
      "fractional kobo",
      (q) => {
        q.data.lines[0].unitPriceKobo = 1.5;
      },
      /whole number/,
    ],
    [
      "kobo as text",
      (q) => {
        q.data.lines[0].displayPriceKobo = "545688";
      },
      /whole number/,
    ],
    [
      "negative kobo",
      (q) => {
        q.data.lines[0].lineVatKobo = -1;
      },
      /whole number/,
    ],
    [
      "an unsafe integer",
      (q) => {
        q.data.lines[0].lineTotalKobo = 2 ** 60;
      },
      /whole number/,
    ],
    [
      "a zero quantity",
      (q) => {
        q.data.lines[0].quantity = 0;
      },
      /quantity/,
    ],
    [
      "an unknown fee bearer",
      (q) => {
        q.data.lines[0].feeBearer = "nobody";
      },
      /fee bearer/,
    ],
    [
      "a subtotal that is off by one",
      (q) => {
        q.data.lines[0].lineSubtotalKobo += 1;
      },
      /subtotal is not quantity times price/,
    ],
    [
      "a line total that is off by one",
      (q) => {
        q.data.lines[0].lineTotalKobo += 1;
      },
      /subtotal plus fee plus VAT/,
    ],
    [
      "a displayed price that is off by one",
      (q) => {
        q.data.lines[0].displayPriceKobo += 1;
      },
      /displayed price/,
    ],
    [
      "an order total that is off by one",
      (q) => {
        q.data.totalKobo += 1;
      },
      /totalKobo does not match/,
    ],
    [
      "a fee total that is off by one",
      (q) => {
        q.data.serviceFeeKobo += 1;
      },
      /serviceFeeKobo does not match/,
    ],
    [
      "requiresPayment that disagrees with the total",
      (q) => {
        q.data.requiresPayment = false;
      },
      /requiresPayment/,
    ],
    [
      "a free ticket that carries a fee",
      (q) => {
        const l = q.data.lines[0];
        Object.assign(l, {
          quantity: 1,
          unitPriceKobo: 0,
          lineSubtotalKobo: 0,
          lineServiceFeeKobo: 100,
          lineVatKobo: 0,
          lineTotalKobo: 100,
          displayPriceKobo: 100,
        });
        Object.assign(q.data, {
          subtotalKobo: 0,
          serviceFeeKobo: 100,
          vatKobo: 0,
          totalKobo: 100,
        });
      },
      /free ticket/,
    ],
    [
      "an organizer-paid line that charges the buyer a fee",
      (q) => {
        q.data.lines[0].feeBearer = "organizer";
      },
      /organizer pays/,
    ],
  ];

  it.each(cases)("%s", (_label, tamper, reason) => {
    const quote = clone(base());
    tamper(quote);
    const result = parseQuote(quote);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(reason);
  });

  it.each([[null], [undefined], ["text"], [42], [{}]])(
    "%p is not a quote",
    (value) => {
      expect(parseQuote(value).ok).toBe(false);
    },
  );
});
