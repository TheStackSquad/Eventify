// frontend/src/utils/quote.js

// frontend/src/utils/quote.js
//
// Checks an answer from POST /api/orders/quote before the UI shows it.
// The client never computes fees: the server's numbers are the numbers. This file only refuses an
// answer whose own figures do not add up (a server bug, a stale cache, a proxy that altered a body),
// because a buyer must never see a total that is not the sum of its lines.
// It adds and multiplies whole kobo; it never applies a rate.

const isKobo = (n) => Number.isSafeInteger(n) && n >= 0;

const LINE_FIELDS = [
  "unitPriceKobo",
  "displayPriceKobo",
  "lineSubtotalKobo",
  "lineServiceFeeKobo",
  "lineVatKobo",
  "lineTotalKobo",
];
const TOTAL_FIELDS = ["subtotalKobo", "serviceFeeKobo", "vatKobo", "totalKobo"];
const LINE_TO_TOTAL = {
  lineSubtotalKobo: "subtotalKobo",
  lineServiceFeeKobo: "serviceFeeKobo",
  lineVatKobo: "vatKobo",
  lineTotalKobo: "totalKobo",
};

const bad = (reason) => ({ ok: false, reason });

export function parseQuote(envelope) {
  if (envelope?.status !== "success" || !envelope.data)
    return bad("The quote answer was not a success.");
  const quote = envelope.data;
  if (quote.currency !== "NGN") return bad("The quote is not in naira.");
  if (typeof quote.pricingVersion !== "string" || !quote.pricingVersion)
    return bad("The quote has no pricing version.");
  if (!Array.isArray(quote.lines) || quote.lines.length === 0)
    return bad("The quote has no lines.");
  for (const field of TOTAL_FIELDS) {
    if (!isKobo(quote[field]))
      return bad(`${field} is not a whole number of kobo.`);
  }

  const sums = { subtotalKobo: 0, serviceFeeKobo: 0, vatKobo: 0, totalKobo: 0 };
  for (const [index, line] of quote.lines.entries()) {
    const where = `Line ${index + 1}`;
    if (!line || typeof line.ticketTierId !== "string" || !line.ticketTierId)
      return bad(`${where} has no ticket tier.`);
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1)
      return bad(`${where} has an invalid quantity.`);
    if (line.feeBearer !== "buyer" && line.feeBearer !== "organizer")
      return bad(`${where} has an unknown fee bearer.`);
    for (const field of LINE_FIELDS) {
      if (!isKobo(line[field]))
        return bad(`${where}: ${field} is not a whole number of kobo.`);
    }
    if (line.lineSubtotalKobo !== line.quantity * line.unitPriceKobo) {
      return bad(`${where}: the subtotal is not quantity times price.`);
    }
    if (
      line.lineTotalKobo !==
      line.lineSubtotalKobo + line.lineServiceFeeKobo + line.lineVatKobo
    ) {
      return bad(`${where}: the total is not subtotal plus fee plus VAT.`);
    }
    if (line.lineTotalKobo !== line.quantity * line.displayPriceKobo) {
      return bad(
        `${where}: the total is not quantity times the displayed price.`,
      );
    }
    const noFee = line.lineServiceFeeKobo === 0 && line.lineVatKobo === 0;
    if (line.unitPriceKobo === 0 && !noFee)
      return bad(`${where}: a free ticket carries a fee.`);
    if (
      line.feeBearer === "organizer" &&
      (!noFee || line.displayPriceKobo !== line.unitPriceKobo)
    ) {
      return bad(
        `${where}: the organizer pays the fee, but the buyer is charged one.`,
      );
    }
    for (const [from, to] of Object.entries(LINE_TO_TOTAL))
      sums[to] += line[from];
  }

  // Fees that belong to the whole order (the N100 and its VAT), not to any line.
  const orderFee = quote.orderFeeKobo ?? 0;
  const orderVat = quote.orderVatKobo ?? 0;
  if (!isKobo(orderFee) || !isKobo(orderVat)) return bad("The order fee is not a whole number of kobo.");
  sums.serviceFeeKobo += orderFee;
  sums.vatKobo += orderVat;
  sums.totalKobo += orderFee + orderVat;

  for (const field of TOTAL_FIELDS) {
    if (quote[field] !== sums[field])
      return bad(`${field} does not match the sum of the lines.`);
  }
  if (quote.requiresPayment !== quote.totalKobo > 0)
    return bad("requiresPayment does not match the total.");
  return { ok: true, quote };
}



// ── Request, error and display helpers (pure; no fee rules) ──────────────────

export const EMPTY_TOTALS = Object.freeze({
  subtotal: 0,
  serviceFee: 0,
  vat: 0,
  totalFees: 0,
  finalTotal: 0,
  finalTotalKobo: 0,
  itemsBreakdown: [],
  hasMixedTiers: false,
  hasCalculationError: false,
  calculationError: null,
  hasUnavailable: false,
  requiresPayment: false,
  itemCount: 0,
});

const toNaira = (kobo) => kobo / 100;

/** Cart items as the request body the server prices from. */
export const toQuoteItems = (items) =>
  (items ?? []).map((item) => ({
    eventId: item.eventId,
    ticketTierId: item.tierId,
    quantity: Number(item.quantity) || 1,
  }));

export class QuoteIntegrityError extends Error {
  constructor(reason) {
    super(reason);
    this.name = "QuoteIntegrityError";
  }
}

const ERROR_MESSAGES = {
  SOLD_OUT: "Some tickets have just sold out. Please update your cart.",
  TICKET_UNAVAILABLE: "A ticket in your cart is no longer available. Please remove it and try again.",
  INVALID_ORDER: "Something in your cart is not valid. Please review it.",
  ORDER_TOTAL_TOO_LARGE: "This order is above the maximum amount. Please reduce the quantity.",
  RATE_LIMITED: "Too many requests. Please wait a moment and try again.",
};

export function quoteErrorMessage(error) {
  if (error instanceof QuoteIntegrityError) {
    return "We couldn't confirm your total. Please refresh and try again.";
  }
  const code = error?.response?.data?.code;
  if (code && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];
  if (error?.response?.status === 429) return ERROR_MESSAGES.RATE_LIMITED;
  if (error?.response?.status === 409) return ERROR_MESSAGES.SOLD_OUT;
  if (!error?.response) return "We couldn't reach the server. Check your connection and try again.";
  return "We couldn't price your cart right now. Please try again.";
}

/**
 * A verified quote in the shape the cart and checkout pages already read (naira numbers).
 * Only converts units and joins each quote line to its cart item; it never applies a rate.
 */
export function quoteToCartTotals(quote, items) {
  const byTier = new Map((items ?? []).map((item) => [item.tierId, item]));
  const itemsBreakdown = quote.lines.map((line) => {
    const item = byTier.get(line.ticketTierId) ?? {};
    return {
      cartId: item.cartId || item.id,
      eventTitle: line.eventTitle ?? item.eventTitle,
      tierName: line.tierName ?? item.tierName,
      pricePerTicket: toNaira(line.unitPriceKobo),
      buyerPricePerTicket: toNaira(line.displayPriceKobo),
      quantity: line.quantity,
      subtotal: toNaira(line.lineSubtotalKobo),
      serviceFee: toNaira(line.lineServiceFeeKobo),
      vat: toNaira(line.lineVatKobo),
      totalFees: toNaira(line.lineServiceFeeKobo + line.lineVatKobo),
      total: toNaira(line.lineTotalKobo),
      tier: null, // the server decides the fee; there is no client-side fee tier
      available: line.available,
      purchasable: line.purchasable !== false,
    };
  });
  return {
    subtotal: toNaira(quote.subtotalKobo),
    serviceFee: toNaira(quote.serviceFeeKobo),
    vat: toNaira(quote.vatKobo),
    totalFees: toNaira(quote.serviceFeeKobo + quote.vatKobo),
    finalTotal: toNaira(quote.totalKobo),
    finalTotalKobo: quote.totalKobo,
    itemsBreakdown,
    hasMixedTiers: false,
    hasCalculationError: false,
    calculationError: null,
    hasUnavailable: itemsBreakdown.some((line) => !line.purchasable),
    requiresPayment: quote.requiresPayment,
    pricingVersion: quote.pricingVersion,
    itemCount: itemsBreakdown.reduce((sum, line) => sum + line.quantity, 0),
  };
}