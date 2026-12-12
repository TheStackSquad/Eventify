// frontend/src/services/quoteApi.js
import backendInstance from "@/axiosConfig/axios";

// Same family as the initialize route ("/api/orders/initialize").
export const QUOTE_PATH = "/api/orders/quote";

/** POST the cart lines (already mapped by toQuoteItems). Returns the server's { status, data } envelope. */
export async function fetchQuoteApi(quoteItems, signal) {
  const response = await backendInstance.post(
    QUOTE_PATH,
    { items: quoteItems },
    { signal, timeout: 15000 },
  );
  return response.data;
}
