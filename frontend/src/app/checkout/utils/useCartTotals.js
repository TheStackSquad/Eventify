// frontend/src/app/checkout/utils/useCartTotals.js

// frontend/src/app/checkout/utils/useCartTotals.js
"use client";

import { useMemo } from "react";
import { useQuote } from "@/utils/hooks/useQuote";
import { EMPTY_TOTALS } from "@/utils/quote";
import { calculateCartTotals } from "./calculateCartTotals";

const noop = () => {};

const LEGACY_FAILURE = {
  ...EMPTY_TOTALS,
  hasCalculationError: true,
  calculationError:
    "We couldn’t calculate your cart totals accurately. Please refresh or re-add your tickets.",
};

/**
 * One source of cart totals for the cart and checkout pages.
 * NEXT_PUBLIC_USE_QUOTE=1: the server's quote. Otherwise the existing in-browser math, unchanged.
 * Returns { source, totals, status, canPay, errorMessage, refetch }; totals keeps the shape the pages read today.
 */
export function useCartTotals(items) {
  const useServerQuote = process.env.NEXT_PUBLIC_USE_QUOTE === "1";
  const quote = useQuote(items, { enabled: useServerQuote });

  const legacy = useMemo(() => {
    if (useServerQuote) return null;
    try {
      return calculateCartTotals(items);
    } catch (error) {
      console.error("Cart calculation error:", error);
      return LEGACY_FAILURE;
    }
  }, [items, useServerQuote]);

  if (!useServerQuote) {
    const failed = Boolean(legacy.hasCalculationError);
    return {
      source: "legacy",
      totals: legacy,
      status: failed ? "error" : "ready",
      canPay: !failed,
      errorMessage: failed ? legacy.calculationError : null,
      refetch: noop,
    };
  }

  const failed = quote.status === "error";
  return {
    source: "quote",
    totals: failed
      ? { ...EMPTY_TOTALS, hasCalculationError: true, calculationError: quote.errorMessage }
      : quote.totals,
    status: quote.status,
    canPay: quote.status === "ready" && !quote.totals.hasUnavailable,
    errorMessage: quote.errorMessage,
    refetch: quote.refetch,
  };
}