// frontend/src/__tests__/common/currency.test.js

import {
  nairaToKobo,
  koboToNaira,
  getNairaValue,
  calculateServiceFee,
  calculatePaystackFee,
  calculateOrderTotals,
  calculateVAT,
  getFeeTier,
  getPriceRange,
  formatPriceDetailed,
  formatPriceCompact,
  formatCurrency,
  formatNumber,
  formatPrice,
  TIER_THRESHOLD,
} from "@/utils/currency";

let warn;
beforeEach(() => {
  warn = jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe("kobo and naira", () => {
  it.each([
    [150, 15000],
    [19.99, 1999],
    ["250", 25000],
    [0, 0],
  ])("nairaToKobo(%p) is %p", (naira, kobo) => {
    expect(nairaToKobo(naira)).toBe(kobo);
  });

  it.each([["abc"], [undefined]])(
    "nairaToKobo(%p) warns and returns 0",
    (value) => {
      expect(nairaToKobo(value)).toBe(0);
      expect(warn).toHaveBeenCalled();
    },
  );

  it("converts kobo to naira", () => {
    expect(koboToNaira(150000)).toBe(1500);
    expect(koboToNaira("2500")).toBe(25);
    expect(koboToNaira(0)).toBe(0);
    expect(Number.isNaN(koboToNaira("x"))).toBe(true);
    expect(getNairaValue(5000)).toBe(50);
  });
});

describe("calculateServiceFee", () => {
  it("charges 10% (VAT included) up to and including the threshold", () => {
    expect(calculateServiceFee(1000)).toEqual({
      serviceFee: 100,
      vat: 0,
      totalFee: 100,
      tier: "small",
    });
    expect(calculateServiceFee(TIER_THRESHOLD)).toEqual({
      serviceFee: 500,
      vat: 0,
      totalFee: 500,
      tier: "small",
    });
  });

  it("charges 7% + ₦50, plus VAT on that fee, above the threshold", () => {
    expect(calculateServiceFee(5001)).toEqual({
      serviceFee: 400,
      vat: 30,
      totalFee: 430,
      tier: "premium",
    });
    expect(calculateServiceFee(10000)).toEqual({
      serviceFee: 750,
      vat: 56,
      totalFee: 806,
      tier: "premium",
    });
  });

  it("accepts a numeric string", () => {
    expect(calculateServiceFee("2000").serviceFee).toBe(200);
  });

  it.each([[0], [-100], ["abc"], [NaN], [undefined], [null]])(
    "returns no fee for %p",
    (price) => {
      expect(calculateServiceFee(price)).toEqual({
        serviceFee: 0,
        vat: 0,
        totalFee: 0,
      });
    },
  );

  // F209: the fee falls as the price rises past the threshold. Remove .failing once pricing is fixed.
  it.failing(
    "[F209] the fee does not fall when the price rises past the threshold",
    () => {
      expect(calculateServiceFee(5001).totalFee).toBeGreaterThanOrEqual(
        calculateServiceFee(5000).totalFee,
      );
    },
  );
});

describe("calculatePaystackFee", () => {
  it.each([
    [1000, 115],
    [3000, 145],
    [10000, 250],
  ])("on %p the fee is %p", (amount, fee) => {
    expect(calculatePaystackFee(amount)).toBe(fee);
  });

  it.each([[0], [-5], ["abc"]])("is 0 for %p", (amount) => {
    expect(calculatePaystackFee(amount)).toBe(0);
  });
});

describe("calculateVAT", () => {
  it.each([
    [400, 30],
    [1000, 75],
    [0, 0],
  ])("VAT on %p is %p", (fee, vat) => {
    expect(calculateVAT(fee)).toBe(vat);
  });
});

describe("calculateOrderTotals", () => {
  it("totals a small-tier order", () => {
    expect(calculateOrderTotals(1000, 2)).toMatchObject({
      ticketPrice: 1000,
      quantity: 2,
      subtotal: 2000,
      serviceFee: 200,
      vat: 0,
      totalFees: 200,
      finalTotal: 2200,
      paystackFee: 133,
      appProfit: 67,
      tier: "small",
      subtotalKobo: 200000,
      finalTotalKobo: 220000,
    });
  });

  it("totals a premium-tier order", () => {
    expect(calculateOrderTotals(10000, 3)).toMatchObject({
      subtotal: 30000,
      serviceFee: 2250,
      vat: 168,
      totalFees: 2418,
      finalTotal: 32418,
      paystackFee: 586,
      appProfit: 1832,
      tier: "premium",
      subtotalKobo: 3000000,
      finalTotalKobo: 3241800,
    });
  });

  it("defaults the quantity to 1", () => {
    expect(calculateOrderTotals(1000)).toMatchObject({
      quantity: 1,
      subtotal: 1000,
      totalFees: 100,
      finalTotal: 1100,
    });
  });

  it.each([
    [0, 1],
    [1000, 0],
    ["x", 1],
    [1000, "y"],
    [-5, 1],
  ])("returns the empty order for (%p, %p)", (price, qty) => {
    expect(calculateOrderTotals(price, qty)).toEqual({
      ticketPrice: 0,
      quantity: 0,
      subtotal: 0,
      serviceFee: 0,
      vat: 0,
      totalFees: 0,
      finalTotal: 0,
      paystackFee: 0,
      appProfit: 0,
      tier: "unknown",
    });
  });

  it("always adds up, for every price band and quantity", () => {
    [100, 999, 5000, 5001, 7500, 25000, 100000].forEach((price) => {
      [1, 3].forEach((qty) => {
        const t = calculateOrderTotals(price, qty);
        expect(t.finalTotal).toBe(t.subtotal + t.totalFees);
        expect(t.totalFees).toBe(t.serviceFee + t.vat);
        expect(t.appProfit).toBe(t.totalFees - t.paystackFee);
      });
    });
  });
});

describe("getFeeTier", () => {
  it("names the tier", () => {
    expect(getFeeTier(1000)).toBe("10% service fee (includes VAT)");
    expect(getFeeTier(TIER_THRESHOLD)).toBe("10% service fee (includes VAT)");
    expect(getFeeTier(5001)).toBe("7% + ₦50 service fee + VAT");
  });

  it.each([[0], [-1], ["x"]])("calls %p invalid", (price) => {
    expect(getFeeTier(price)).toBe("Invalid price");
  });
});

describe("formatPriceDetailed (kobo in)", () => {
  it.each([
    [15000, "₦150.00"],
    [150000, "₦1,500.00"],
    [45000000, "₦450,000.00"],
    ["15000", "₦150.00"],
  ])("%p becomes %p", (kobo, text) =>
    expect(formatPriceDetailed(kobo)).toBe(text),
  );

  it("says FREE for zero and Price TBD for anything unusable", () => {
    expect(formatPriceDetailed(0)).toBe("FREE");
    [null, undefined, "", -5, "abc", NaN].forEach((v) =>
      expect(formatPriceDetailed(v)).toBe("Price TBD"),
    );
  });
});

describe("formatPriceCompact (kobo in)", () => {
  it.each([
    [100000, "₦1K"],
    [150000, "₦1.5K"],
    [20000000, "₦200K"],
    [95000000, "₦950K"],
    [99995000, "₦1M"],
    [100000000, "₦1M"],
    [50000, "₦500"],
    [12345, "₦123.45"],
  ])("%p becomes %p", (kobo, text) =>
    expect(formatPriceCompact(kobo)).toBe(text),
  );

  it("returns null when there is no usable price", () => {
    [null, undefined, "", 0, -1, "abc"].forEach((v) =>
      expect(formatPriceCompact(v)).toBeNull(),
    );
  });
});

describe("formatCurrency (naira in)", () => {
  it.each([
    [1500, "₦1,500.00"],
    [0, "₦0.00"],
    ["2500.5", "₦2,500.50"],
  ])("%p becomes %p", (naira, text) => {
    expect(formatCurrency(naira)).toBe(text);
  });

  it.each([[-5], ["abc"], [null], [undefined]])(
    "warns and shows ₦0.00 for %p",
    (value) => {
      expect(formatCurrency(value)).toBe("₦0.00");
      expect(warn).toHaveBeenCalled();
    },
  );
});

describe("formatNumber (counts)", () => {
  it.each([
    [0, "0"],
    [42, "42"],
    [12.3456, "12.35"],
    [1500, "1.5K"],
    [999999, "1M"],
    [1000000, "1M"],
    [1234567, "1.2M"],
    [2500000000, "2.5B"],
    [999960000000, "1000B"],
    [-1500, "-1.5K"],
    [null, "0"],
    ["abc", "0"],
  ])("%p becomes %p", (n, text) => expect(formatNumber(n)).toBe(text));
});

describe("formatPrice (kobo in, compact)", () => {
  it.each([
    [150000, "₦1.5K"],
    [100000, "₦1K"],
    [250000000, "₦2.5M"],
    [50000, "₦500"],
    [100000000, "₦1M"],
    [1000000000, "₦10M"],
  ])("%p becomes %p", (kobo, text) => expect(formatPrice(kobo)).toBe(text));

  it("says FREE for 0 and ₦0 when there is no value", () => {
    expect(formatPrice(0)).toBe("FREE");
    [undefined, null, ""].forEach((v) => expect(formatPrice(v)).toBe("₦0"));
  });
});

describe("getPriceRange", () => {
  const TBD = { min: null, max: null, formatted: "Price TBD" };

  it("is Price TBD without usable tickets", () => {
    [undefined, null, "x", [], [{ price_kobo: "abc" }], [null]].forEach((v) =>
      expect(getPriceRange(v)).toEqual(TBD),
    );
  });

  it("shows one price when min and max are equal", () => {
    expect(getPriceRange([{ price_kobo: 150000 }])).toEqual({
      min: 1500,
      max: 1500,
      formatted: "₦1.5K",
    });
  });

  it("shows a range", () => {
    expect(
      getPriceRange([{ price_kobo: 500000 }, { price_kobo: 100000 }]),
    ).toEqual({
      min: 1000,
      max: 5000,
      formatted: "₦1K - ₦5K",
    });
  });

  it("shows FREE when every tier is free, and FREE - price when mixed", () => {
    expect(
      getPriceRange([{ price_kobo: 0 }, { price_kobo: 0 }]).formatted,
    ).toBe("FREE");
    expect(
      getPriceRange([{ price_kobo: 0 }, { price_kobo: 200000 }]).formatted,
    ).toBe("FREE - ₦2K");
  });

  it("ignores tiers without a numeric price", () => {
    expect(
      getPriceRange([null, { price_kobo: "abc" }, { price_kobo: 100000 }])
        .formatted,
    ).toBe("₦1K");
  });
});