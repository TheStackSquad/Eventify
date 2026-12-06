// frontend/src/__tests__/common/contactVendorModal.test.js

import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";

const mockSendInquiry = jest.fn();
const mockResetContact = jest.fn();
let mockContact;
let mockOnSuccess;

jest.mock("@/utils/hooks/useContact", () => ({
  __esModule: true,
  default: (onSuccess) => {
    mockOnSuccess = onSuccess;
    return {
      sendInquiry: mockSendInquiry,
      resetContact: mockResetContact,
      ...mockContact,
    };
  },
}));

jest.mock("@/components/errorBoundary/contactInquiryBoundary", () => ({
  __esModule: true,
  default: ({ children }) => <div>{children}</div>,
}));

jest.mock("@/components/common/toast/toastAlert", () => ({
  __esModule: true,
  default: { error: jest.fn(), success: jest.fn(), warn: jest.fn() },
}));

jest.mock("next/image", () => ({
  __esModule: true,
  default: (props) => {
    const rest = { ...props };
    delete rest.fill;
    delete rest.priority;
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img {...rest} />;
  },
}));

import toastAlert from "@/components/common/toast/toastAlert";
import ContactVendorModal from "@/components/modal/contactVendorModal";

const vendor = {
  name: "Ada Kitchen",
  category: "Catering",
  rating: "4.5",
  location: "Lagos",
  image: "https://img.example/ada.jpg",
};
const VALID = {
  name: "Ada",
  email: "ada@example.com",
  message: "I need a caterer for 200 guests.",
};
const NAME = "Full Name";
const EMAIL = "name@email.com";
const MESSAGE = /Mention date, location/;

const setup = (props = {}) => {
  const onClose = jest.fn();
  const ui = (over = {}) => (
    <ContactVendorModal
      vendorId="v-1"
      vendorData={vendor}
      isOpen
      onClose={onClose}
      {...props}
      {...over}
    />
  );
  return { onClose, ui, ...render(ui()) };
};
const input = (placeholder) => screen.getByPlaceholderText(placeholder);
const type = (placeholder, value) =>
  fireEvent.change(input(placeholder), { target: { value } });
const fillForm = (values = VALID) => {
  type(NAME, values.name);
  type(EMAIL, values.email);
  type(MESSAGE, values.message);
};
const sendButton = () =>
  screen.getByRole("button", { name: /send inquiry|sending|message sent/i });
const send = () =>
  act(async () => {
    fireEvent.click(sendButton());
  });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockSendInquiry.mockReset();
  mockSendInquiry.mockResolvedValue(undefined);
  mockContact = { isSubmitting: false, isSuccess: false };
  mockOnSuccess = undefined;
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("closed", () => {
  it("renders nothing and resets the contact state", () => {
    const { container } = setup({ isOpen: false });
    expect(container).toBeEmptyDOMElement();
    expect(mockResetContact).toHaveBeenCalled();
  });
});

describe("content", () => {
  it("shows the vendor and the create heading", () => {
    setup();
    expect(
      screen.getByRole("heading", { name: "Ada Kitchen" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Catering")).toBeInTheDocument();
    expect(screen.getByText("4.5")).toBeInTheDocument();
    expect(screen.getByText("Lagos")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Get a Quote" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Send a direct message to Ada\./),
    ).toBeInTheDocument();
    expect(screen.getByAltText("Ada Kitchen")).toHaveAttribute(
      "src",
      "https://img.example/ada.jpg",
    );
  });

  it("shows the update heading in update mode", () => {
    setup({ mode: "update" });
    expect(
      screen.getByRole("heading", { name: "Modify Inquiry" }),
    ).toBeInTheDocument();
  });

  it("falls back to generic text and the default image without vendor data", () => {
    setup({ vendorData: undefined });
    expect(
      screen.getByRole("heading", { name: "Expert Vendor" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Verified Vendor")).toBeInTheDocument();
    expect(screen.getByText("National Coverage")).toBeInTheDocument();
    expect(
      screen.getByText(/Send a direct message to the vendor\./),
    ).toBeInTheDocument();
    expect(screen.getByAltText("Vendor Profile")).toHaveAttribute(
      "src",
      "/img/vendor/contactModal.jpg",
    );
    expect(screen.queryByText("4.5")).not.toBeInTheDocument();
  });

  it("shows a fallback when the image fails to load", () => {
    setup();
    fireEvent.error(screen.getByAltText("Ada Kitchen"));
    expect(screen.getByText("Image unavailable")).toBeInTheDocument();
    expect(screen.queryByAltText("Ada Kitchen")).not.toBeInTheDocument();
  });

  it("links every label to its field", () => {
    setup();
    expect(screen.getByLabelText("Your Name")).toBe(input(NAME));
    expect(screen.getByLabelText("Email Address")).toBe(input(EMAIL));
    expect(screen.getByLabelText("Inquiry Details")).toBe(input(MESSAGE));
  });
});

describe("fields", () => {
  it("starts empty", () => {
    setup();
    expect(input(NAME)).toHaveValue("");
    expect(input(EMAIL)).toHaveValue("");
    expect(input(MESSAGE)).toHaveValue("");
  });

  it("fills from initialData", () => {
    setup({ initialData: VALID });
    expect(input(NAME)).toHaveValue("Ada");
    expect(input(EMAIL)).toHaveValue("ada@example.com");
    expect(input(MESSAGE)).toHaveValue("I need a caterer for 200 guests.");
  });

  it("clears the form when it is closed and opened again", () => {
    const { rerender, ui } = setup();
    fillForm();
    rerender(ui({ isOpen: false }));
    rerender(ui({ isOpen: true }));
    expect(input(NAME)).toHaveValue("");
    expect(input(MESSAGE)).toHaveValue("");
  });
});

describe("validation", () => {
  it("does not send an empty form, and says what is missing", () => {
    const { container } = setup();
    fireEvent.click(sendButton());
    expect(mockSendInquiry).not.toHaveBeenCalled();
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([
      "Please provide your name.",
      "Email is required.",
      "Please include a message for the vendor.",
    ]);
    expect(toastAlert.error).toHaveBeenCalledTimes(1);
    expect(toastAlert.error).toHaveBeenCalledWith("Please provide your name.");
    expect(input(NAME)).toHaveAttribute("aria-invalid", "true");
    expect(container.querySelector("form")).toHaveAttribute("novalidate");
  });

  it("clears only the error of the field being edited", () => {
    setup();
    fireEvent.click(sendButton());
    type(NAME, "Ada");
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(
      screen.queryByText("Please provide your name."),
    ).not.toBeInTheDocument();
    expect(input(NAME)).toHaveAttribute("aria-invalid", "false");
  });

  it("rejects a malformed email", () => {
    setup();
    fillForm({ ...VALID, email: "ada" });
    fireEvent.click(sendButton());
    expect(
      screen.getByText("Please enter a valid email address."),
    ).toBeInTheDocument();
    expect(mockSendInquiry).not.toHaveBeenCalled();
  });

  it("rejects a message shorter than 10 characters", () => {
    setup();
    fillForm({ ...VALID, message: "too short" });
    fireEvent.click(sendButton());
    expect(
      screen.getByText("Message is too short (min 10 characters)."),
    ).toBeInTheDocument();
    expect(mockSendInquiry).not.toHaveBeenCalled();
  });
});

describe("sending", () => {
  it("sends the values with the vendor id", async () => {
    setup();
    fillForm();
    await send();
    expect(mockSendInquiry).toHaveBeenCalledTimes(1);
    expect(mockSendInquiry).toHaveBeenCalledWith({
      vendorId: "v-1",
      formData: VALID,
    });
  });

  it("sends trimmed values", async () => {
    setup();
    fillForm({
      name: "  Ada  ",
      email: "ada@example.com",
      message: "  I need a caterer for 200 guests.  ",
    });
    await send();
    expect(mockSendInquiry).toHaveBeenCalledWith({
      vendorId: "v-1",
      formData: VALID,
    });
  });

  it("locks the form and says Sending... while it sends", () => {
    mockContact = { isSubmitting: true, isSuccess: false };
    setup();
    expect(sendButton()).toBeDisabled();
    expect(sendButton()).toHaveTextContent("Sending...");
    expect(input(NAME)).toBeDisabled();
    expect(input(MESSAGE)).toBeDisabled();
  });

  it("shows Message Sent! after success and stays locked", () => {
    mockContact = { isSubmitting: false, isSuccess: true };
    setup();
    expect(sendButton()).toBeDisabled();
    expect(sendButton()).toHaveTextContent("Message Sent!");
  });

  it.each([
    ["while sending", { isSubmitting: true, isSuccess: false }],
    ["after success", { isSubmitting: false, isSuccess: true }],
  ])("ignores a second submit %s", (_label, state) => {
    mockContact = state;
    const { container } = setup();
    fireEvent.submit(container.querySelector("form"));
    expect(mockSendInquiry).not.toHaveBeenCalled();
    expect(toastAlert.error).not.toHaveBeenCalled();
  });

  it("stays open and logs when sending fails", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    mockSendInquiry.mockRejectedValue(new Error("network"));
    const { onClose } = setup();
    fillForm();
    await send();
    expect(log).toHaveBeenCalledWith(
      "Inquiry submission error:",
      expect.any(Error),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(sendButton()).toBeInTheDocument();
  });
});

describe("closing after success", () => {
  it("closes 1.5 seconds after success and clears the form", () => {
    const { onClose } = setup();
    type(NAME, "Ada");
    act(() => mockOnSuccess());
    act(() => jest.advanceTimersByTime(1499));
    expect(onClose).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(input(NAME)).toHaveValue("");
  });

  it("restarts the timer when success is reported again", () => {
    const { onClose } = setup();
    act(() => mockOnSuccess());
    act(() => jest.advanceTimersByTime(1000));
    act(() => mockOnSuccess());
    act(() => jest.advanceTimersByTime(1000));
    expect(onClose).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(500));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close later if the modal was closed first", () => {
    const { onClose, rerender, ui } = setup();
    act(() => mockOnSuccess());
    rerender(ui({ isOpen: false }));
    act(() => jest.advanceTimersByTime(3000));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not close later if the page was left first", () => {
    const { onClose, unmount } = setup();
    act(() => mockOnSuccess());
    unmount();
    act(() => jest.advanceTimersByTime(3000));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("dismissing", () => {
  it("the close button closes it", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("clicking the dark backdrop closes it, clicking inside does not", () => {
    const { onClose, container } = setup();
    fireEvent.click(screen.getByRole("heading", { name: "Get a Quote" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(container.firstChild);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});