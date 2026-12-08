// frontend/src/__tests__/checkout/successStatusDraft.test.js

import React from "react";
import { render } from "@testing-library/react";
import { SuccessStatus } from "@/app/checkout/confirmation/components/statusComponents/successStatus";
import {
  CHECKOUT_CUSTOMER_DRAFT_KEY,
  CHECKOUT_DRAFT_DISMISSED_KEY,
} from "@/utils/constants/globalConstants";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ children, href }) => <a href={href}>{children}</a>,
}));

const draft = {
  v: 1,
  savedAt: Date.now(),
  data: {
    firstName: "Desh",
    email: "desh@example.com",
    phone: "+2348000000000",
  },
};
const show = () =>
  render(
    <SuccessStatus
      paymentData={null}
      trxref="ref_1"
      formatCurrency={(n) => String(n)}
    />,
  );

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("after a successful payment", () => {
  it("removes the saved checkout details and the dismissed flag from this device", () => {
    window.localStorage.setItem(
      CHECKOUT_CUSTOMER_DRAFT_KEY,
      JSON.stringify(draft),
    );
    window.sessionStorage.setItem(CHECKOUT_DRAFT_DISMISSED_KEY, "true");
    show();
    expect(window.localStorage.getItem(CHECKOUT_CUSTOMER_DRAFT_KEY)).toBeNull();
    expect(
      window.sessionStorage.getItem(CHECKOUT_DRAFT_DISMISSED_KEY),
    ).toBeNull();
  });

  it("leaves unrelated stored data alone", () => {
    window.localStorage.setItem("theme", "dark");
    show();
    expect(window.localStorage.getItem("theme")).toBe("dark");
  });

  it("does not print payment details to the console", () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    show();
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});