// frontend/src/__tests__/common/validators.test.js

import reviewDefault, {
  contactValidate,
  validateReview,
} from "@/utils/validate/contactValidate";
import { feedbackValidate } from "@/utils/validate/feedbackValidate";
import { validateStep } from "@/utils/validate/eventValidate";

const BAD_EMAILS = [
  "ada",
  "ada@",
  "ada@example",
  "ada@example.",
  "@example.com",
  "ada @example.com",
  "ada@@example.com",
];

describe("contactValidate", () => {
  const ok = {
    name: "Ada",
    email: "ada@example.com",
    message: "I need a caterer for 200 guests.",
  };

  it("accepts a complete inquiry", () => {
    expect(contactValidate(ok)).toEqual({ isValid: true, errors: {} });
  });

  it("reports every missing field at once", () => {
    expect(contactValidate({}).errors).toEqual({
      name: "Please provide your name.",
      email: "Email is required.",
      message: "Please include a message for the vendor.",
    });
  });

  it.each([[""], ["   "], [undefined], [null]])(
    "a name of %p is missing",
    (name) => {
      expect(contactValidate({ ...ok, name }).errors.name).toBe(
        "Please provide your name.",
      );
    },
  );

  it.each(BAD_EMAILS)("rejects the email %p", (email) => {
    expect(contactValidate({ ...ok, email }).errors.email).toBe(
      "Please enter a valid email address.",
    );
  });

  it("trims the email before checking it", () => {
    expect(
      contactValidate({ ...ok, email: "  ada@example.com  " }).isValid,
    ).toBe(true);
  });

  it("needs 10 characters of message, not counting spaces around it", () => {
    expect(
      contactValidate({ ...ok, message: "123456789" }).errors.message,
    ).toBe("Message is too short (min 10 characters).");
    expect(
      contactValidate({ ...ok, message: "          a" }).errors.message,
    ).toBe("Message is too short (min 10 characters).");
    expect(contactValidate({ ...ok, message: "1234567890" }).isValid).toBe(
      true,
    );
  });
});

describe("feedbackValidate", () => {
  const ok = {
    name: "Ada",
    email: "ada@example.com",
    type: "bug",
    message: "The checkout page froze twice.",
  };

  it("accepts a complete form", () => {
    expect(feedbackValidate(ok)).toEqual({ isValid: true, errors: {} });
  });

  it("reports every missing field at once", () => {
    expect(feedbackValidate({}).errors).toEqual({
      name: "Name is required.",
      email: "Email is required.",
      message: "Message is required.",
    });
  });

  it.each([["   "], [undefined], [null]])("a name of %p is missing", (name) => {
    expect(feedbackValidate({ ...ok, name }).errors.name).toBe(
      "Name is required.",
    );
  });

  it.each(BAD_EMAILS)("rejects the email %p", (email) => {
    expect(feedbackValidate({ ...ok, email }).errors.email).toBe(
      "Invalid email format.",
    );
  });

  it("needs 10 characters of message", () => {
    expect(
      feedbackValidate({ ...ok, message: "123456789" }).errors.message,
    ).toBe("Message must be at least 10 characters long.");
    expect(feedbackValidate({ ...ok, message: "1234567890" }).isValid).toBe(
      true,
    );
  });
});

describe("validateReview", () => {
  const ok = {
    user_name: "Ada",
    email: "ada@example.com",
    rating: 4,
    comment: "Great service, on time.",
  };

  it("is the default export too", () => {
    expect(reviewDefault).toBe(validateReview);
  });

  it("accepts a complete review", () => {
    expect(validateReview(ok)).toEqual({ isValid: true, errors: {} });
  });

  it("asks for name and email by default", () => {
    const { errors } = validateReview({
      rating: 4,
      comment: "Great service, on time.",
    });
    expect(errors).toEqual({
      user_name: "Name is required",
      email: "Email is required",
    });
  });

  it("skips name and email for a signed-in user", () => {
    expect(
      validateReview(
        { rating: 4, comment: "Great service, on time." },
        { requireUserInfo: false },
      ).isValid,
    ).toBe(true);
  });

  it.each(BAD_EMAILS)("rejects the email %p", (email) => {
    expect(validateReview({ ...ok, email }).errors.email).toBe(
      "Invalid email format",
    );
  });

  it.each([[undefined], [0], ["0"], [null]])(
    "needs a star rating (got %p)",
    (rating) => {
      expect(validateReview({ ...ok, rating }).errors.rating).toBe(
        "Please select a star rating",
      );
    },
  );

  it("needs a comment of at least 10 characters", () => {
    expect(validateReview({ ...ok, comment: "" }).errors.comment).toBe(
      "Please share your experience",
    );
    expect(validateReview({ ...ok, comment: "too short" }).errors.comment).toBe(
      "Review must be at least 10 characters",
    );
    expect(validateReview({ ...ok, comment: "1234567890" }).isValid).toBe(true);
  });
});

describe("validateStep (event wizard)", () => {
  let setErrors;
  beforeEach(() => {
    setErrors = jest.fn();
  });

  const step1 = {
    eventTitle: "Lagos Fest",
    eventDescription: "A night of music",
    category: "music",
  };
  const when = { startDate: "2026-12-20", startTime: "18:00" };
  const physical = {
    ...when,
    eventType: "physical",
    venueName: "Eko Hotel",
    venueAddress: "Victoria Island",
    city: "Lagos",
  };
  const virtual = {
    ...when,
    eventType: "virtual",
    virtualPlatform: "Zoom",
    meetingLink: "https://zoom.us/j/1",
  };
  const ticket = { tierName: "Regular", price: 5000, quantity: 100 };

  it("step 1 needs a title, a description and a category", () => {
    expect(validateStep(1, step1, setErrors)).toBe(true);
    expect(setErrors).toHaveBeenCalledWith({});
    expect(
      validateStep(
        1,
        { eventTitle: "  ", eventDescription: "", category: "" },
        setErrors,
      ),
    ).toBe(false);
    expect(setErrors).toHaveBeenLastCalledWith({
      eventTitle: "Event title is required",
      eventDescription: "Description is required",
      category: "Category is required",
    });
  });

  it("step 2 accepts a physical and a virtual event", () => {
    expect(validateStep(2, physical, setErrors)).toBe(true);
    expect(validateStep(2, virtual, setErrors)).toBe(true);
  });

  it("step 2 needs a date and time, and the venue for a physical event", () => {
    expect(validateStep(2, { eventType: "physical" }, setErrors)).toBe(false);
    expect(Object.keys(setErrors.mock.calls[0][0]).sort()).toEqual([
      "city",
      "startDate",
      "startTime",
      "venueAddress",
      "venueName",
    ]);
  });

  it("step 2 treats anything that is not 'physical' as virtual", () => {
    validateStep(2, { ...when }, setErrors);
    expect(setErrors).toHaveBeenCalledWith({
      virtualPlatform: "Platform is required",
      meetingLink: "Meeting link is required",
    });
  });

  it("step 3 needs at least one ticket tier", () => {
    expect(validateStep(3, { tickets: [] }, setErrors)).toBe(false);
    expect(setErrors).toHaveBeenLastCalledWith({
      tickets: "At least one ticket tier is required",
    });
    expect(validateStep(3, {}, setErrors)).toBe(false);
  });

  it("step 3 accepts a valid tier, a numeric string price and a price of 0", () => {
    expect(validateStep(3, { tickets: [ticket] }, setErrors)).toBe(true);
    expect(
      validateStep(3, { tickets: [{ ...ticket, price: "5000" }] }, setErrors),
    ).toBe(true);
    // The backend currently rejects free tickets (FREE_TICKETS_UNSUPPORTED), so a form can pass here and still fail on save.
    expect(
      validateStep(3, { tickets: [{ ...ticket, price: 0 }] }, setErrors),
    ).toBe(true);
  });

  it("step 3 names each broken field of each tier", () => {
    validateStep(
      3,
      { tickets: [ticket, { tierName: "  ", price: "abc", quantity: 0 }] },
      setErrors,
    );
    expect(setErrors).toHaveBeenCalledWith({
      ticket_1_tierName: "Tier name is required",
      ticket_1_price: "Price is required",
      ticket_1_quantity: "Quantity must be at least 1",
    });
  });

  it.each([[undefined], [null]])("step 3 needs a price (got %p)", (price) => {
    validateStep(3, { tickets: [{ ...ticket, price }] }, setErrors);
    expect(setErrors).toHaveBeenCalledWith({
      ticket_0_price: "Price is required",
    });
  });

  it("step 3 refuses a negative price", () => {
    validateStep(3, { tickets: [{ ...ticket, price: -1 }] }, setErrors);
    expect(setErrors).toHaveBeenCalledWith({
      ticket_0_price: "Price cannot be negative",
    });
  });

  it("step 4 needs the Paystack subaccount", () => {
    expect(
      validateStep(4, { paystackSubaccountCode: "ACCT_x" }, setErrors),
    ).toBe(true);
    expect(validateStep(4, {}, setErrors)).toBe(false);
    expect(setErrors).toHaveBeenLastCalledWith({
      paystackSubaccountCode: "Paystack subaccount is required",
    });
  });

  it("an unknown step has nothing to check", () => {
    expect(validateStep(9, {}, setErrors)).toBe(true);
    expect(setErrors).toHaveBeenCalledWith({});
  });
});