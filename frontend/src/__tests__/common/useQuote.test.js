// frontend/src/__tests__/common/useQuote.test.js

import React from "react";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockFetchQuote = jest.fn();
jest.mock("@/services/quoteApi", () => ({
  fetchQuoteApi: (...args) => mockFetchQuote(...args),
}));
jest.mock("@/app/checkout/utils/calculateCartTotals", () => ({
  calculateCartTotals: jest.fn(),
}));

import { useQuote } from "@/utils/hooks/useQuote";
import { useCartTotals } from "@/app/checkout/utils/useCartTotals";
import { calculateCartTotals } from "@/app/checkout/utils/calculateCartTotals";
import { EMPTY_TOTALS } from "@/utils/quote";
import {
  PRICING_VECTORS,
  buildLine,
  buildQuote,
} from "@/__fixtures__/pricingVectors";

const V5000 = PRICING_VECTORS.find((v) => v.naira === 5000);
const cartOf = (quantity) => [
  {
    cartId: "c1",
    eventId: "e1",
    tierId: "t1",
    quantity,
    price: 5000,
    eventTitle: "Lagos Fest",
    tierName: "Regular",
  },
];
const quoteFor = (quantity) =>
  buildQuote([
    buildLine(V5000, quantity, { ticketTierId: "t1", eventId: "e1" }),
  ]);
const wrapperFor = () => {
  const client = new QueryClient();
  return ({ children }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
};

beforeEach(() => {
  mockFetchQuote.mockReset();
  calculateCartTotals.mockReset();
  delete process.env.NEXT_PUBLIC_USE_QUOTE;
});

describe("useQuote", () => {
  it("prices the cart on the server and reports naira", async () => {
    mockFetchQuote.mockResolvedValue(quoteFor(2));
    const { result } = renderHook(() => useQuote(cartOf(2)), {
      wrapper: wrapperFor(),
    });
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.totals.finalTotalKobo).toBe(V5000.buyerPaysKobo * 2);
    expect(result.current.totals.finalTotal).toBe(10913.76);
    expect(result.current.totals.itemsBreakdown[0].cartId).toBe("c1");
  });

  it("sends the mapped lines and an abort signal", async () => {
    mockFetchQuote.mockResolvedValue(quoteFor(2));
    const { result } = renderHook(() => useQuote(cartOf(2)), {
      wrapper: wrapperFor(),
    });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(mockFetchQuote).toHaveBeenCalledWith(
      [{ eventId: "e1", ticketTierId: "t1", quantity: 2 }],
      expect.any(AbortSignal),
    );
  });

  it.each([
    ["disabled", cartOf(2), { enabled: false }],
    ["an empty cart", [], {}],
  ])("makes no request for %s", async (_label, items, options) => {
    const { result } = renderHook(() => useQuote(items, options), {
      wrapper: wrapperFor(),
    });
    expect(result.current.status).toBe("ready");
    expect(result.current.totals).toBe(EMPTY_TOTALS);
    expect(mockFetchQuote).not.toHaveBeenCalled();
  });

  it("the same lines in another order are the same quote", async () => {
    const two = [
      { cartId: "a", eventId: "e1", tierId: "t1", quantity: 1 },
      { cartId: "b", eventId: "e2", tierId: "t2", quantity: 3 },
    ];
    mockFetchQuote.mockResolvedValue(
      buildQuote([
        buildLine(V5000, 1, { ticketTierId: "t1", eventId: "e1" }),
        buildLine(V5000, 3, { ticketTierId: "t2", eventId: "e2" }),
      ]),
    );
    const { result, rerender } = renderHook(({ items }) => useQuote(items), {
      wrapper: wrapperFor(),
      initialProps: { items: two },
    });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    rerender({ items: [...two].reverse() });
    expect(result.current.status).toBe("ready");
    expect(mockFetchQuote).toHaveBeenCalledTimes(1);
  });

  it("refuses an answer whose figures do not add up", async () => {
    const tampered = quoteFor(2);
    tampered.data.totalKobo += 1;
    mockFetchQuote.mockResolvedValue(tampered);
    const { result } = renderHook(() => useQuote(cartOf(2)), {
      wrapper: wrapperFor(),
    });
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.errorMessage).toMatch(/confirm your total/);
    expect(result.current.totals).toBe(EMPTY_TOTALS);
  });

  it("shows a clear message for a sold-out cart", async () => {
    mockFetchQuote.mockRejectedValue({
      response: { status: 409, data: { code: "SOLD_OUT" } },
    });
    const { result } = renderHook(() => useQuote(cartOf(2)), {
      wrapper: wrapperFor(),
    });
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.errorMessage).toMatch(/sold out/);
  });

  it("recovers when the user retries", async () => {
    mockFetchQuote.mockRejectedValueOnce(new Error("Network Error"));
    const { result } = renderHook(() => useQuote(cartOf(2)), {
      wrapper: wrapperFor(),
    });
    await waitFor(() => expect(result.current.status).toBe("error"));
    mockFetchQuote.mockResolvedValue(quoteFor(2));
    act(() => {
      result.current.refetch();
    });
    await waitFor(() => expect(result.current.status).toBe("ready"));
  });

  it("keeps the previous totals visible but not current while a new quote loads", async () => {
    mockFetchQuote.mockResolvedValueOnce(quoteFor(2));
    const { result, rerender } = renderHook(({ items }) => useQuote(items), {
      wrapper: wrapperFor(),
      initialProps: { items: cartOf(2) },
    });
    await waitFor(() => expect(result.current.status).toBe("ready"));

    let release;
    mockFetchQuote.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(quoteFor(3));
        }),
    );
    rerender({ items: cartOf(3) });
    await waitFor(() => expect(result.current.status).toBe("stale"));
    expect(result.current.totals.itemCount).toBe(2);

    act(() => release());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.totals.itemCount).toBe(3);
  });
});

describe("useCartTotals", () => {
  it("with the flag off it keeps the existing in-browser totals and never asks the server", () => {
    process.env.NEXT_PUBLIC_USE_QUOTE = "0";
    calculateCartTotals.mockReturnValue({
      ...EMPTY_TOTALS,
      finalTotal: 123,
      hasCalculationError: false,
    });
    const { result } = renderHook(() => useCartTotals(cartOf(1)), {
      wrapper: wrapperFor(),
    });
    expect(result.current).toMatchObject({
      source: "legacy",
      status: "ready",
      canPay: true,
    });
    expect(result.current.totals.finalTotal).toBe(123);
    expect(mockFetchQuote).not.toHaveBeenCalled();
  });

  it("with the flag off, a calculation failure is an error state that blocks payment", () => {
    process.env.NEXT_PUBLIC_USE_QUOTE = "0";
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    calculateCartTotals.mockImplementation(() => {
      throw new Error("boom");
    });
    const { result } = renderHook(() => useCartTotals(cartOf(1)), {
      wrapper: wrapperFor(),
    });
    expect(result.current).toMatchObject({ status: "error", canPay: false });
    expect(result.current.totals.hasCalculationError).toBe(true);
    log.mockRestore();
  });

  it("with the flag on it uses the server's quote and never the browser's math", async () => {
    process.env.NEXT_PUBLIC_USE_QUOTE = "1";
    mockFetchQuote.mockResolvedValue(quoteFor(2));
    const { result } = renderHook(() => useCartTotals(cartOf(2)), {
      wrapper: wrapperFor(),
    });
    expect(result.current).toMatchObject({
      source: "quote",
      status: "loading",
      canPay: false,
    });
    await waitFor(() => expect(result.current.canPay).toBe(true));
    expect(result.current.totals.finalTotalKobo).toBe(V5000.buyerPaysKobo * 2);
    expect(calculateCartTotals).not.toHaveBeenCalled();
  });

  it("with the flag on, a failed price check blocks payment and says why", async () => {
    process.env.NEXT_PUBLIC_USE_QUOTE = "1";
    mockFetchQuote.mockRejectedValue(new Error("Network Error"));
    const { result } = renderHook(() => useCartTotals(cartOf(2)), {
      wrapper: wrapperFor(),
    });
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.canPay).toBe(false);
    expect(result.current.totals.hasCalculationError).toBe(true);
    expect(result.current.totals.calculationError).toMatch(/reach the server/);
  });

  it("with the flag on, a ticket that cannot be bought blocks payment", async () => {
    process.env.NEXT_PUBLIC_USE_QUOTE = "1";
    mockFetchQuote.mockResolvedValue(
      buildQuote([
        buildLine(V5000, 2, {
          ticketTierId: "t1",
          eventId: "e1",
          purchasable: false,
        }),
      ]),
    );
    const { result } = renderHook(() => useCartTotals(cartOf(2)), {
      wrapper: wrapperFor(),
    });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.canPay).toBe(false);
  });
});