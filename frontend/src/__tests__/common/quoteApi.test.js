import { fetchQuoteApi, QUOTE_PATH } from "@/services/quoteApi";
import backend from "@/axiosConfig/axios";

jest.mock("@/axiosConfig/axios", () => ({
  __esModule: true,
  default: { post: jest.fn() },
}));

it("uses the quote route next to the initialize route", () => {
  expect(QUOTE_PATH).toBe("/api/orders/quote");
});

it("posts the lines and returns the server's envelope", async () => {
  backend.post.mockResolvedValue({
    data: { status: "success", data: { totalKobo: 1 } },
  });
  const signal = new AbortController().signal;
  const items = [{ eventId: "e1", ticketTierId: "t1", quantity: 2 }];
  expect(await fetchQuoteApi(items, signal)).toEqual({
    status: "success",
    data: { totalKobo: 1 },
  });
  expect(backend.post).toHaveBeenCalledWith(
    "/api/orders/quote",
    { items },
    { signal, timeout: 15000 },
  );
});

it("lets a failure reach the caller, so the hook can show it", async () => {
  backend.post.mockRejectedValue({
    response: { status: 409, data: { code: "SOLD_OUT" } },
  });
  await expect(fetchQuoteApi([], undefined)).rejects.toMatchObject({
    response: { status: 409 },
  });
});
