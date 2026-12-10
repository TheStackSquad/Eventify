/**
 * RESET PASSWORD PAGE TESTS
 * Tests for: src/components/account/resetPasswordForm.js
 *
 * Run: npx jest resetPasswordForm.test.js
 */

import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import "@testing-library/jest-dom";

const mockPush = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

const mockVerify = jest.fn();
const mockReset = jest.fn();
jest.mock("@/utils/hooks/useAuth", () => ({
  useVerifyResetToken: () => ({ mutate: mockVerify }),
  useResetPassword: () => ({ mutate: mockReset, isPending: false }),
}));

import ResetPasswordForm from "@/components/account/resetPasswordForm";
import { MESSAGES } from "@/utils/messages";

const TOKEN = "a".repeat(64);
const GOOD = "Sunrise-over-Lagos-2026";

const apiError = (status, code) => ({
  message: "Request failed",
  response: { status, data: code ? { code } : {} },
});

const openAt = (hash = "") => window.history.replaceState(null, "", `/reset-password${hash}`);

const renderReady = () => {
  openAt(`#token=${TOKEN}`);
  mockVerify.mockImplementation((_token, { onSuccess }) => onSuccess());
  return render(<ResetPasswordForm />);
};

const fill = (first, second = first) => {
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: first } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: second } });
};

const updateButton = () => screen.getByRole("button", { name: /update password/i });

beforeEach(() => {
  jest.resetAllMocks();
  jest.useRealTimers();
  openAt("");
});

describe("ResetPasswordForm: the link", () => {
  it("asks for a fresh link when the address has no token", () => {
    render(<ResetPasswordForm />);
    expect(screen.getByRole("heading", { name: /incomplete/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /send me a new link/i })).toHaveAttribute("href", "/forgot-password");
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it("takes the token out of the address bar and checks it", () => {
    openAt(`#token=${TOKEN}`);
    render(<ResetPasswordForm />);
    expect(window.location.hash).toBe("");
    expect(mockVerify).toHaveBeenCalledWith(TOKEN, expect.any(Object));
    expect(screen.getByRole("heading", { name: /checking/i })).toBeInTheDocument();
  });

  it("treats a token of the wrong shape as a link that has run its course", () => {
    openAt("#token=abc");
    render(<ResetPasswordForm />);
    expect(screen.getByRole("heading", { name: /run its course/i })).toBeInTheDocument();
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it("says the link has run its course when the check answers 401", () => {
    openAt(`#token=${TOKEN}`);
    mockVerify.mockImplementation((_token, { onError }) => onError(apiError(401, "RESET_LINK_INVALID")));
    render(<ResetPasswordForm />);
    expect(screen.getByRole("heading", { name: /run its course/i })).toBeInTheDocument();
  });

  it("offers a retry when the check cannot reach the server", () => {
    openAt(`#token=${TOKEN}`);
    mockVerify.mockImplementation((_token, { onError }) =>
      onError({ code: "ERR_NETWORK", message: "Network Error" }),
    );
    render(<ResetPasswordForm />);
    expect(screen.getByRole("heading", { name: /check that link/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(mockVerify).toHaveBeenCalledTimes(2);
  });
});

describe("ResetPasswordForm: the form", () => {
  it("shows the form once the link checks out and never prints the token", () => {
    renderReady();
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm new password")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  it("keeps the update button off until the password is long enough and both match", () => {
    renderReady();
    expect(updateButton()).toBeDisabled();
    fill("short");
    expect(updateButton()).toBeDisabled();
    fill(GOOD, "something else");
    expect(updateButton()).toBeDisabled();
    fill(GOOD);
    expect(updateButton()).toBeEnabled();
  });

  it("updates the password, says so, then goes to login", () => {
    jest.useFakeTimers();
    renderReady();
    mockReset.mockImplementation((_data, { onSuccess }) => onSuccess());
    fill(GOOD);
    fireEvent.click(updateButton());

    expect(mockReset).toHaveBeenCalledWith({ token: TOKEN, newPassword: GOOD }, expect.any(Object));
    expect(screen.getByRole("heading", { name: /all set/i })).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(4000);
    });
    expect(mockPush).toHaveBeenCalledWith("/account/auth/login");
  });

  it("shows the catalogue wording when the server turns the password away", () => {
    renderReady();
    mockReset.mockImplementation((_data, { onError }) => onError(apiError(400, "PASSWORD_TOO_COMMON")));
    fill(GOOD);
    fireEvent.click(updateButton());
    expect(screen.getByText(MESSAGES.PASSWORD_TOO_COMMON.message)).toBeInTheDocument();
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
  });

  it("moves to the expired state when the link dies between checking and updating", () => {
    renderReady();
    mockReset.mockImplementation((_data, { onError }) => onError(apiError(401, "RESET_LINK_INVALID")));
    fill(GOOD);
    fireEvent.click(updateButton());
    expect(screen.getByRole("heading", { name: /run its course/i })).toBeInTheDocument();
  });

  it("words any other failure from the catalogue", () => {
    renderReady();
    mockReset.mockImplementation((_data, { onError }) => onError(apiError(500)));
    fill(GOOD);
    fireEvent.click(updateButton());
    expect(screen.getByRole("alert")).toHaveTextContent(MESSAGES.SERVER_ERROR.message);
  });
});
