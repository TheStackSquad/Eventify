// frontend/src/utils/hooks/useQuote.js

// frontend/src/utils/hooks/useQuote.js
"use client";

import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchQuoteApi } from "@/services/quoteApi";
import {
  EMPTY_TOTALS,
  QuoteIntegrityError,
  parseQuote,
  quoteErrorMessage,
  quoteToCartTotals,
  toQuoteItems,
} from "@/utils/quote";

/**
 * Prices a cart on the server.
 * status: "ready" (current numbers) | "loading" (first answer pending) |
 *         "stale" (previous answer shown while a new one loads: not payable) | "error" (no usable numbers).
 */
export function useQuote(items, { enabled = true } = {}) {
  const quoteItems = useMemo(() => toQuoteItems(items), [items]);
  // The same lines in any order are the same quote.
  const key = useMemo(
    () => JSON.stringify(quoteItems.map((i) => `${i.eventId}|${i.ticketTierId}|${i.quantity}`).sort()),
    [quoteItems],
  );
  const active = enabled && quoteItems.length > 0;

  const query = useQuery({
    queryKey: ["quote", key],
    enabled: active,
    retry: false, // a failed price check is shown with a Retry button, never retried invisibly
    staleTime: 15_000,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const parsed = parseQuote(await fetchQuoteApi(quoteItems, signal));
      if (!parsed.ok) throw new QuoteIntegrityError(parsed.reason);
      return parsed.quote;
    },
  });

  const totals = useMemo(
    () => (active && query.data ? quoteToCartTotals(query.data, items) : EMPTY_TOTALS),
    [active, query.data, items],
  );

  let status = "ready";
  if (active) {
    if (query.isError) status = "error";
    else if (query.isPending) status = "loading";
    else if (query.isPlaceholderData || query.isFetching) status = "stale";
  }

  return {
    status,
    totals,
    errorMessage: status === "error" ? quoteErrorMessage(query.error) : null,
    refetch: query.refetch,
  };
}