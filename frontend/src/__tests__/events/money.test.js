// frontend/src/__tests__/events/money.test.js
import {
  parseNairaToKobo,
  koboToInputString,
  formatKobo,
  moneyErrorMessage,
} from "@/utils/money";

describe("parseNairaToKobo", () => {
  it("converts typed naira to integer kobo with string math", () => {
    expect(parseNairaToKobo("7500")).toEqual({
      ok: true,
      kobo: 750000,
      error: null,
    });
    expect(parseNairaToKobo("7,500.5").kobo).toBe(750050);
    expect(parseNairaToKobo("₦ 2,500").kobo).toBe(250000);
    expect(parseNairaToKobo("0").kobo).toBe(0);
    expect(parseNairaToKobo("0.01").kobo).toBe(1);
  });

  it("never loses a kobo to float error (19.99 * 100 === 1998.9999999999998)", () => {
    expect(Math.trunc(19.99 * 100)).toBe(1998); // the bug this helper avoids
    expect(parseNairaToKobo("19.99").kobo).toBe(1999);
    expect(parseNairaToKobo(19.99).kobo).toBe(1999);
    expect(parseNairaToKobo("1.15").kobo).toBe(115);
    expect(parseNairaToKobo("0.29").kobo).toBe(29);
  });

  it("rejects empty, negative, over-precise and malformed input", () => {
    expect(parseNairaToKobo("").error).toBe("EMPTY");
    expect(parseNairaToKobo("   ").error).toBe("EMPTY");
    expect(parseNairaToKobo(null).error).toBe("EMPTY");
    expect(parseNairaToKobo(undefined).error).toBe("EMPTY");
    expect(parseNairaToKobo("-5").error).toBe("NEGATIVE");
    expect(parseNairaToKobo("12.345").error).toBe("TOO_MANY_DECIMALS");
    expect(parseNairaToKobo("abc").error).toBe("INVALID");
    expect(parseNairaToKobo("1e3").error).toBe("INVALID");
    expect(parseNairaToKobo("12.").error).toBe("INVALID");
    expect(parseNairaToKobo(NaN).error).toBe("EMPTY");
    expect(parseNairaToKobo(Infinity).error).toBe("EMPTY");
  });

  it("always returns ok:false with kobo:null on failure", () => {
    const r = parseNairaToKobo("nope");
    expect(r.ok).toBe(false);
    expect(r.kobo).toBeNull();
  });
});

describe("koboToInputString", () => {
  it("round-trips with parseNairaToKobo", () => {
    ["0", "1", "7500", "7500.50", "19.99", "0.05"].forEach((s) => {
      expect(koboToInputString(parseNairaToKobo(s).kobo)).toBe(s);
    });
  });
  it("returns an empty string for non-kobo input", () => {
    expect(koboToInputString(-1)).toBe("");
    expect(koboToInputString(1.5)).toBe("");
    expect(koboToInputString(null)).toBe("");
  });
});

describe("formatKobo", () => {
  it("formats whole naira without decimals and fractions with two", () => {
    expect(formatKobo(750000)).toBe("₦7,500");
    expect(formatKobo(750050)).toBe("₦7,500.50");
    expect(formatKobo(1999)).toBe("₦19.99");
    expect(formatKobo(10000)).toBe("₦100");
  });
  it("shows Free for zero and a dash for invalid values", () => {
    expect(formatKobo(0)).toBe("Free");
    expect(formatKobo(0, { freeLabel: "FREE" })).toBe("FREE");
    expect(formatKobo(-5)).toBe("—");
    expect(formatKobo(1.5)).toBe("—");
    expect(formatKobo("100")).toBe("—");
  });
});

describe("moneyErrorMessage", () => {
  it("has a plain-language message for every error code", () => {
    ["EMPTY", "NEGATIVE", "TOO_MANY_DECIMALS", "INVALID"].forEach((code) => {
      expect(moneyErrorMessage(code).length).toBeGreaterThan(10);
    });
  });
});
