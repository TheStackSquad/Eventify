// frontend/src/__tests__/common/initializeOrder.test.js

import {
  buildInitializePayload,
  createIdempotencyKeeper,
  initializeErrorMessage,
  needsFreshQuote,
  newIdempotencyKey,
  parseInitializeResponse,
  payloadSignature,
  shouldKeepKey,
} from "@/utils/initializeOrder";

const cart = [
  { cartId: "c1", eventId: "e1", tierId: "t1", quantity: 2, price: 5000 },
  { cartId: "c2", eventId: "e2", tierId: "t2", quantity: 1, price: 2500 },
];
const customer = {
  email: "  ada@example.com ",
  firstName: " Ada ",
  lastName: "Obi ",
  phone: " +2348000000000 ",
};
const http = (status, code, message) => ({
  response: { status, data: { code, message } },
});

describe("newIdempotencyKey", () => {
  it("is a valid key and different every time", () => {
    const keys = Array.from({ length: 50 }, () => newIdempotencyKey());
    keys.forEach((k) => expect(k).toMatch(/^[A-Za-z0-9._:-]{8,128}$/));
    expect(new Set(keys).size).toBe(50);
  });
});

describe("createIdempotencyKeeper", () => {
  const sequence = () => {
    let n = 0;
    return () => `key-${(n += 1)}-padding`;
  };

  it("keeps the key for the same request, so a retry cannot create a second order", () => {
    const keeper = createIdempotencyKeeper(sequence());
    expect(keeper.keyFor("a")).toBe(keeper.keyFor("a"));
  });

  it("gives a changed request a new key", () => {
    const keeper = createIdempotencyKeeper(sequence());
    const first = keeper.keyFor("a");
    expect(keeper.keyFor("b")).not.toBe(first);
  });

  it("starts fresh after reset", () => {
    const keeper = createIdempotencyKeeper(sequence());
    const first = keeper.keyFor("a");
    keeper.reset();
    expect(keeper.keyFor("a")).not.toBe(first);
  });
});

describe("buildInitializePayload", () => {
  it("sends the customer and the lines, and nothing the server prices", () => {
    const payload = buildInitializePayload({ customer, items: cart });
    expect(payload).toEqual({
      email: "ada@example.com",
      firstName: "Ada",
      lastName: "Obi",
      phone: "+2348000000000",
      items: [
        { eventId: "e1", ticketTierId: "t1", quantity: 2 },
        { eventId: "e2", ticketTierId: "t2", quantity: 1 },
      ],
    });
    expect(JSON.stringify(payload)).not.toMatch(/price|fee|vat|total/i);
  });

  it("copes with a missing customer, a missing cart and a missing quantity", () => {
    expect(buildInitializePayload({}).items).toEqual([]);
    expect(buildInitializePayload({}).email).toBe("");
    expect(
      buildInitializePayload({ items: [{ eventId: "e", tierId: "t" }] })
        .items[0].quantity,
    ).toBe(1);
  });

  it.each([
    [0, true],
    [123456, true],
    [-1, false],
    [1.5, false],
    ["5000", false],
    [undefined, false],
    [NaN, false],
    [2 ** 60, false],
  ])("expectedTotalKobo %p is included: %s", (value, included) => {
    const payload = buildInitializePayload({
      customer,
      items: cart,
      expectedTotalKobo: value,
    });
    expect("expectedTotalKobo" in payload).toBe(included);
    if (included) expect(payload.expectedTotalKobo).toBe(value);
  });
});

describe("payloadSignature", () => {
  it("is the same for the same lines in another order", () => {
    const a = buildInitializePayload({ customer, items: cart });
    const b = buildInitializePayload({ customer, items: [...cart].reverse() });
    expect(payloadSignature(a)).toBe(payloadSignature(b));
  });

  it("changes with quantity, customer or expected total", () => {
    const base = payloadSignature(
      buildInitializePayload({ customer, items: cart }),
    );
    const moreTickets = [{ ...cart[0], quantity: 3 }, cart[1]];
    expect(
      payloadSignature(
        buildInitializePayload({ customer, items: moreTickets }),
      ),
    ).not.toBe(base);
    expect(
      payloadSignature(
        buildInitializePayload({
          customer: { ...customer, email: "x@y.com" },
          items: cart,
        }),
      ),
    ).not.toBe(base);
    expect(
      payloadSignature(
        buildInitializePayload({
          customer,
          items: cart,
          expectedTotalKobo: 100,
        }),
      ),
    ).not.toBe(base);
  });
});

describe("parseInitializeResponse", () => {
  it.each([
    [
      "authorizationUrl",
      { authorizationUrl: "https://checkout.paystack.com/abc" },
    ],
    [
      "authorization_url",
      { authorization_url: "https://checkout.paystack.com/abc" },
    ],
  ])("a paid order with %s", (_name, extra) => {
    const result = parseInitializeResponse({
      status: "success",
      data: { reference: "r1", requiresPayment: true, ...extra },
    });
    expect(result).toEqual({
      kind: "redirect",
      url: "https://checkout.paystack.com/abc",
      reference: "r1",
    });
  });

  it("an answer without a status field is fine when it carries data", () => {
    const result = parseInitializeResponse({
      data: {
        reference: "r1",
        authorizationUrl: "https://checkout.paystack.com/abc",
      },
    });
    expect(result.kind).toBe("redirect");
  });

  it("a free order goes straight to the confirmation with its reference", () => {
    expect(
      parseInitializeResponse({
        data: {
          reference: "r2",
          requiresPayment: false,
          authorizationUrl: null,
        },
      }),
    ).toEqual({
      kind: "free",
      reference: "r2",
    });
  });

  it("a free order without a reference is an error", () => {
    expect(
      parseInitializeResponse({ data: { requiresPayment: false } }).kind,
    ).toBe("error");
  });

  it.each([
    ["a javascript link", "javascript:alert(1)"],
    ["a data link", "data:text/html,hi"],
    ["http on another host", "http://evil.example/pay"],
    ["not a url", "pay now"],
    ["nothing", undefined],
  ])("refuses %s", (_label, url) => {
    expect(
      parseInitializeResponse({
        status: "success",
        data: { reference: "r", authorizationUrl: url },
      }).kind,
    ).toBe("error");
  });

  it("allows http on this machine, for the audit rig's payment stub", () => {
    expect(
      parseInitializeResponse({
        data: { reference: "r", authorizationUrl: "http://localhost:9099/pay" },
      }).kind,
    ).toBe("redirect");
  });

  it.each([
    [null],
    [undefined],
    [{}],
    [{ status: "error", data: { reference: "r" } }],
  ])("%p is an error", (body) => {
    expect(parseInitializeResponse(body).kind).toBe("error");
  });

  it("uses the server's message when it sent one", () => {
    expect(
      parseInitializeResponse({
        status: "error",
        message: "No stock",
        data: {},
      }).message,
    ).toBe("No stock");
  });
});

describe("error handling", () => {
  it.each([
    ["PRICE_CHANGED", 409, /price changed/],
    ["SOLD_OUT", 409, /sold out/],
    ["TICKET_UNAVAILABLE", 404, /no longer available/],
    ["FREE_LIMIT_REACHED", 409, /free ticket limit/],
    ["REQUEST_IN_PROGRESS", 409, /already being set up/],
    ["CHECKOUT_BUSY", 503, /busy/],
    ["IDEMPOTENCY_KEY_REUSED", 422, /Something changed/],
    ["ORDER_TOTAL_TOO_LARGE", 400, /maximum/],
    ["PAYMENT_UNAVAILABLE", 503, /temporarily unavailable/],
    ["RATE_LIMITED", 429, /Too many attempts/],
  ])("%s", (code, status, text) => {
    expect(initializeErrorMessage(http(status, code))).toMatch(text);
  });

  it("falls back on status, timeout and connection state", () => {
    expect(initializeErrorMessage(http(429))).toMatch(/Too many attempts/);
    expect(initializeErrorMessage(http(409))).toMatch(/could not be completed/);
    expect(initializeErrorMessage(http(500))).toMatch(/Server error/);
    expect(initializeErrorMessage({ code: "ECONNABORTED" })).toMatch(
      /timed out/,
    );
    expect(
      initializeErrorMessage(new Error("timeout of 30000ms exceeded")),
    ).toMatch(/timed out/);
    expect(
      initializeErrorMessage(new Error("Network Error"), { online: false }),
    ).toMatch(/No internet/);
    expect(
      initializeErrorMessage(http(400, undefined, "Email is invalid")),
    ).toBe("Email is invalid");
    expect(initializeErrorMessage(new Error("boom"))).toBe(
      "Payment failed to initialize.",
    );
  });

  it.each([
    [new Error("Network Error"), true],
    [{ code: "ECONNABORTED" }, true],
    [http(500), true],
    [http(503, "CHECKOUT_BUSY"), true],
    [http(409, "REQUEST_IN_PROGRESS"), true],
    [http(409, "SOLD_OUT"), false],
    [http(409, "PRICE_CHANGED"), false],
    [http(400, "INVALID_ORDER"), false],
    [http(429, "RATE_LIMITED"), false],
  ])("keeps the key after %p: %s", (error, keep) => {
    expect(shouldKeepKey(error)).toBe(keep);
  });

  it("asks for a fresh quote only when the prices or the stock changed", () => {
    expect(needsFreshQuote(http(409, "PRICE_CHANGED"))).toBe(true);
    expect(needsFreshQuote(http(409, "SOLD_OUT"))).toBe(true);
    expect(needsFreshQuote(http(409, "REQUEST_IN_PROGRESS"))).toBe(false);
    expect(needsFreshQuote(new Error("x"))).toBe(false);
  });
});