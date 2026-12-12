// frontend/src/utils/initializeOrder.js

// frontend/src/utils/initializeOrder.js
//
// Pure helpers for POST /api/orders/initialize: the request body, the Idempotency-Key lifecycle,
// reading the answer (paid, free, or error) and the message for each error. Nothing here prices
// anything: the server prices the order from the ticket tiers.

export function newIdempotencyKey() {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = c?.getRandomValues
    ? c.getRandomValues(new Uint8Array(16))
    : Uint8Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The same request keeps its key across retries; a changed request gets a new one. */
export function createIdempotencyKeeper(makeKey = newIdempotencyKey) {
  let current = null;
  return {
    keyFor(signature) {
      if (!current || current.signature !== signature) current = { signature, key: makeKey() };
      return current.key;
    },
    reset() {
      current = null;
    },
  };
}

export function buildInitializePayload({ customer, items, expectedTotalKobo }) {
  const payload = {
    email: String(customer?.email || "").trim(),
    firstName: String(customer?.firstName || "").trim(),
    lastName: String(customer?.lastName || "").trim(),
    phone: String(customer?.phone || "").trim(),
    items: (items ?? []).map((item) => ({
      eventId: item.eventId,
      ticketTierId: item.tierId,
      quantity: Number(item.quantity) || 1,
    })),
  };
  // The total the buyer saw. The server refuses (PRICE_CHANGED) rather than charge a different amount.
  if (Number.isSafeInteger(expectedTotalKobo) && expectedTotalKobo >= 0) {
    payload.expectedTotalKobo = expectedTotalKobo;
  }
  return payload;
}

export const payloadSignature = (payload) =>
  JSON.stringify({
    ...payload,
    items: [...payload.items].sort((a, b) =>
      `${a.eventId}|${a.ticketTierId}`.localeCompare(`${b.eventId}|${b.ticketTierId}`),
    ),
  });

const codeOf = (error) => error?.response?.data?.code;
const statusOf = (error) => error?.response?.status;

/** Keep the key after a failure where the server may already have created the order. */
export function shouldKeepKey(error) {
  const status = statusOf(error);
  if (!status) return true; // network error or timeout: the order may exist
  if (status >= 500) return true;
  return ["REQUEST_IN_PROGRESS", "CHECKOUT_BUSY"].includes(codeOf(error));
}

/** After these the displayed prices or stock are out of date: fetch a new quote. */
export const needsFreshQuote = (error) => ["PRICE_CHANGED", "SOLD_OUT"].includes(codeOf(error));

const MESSAGES = {
  PRICE_CHANGED:
    "The price changed while you were checking out. We've updated your total, please review it and pay again.",
  SOLD_OUT: "Some items just sold out! Please update your cart.",
  TICKET_UNAVAILABLE: "A ticket in your cart is no longer available. Please remove it and try again.",
  FREE_LIMIT_REACHED: "You've reached the free ticket limit for this event.",
  REQUEST_IN_PROGRESS: "Your payment is already being set up. Please wait a moment.",
  CHECKOUT_BUSY: "Checkout is busy right now. Please try again in a moment.",
  IDEMPOTENCY_KEY_REUSED: "Something changed in your order. Please try again.",
  ORDER_TOTAL_TOO_LARGE: "This order is above the maximum amount. Please reduce the quantity.",
  PAYMENT_UNAVAILABLE: "Payments are temporarily unavailable. Please try again shortly.",
  RATE_LIMITED: "Too many attempts. Please wait a moment and try again.",
};

export function initializeErrorMessage(error, { online = true } = {}) {
  const code = codeOf(error);
  if (code && MESSAGES[code]) return MESSAGES[code];
  const status = statusOf(error);
  if (error?.code === "ECONNABORTED" || /timeout/i.test(error?.message ?? "")) {
    return "Payment initialization timed out. Please try again.";
  }
  if (status === 429) return MESSAGES.RATE_LIMITED;
  if (status === 409) return "Your order could not be completed. Please review your cart and try again.";
  if (status >= 500) return "Server error. Please try again in a moment.";
  if (!status && !online) return "No internet connection. Please check your network.";
  return error?.response?.data?.message || "Payment failed to initialize.";
}

// Only follow https links (and http on this machine, for the audit rig's payment stub).
const isSafeRedirect = (value) => {
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  } catch {
    return false;
  }
};

/** { kind: "redirect", url, reference } | { kind: "free", reference } | { kind: "error", message } */
export function parseInitializeResponse(body) {
  const data = body?.data;
  if (!data || (body.status && body.status !== "success")) {
    return { kind: "error", message: body?.message || "Could not initialize payment session." };
  }
  const reference = data.reference ?? null;
  if (data.requiresPayment === false) {
    return reference ? { kind: "free", reference } : { kind: "error", message: "Could not complete your order." };
  }
  const url = data.authorizationUrl ?? data.authorization_url;
  if (isSafeRedirect(url)) return { kind: "redirect", url, reference };
  return { kind: "error", message: "Could not initialize payment session." };
}