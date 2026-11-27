// src/utils/money.js

// frontend/src/utils/money.js
//
// Kobo-safe money helpers for the event/ticket forms.
// RULES: the wire carries integer kobo only. Never do `Number(naira) * 100`
// (19.99 * 100 === 1998.9999999999998). The typed naira string is converted
// with string/integer math, so what the organizer types is what is stored.
// This file is new and does not replace utils/currency.js.

const NAIRA_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;

/**
 * Parse what a person typed (or a number) as naira into integer kobo.
 * "7500" -> 750000 | "7,500.5" -> 750050 | "19.99" -> 1999 | 19.99 -> 1999
 * Returns { ok, kobo, error } where error is one of
 * EMPTY | NEGATIVE | TOO_MANY_DECIMALS | INVALID.
 */
export function parseNairaToKobo(input) {
  if (input === null || input === undefined) {
    return { ok: false, kobo: null, error: "EMPTY" };
  }
  let text;
  if (typeof input === "number") {
    text = Number.isFinite(input) ? String(input) : "";
  } else {
    text = String(input);
  }
  text = text.trim().replace(/^₦\s*/, "").replace(/,/g, "");

  if (text === "") return { ok: false, kobo: null, error: "EMPTY" };
  if (/e/i.test(text)) return { ok: false, kobo: null, error: "INVALID" };
  if (text.startsWith("-")) return { ok: false, kobo: null, error: "NEGATIVE" };
  if (!NAIRA_PATTERN.test(text)) {
    const tooManyDecimals = /^\d+\.\d{3,}$/.test(text);
    return {
      ok: false,
      kobo: null,
      error: tooManyDecimals ? "TOO_MANY_DECIMALS" : "INVALID",
    };
  }
  const [whole, fraction = ""] = text.split(".");
  const kobo = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
  return { ok: true, kobo, error: null };
}

/** Integer kobo -> the plain string to show in a price input. 750000 -> "7500", 750050 -> "7500.50" */
export function koboToInputString(kobo) {
  if (!Number.isInteger(kobo) || kobo < 0) return "";
  const whole = Math.floor(kobo / 100);
  const fraction = kobo % 100;
  return fraction === 0
    ? String(whole)
    : `${whole}.${String(fraction).padStart(2, "0")}`;
}

/** Integer kobo -> display text. 750000 -> "₦7,500", 750050 -> "₦7,500.50", 0 -> "Free" */
export function formatKobo(kobo, { freeLabel = "Free" } = {}) {
  if (!Number.isInteger(kobo) || kobo < 0) return "—";
  if (kobo === 0) return freeLabel;
  const whole = Math.floor(kobo / 100);
  const fraction = kobo % 100;
  const wholeText = whole.toLocaleString("en-NG");
  return fraction === 0
    ? `₦${wholeText}`
    : `₦${wholeText}.${String(fraction).padStart(2, "0")}`;
}

/** Human message for a parse error, written for the person typing. */
export function moneyErrorMessage(code) {
  switch (code) {
    case "EMPTY":
      return "Enter a price, or tick Free.";
    case "NEGATIVE":
      return "A price cannot be negative.";
    case "TOO_MANY_DECIMALS":
      return "Use at most 2 decimal places (for example 2500.50).";
    default:
      return "Enter the price as a number, for example 2500.";
  }
}
