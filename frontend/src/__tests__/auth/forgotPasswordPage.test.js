/**
 * FORGOT PASSWORD PAGE TESTS
 * Tests for: src/app/forgot-password/page.js
 *
 * Run: npx jest forgotPasswordPage.test.js
 */

import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import "@testing-library/jest-dom";

const mockRequest = jest.fn();
jest.mock("@/utils/hooks/useAuth", () => ({
  useForgotPassword: () => ({ mutate: mockRequest, isPending: false }),
}));

import ForgotPasswordPage from "@/app/forgot-password/page";
import { MESSAGES, SUCCESS } from "@/utils/messages";

const typeEmail = (value) =>
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value } });
const send = () => fireEvent.click(screen.getByRole("button", { name: /send me a link/i }));
const succeed = () => mockRequest.mockImplementation((_address, { onSuccess }) => onSuccess());

beforeEach(() => {
  jest.resetAllMocks();
  jest.useRealTimers();
});

describe("ForgotPasswordPage", () => {
  it("asks for an email first and sends nothing", () => {
    render(<ForgotPasswordPage />);
    send();
    expect(screen.getByRole("alert")).toHaveTextContent("Add your email address to continue.");
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it("sends the address without surrounding spaces", () => {
    render(<ForgotPasswordPage />);
    typeEmail("  ada@example.com  ");
    send();
    expect(mockRequest).toHaveBeenCalledWith("ada@example.com", expect.any(Object));
  });

  it("tells the person to check their inbox without promising the address exists", () => {
    succeed();
    render(<ForgotPasswordPage />);
    typeEmail("ada@example.com");
    send();
    expect(screen.getByRole("heading", { name: /inbox/i })).toBeInTheDocument();
    expect(screen.getByText(SUCCESS.RESET_REQUESTED)).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.queryByText(/email sent to/i)).not.toBeInTheDocument();
  });

  it("holds the resend button for 30 seconds", () => {
    jest.useFakeTimers();
    succeed();
    render(<ForgotPasswordPage />);
    typeEmail("ada@example.com");
    send();

    expect(screen.getByRole("button", { name: /send another link \(30s\)/i })).toBeDisabled();

    for (let second = 0; second < 30; second += 1) {
      act(() => {
        jest.advanceTimersByTime(1000);
      });
    }

    const resend = screen.getByRole("button", { name: /^send another link$/i });
    expect(resend).toBeEnabled();
    fireEvent.click(resend);
    expect(mockRequest).toHaveBeenCalledTimes(2);
  });

  it("words a failure from the catalogue", () => {
    mockRequest.mockImplementation((_address, { onError }) =>
      onError({ message: "Request failed", response: { status: 429, data: { code: "RATE_LIMITED" } } }),
    );
    render(<ForgotPasswordPage />);
    typeEmail("ada@example.com");
    send();
    expect(screen.getByRole("alert")).toHaveTextContent(MESSAGES.RATE_LIMITED.message);
  });
});
