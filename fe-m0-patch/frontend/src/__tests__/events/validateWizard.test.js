// frontend/src/__tests__/events/validateWizard.test.js
import {
  validateWizard,
  limitsFromServer,
  wallClockKey,
  stepForField,
  toServerPath,
  fromServerPath,
  toLegacyErrorMap,
  hasPaidTier,
  DEFAULT_LIMITS,
} from "@/app/events/create-events/validation/validateWizard";

const futureDate = (days) =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

const baseForm = (over = {}) => ({
  eventTitle: "Uptown Funk Reloaded",
  eventDescription: "An evening of live music in Lekki.",
  category: "Music",
  eventType: "physical",
  eventImage: "https://example.com/poster.jpg",
  startDate: futureDate(10),
  startTime: "18:00",
  endDate: futureDate(11),
  endTime: "01:00",
  timezone: "Africa/Lagos",
  venueName: "Terra Kulture",
  venueAddress: "1 Tiamiyu Savage Street",
  city: "Lagos",
  state: "Lagos",
  virtualPlatform: "",
  meetingLink: "",
  tickets: [{ id: "a", tierName: "General", price: "7500", quantity: "100" }],
  maxAttendees: "",
  paystackSubaccountCode: "",
  tags: [],
  ...over,
});

describe("validateWizard: happy paths", () => {
  it("accepts a complete physical event", () => {
    const r = validateWizard(baseForm());
    expect(r.ok).toBe(true);
    expect(r.fields).toEqual({});
    expect(r.firstPath).toBeNull();
    expect(r.firstStep).toBeNull();
  });

  it("accepts a free tier (isFree) and a typed price of 0", () => {
    expect(validateWizard(baseForm({ tickets: [{ id: "a", tierName: "Free", price: 0, isFree: true, quantity: 5 }] })).ok).toBe(true);
    expect(validateWizard(baseForm({ tickets: [{ id: "a", tierName: "Free", price: "0", quantity: 5 }] })).ok).toBe(true);
  });

  it("does not require a payout subaccount code (optional for now)", () => {
    expect(validateWizard(baseForm({ paystackSubaccountCode: "" })).ok).toBe(true);
  });

  it("accepts a virtual event with an https link", () => {
    const r = validateWizard(
      baseForm({ eventType: "virtual", virtualPlatform: "Zoom", meetingLink: "https://zoom.us/j/123", venueName: "", venueAddress: "", city: "", state: "" }),
    );
    expect(r.ok).toBe(true);
  });
});

describe("validateWizard: step 1 and 2 rules", () => {
  it("flags missing basics with plain-language messages", () => {
    const r = validateWizard(baseForm({ eventTitle: "", eventDescription: "", category: "", eventImage: "" }));
    expect(r.fields.eventTitle).toMatch(/title/i);
    expect(r.fields.eventDescription).toBeDefined();
    expect(r.fields.category).toBeDefined();
    expect(r.fields.eventImage).toMatch(/image/i);
  });

  it("treats an upload preview or a pending File as having an image", () => {
    expect(validateWizard(baseForm({ eventImage: "", eventImagePreview: "blob:x" })).ok).toBe(true);
    expect(validateWizard(baseForm({ eventImage: "", eventImageFile: { name: "a.jpg" } })).ok).toBe(true);
  });

  it("requires state and end date (the database needs both)", () => {
    const r = validateWizard(baseForm({ state: "", endDate: "" }));
    expect(r.fields.state).toBeDefined();
    expect(r.fields.endDate).toBeDefined();
  });

  it("flags an end before the start", () => {
    const r = validateWizard(baseForm({ startDate: futureDate(10), endDate: futureDate(9) }));
    expect(r.fields.endDate).toMatch(/end/i);
  });

  it("uses the event's own time zone for the past-start check", () => {
    // 10:00 UTC is 11:00 in Lagos (UTC+1).
    const now = new Date("2027-01-16T10:00:00Z");
    const past = validateWizard(baseForm({ startDate: "2027-01-16", startTime: "10:30", endDate: "2027-01-17" }), { now });
    expect(past.fields.startDate).toMatch(/passed/i);
    const ok = validateWizard(baseForm({ startDate: "2027-01-16", startTime: "11:30", endDate: "2027-01-17" }), { now });
    expect(ok.fields.startDate).toBeUndefined();
  });

  it("skips the past-start check when the server says dates are locked", () => {
    const r = validateWizard(baseForm({ startDate: "2020-01-01", endDate: "2020-01-02" }), {
      editRules: { fields: { dates: "flow:reschedule" } },
    });
    expect(r.fields.startDate).toBeUndefined();
  });

  it("requires platform and an https link for virtual events", () => {
    const r = validateWizard(baseForm({ eventType: "virtual", virtualPlatform: "", meetingLink: "http://zoom.us/j/1" }));
    expect(r.fields.virtualPlatform).toBeDefined();
    expect(r.fields.meetingLink).toMatch(/https/);
  });
});

describe("validateWizard: tickets", () => {
  it("requires at least one tier and at most the tier limit", () => {
    expect(validateWizard(baseForm({ tickets: [] })).fields.tickets).toBeDefined();
    const many = Array.from({ length: DEFAULT_LIMITS.maxTiers + 1 }, (_, i) => ({ id: String(i), tierName: `T${i}`, price: "500", quantity: 1 }));
    expect(validateWizard(baseForm({ tickets: many })).fields.tickets).toMatch(/at most/);
  });

  it("explains the paid minimum instead of just rejecting", () => {
    const r = validateWizard(baseForm({ tickets: [{ id: "a", tierName: "Tiny", price: "50", quantity: 5 }] }));
    expect(r.fields["tickets[0].price"]).toMatch(/₦100/);
    expect(r.fields["tickets[0].price"]).toMatch(/Free/);
  });

  it("catches empty, over-precise, malformed and too-large prices", () => {
    const f = (price) => validateWizard(baseForm({ tickets: [{ id: "a", tierName: "T", price, quantity: 5 }] })).fields["tickets[0].price"];
    expect(f("")).toMatch(/price/i);
    expect(f("2500.505")).toMatch(/decimal/i);
    expect(f("abc")).toBeDefined();
    expect(f("-10")).toMatch(/negative/i);
    expect(f("6000000")).toMatch(/highest/i);
  });

  it("checks quantity range and total per event", () => {
    const q = (quantity) => validateWizard(baseForm({ tickets: [{ id: "a", tierName: "T", price: "500", quantity }] })).fields["tickets[0].quantity"];
    expect(q(0)).toBeDefined();
    expect(q("")).toBeDefined();
    expect(q(2.5)).toBeDefined();
    expect(q(30001)).toMatch(/at most/);
    const two = [
      { id: "a", tierName: "A", price: "500", quantity: 20000 },
      { id: "b", tierName: "B", price: "500", quantity: 20000 },
    ];
    expect(validateWizard(baseForm({ tickets: two })).fields.tickets).toMatch(/in total/);
  });

  it("flags duplicate tier names ignoring case and spacing", () => {
    const r = validateWizard(
      baseForm({
        tickets: [
          { id: "a", tierName: "VIP", price: "500", quantity: 5 },
          { id: "b", tierName: " vip ", price: "900", quantity: 5 },
        ],
      }),
    );
    expect(r.fields["tickets[1].tierName"]).toMatch(/share this name/);
    expect(r.fields["tickets[0].tierName"]).toBeUndefined();
  });

  it("applies server editRules only when provided, and never guesses locks", () => {
    const initial = { tickets: [{ id: "a", tierName: "General", price: 7500, quantity: 100 }] };
    const edited = baseForm({ tickets: [{ id: "a", tierName: "General", price: "8000", quantity: "3" }] });
    expect(validateWizard(edited, { initial }).fields["tickets[0].price"]).toBeUndefined();

    const editRules = { tiers: { a: { priceLocked: true, minQuantity: 5, nameLocked: true } } };
    const r = validateWizard(edited, { initial, editRules });
    expect(r.fields["tickets[0].price"]).toMatch(/locked/);
    expect(r.fields["tickets[0].quantity"]).toMatch(/5/);

    const same = validateWizard(baseForm({ tickets: [{ id: "a", tierName: "General", price: "7500", quantity: "5" }] }), { initial, editRules });
    expect(same.ok).toBe(true);
  });

  it("compares locked prices in kobo when the original has priceKobo", () => {
    const initial = { tickets: [{ id: "a", tierName: "General", priceKobo: 750000 }] };
    const editRules = { tiers: { a: { priceLocked: true } } };
    const ok = validateWizard(baseForm({ tickets: [{ id: "a", tierName: "General", price: "7500.00", quantity: 5 }] }), { initial, editRules });
    expect(ok.fields["tickets[0].price"]).toBeUndefined();
  });
});

describe("validateWizard: capacity and payout", () => {
  it("lets maxAttendees stay blank and checks it against tier totals", () => {
    expect(validateWizard(baseForm({ maxAttendees: "" })).ok).toBe(true);
    expect(validateWizard(baseForm({ maxAttendees: 0 })).ok).toBe(true);
    const r = validateWizard(baseForm({ maxAttendees: "50" })); // tiers total 100
    expect(r.fields.maxAttendees).toMatch(/100/);
    expect(validateWizard(baseForm({ maxAttendees: "abc" })).fields.maxAttendees).toBeDefined();
    expect(validateWizard(baseForm({ maxAttendees: "150" })).ok).toBe(true);
  });

  it("respects what is already sold or reserved (committed) for maxAttendees", () => {
    const editRules = { tiers: { a: { committed: 130 } } };
    const r = validateWizard(baseForm({ maxAttendees: "120" }), { editRules });
    expect(r.fields.maxAttendees).toMatch(/130/);
  });

  it("validates the subaccount format only when something is entered", () => {
    expect(validateWizard(baseForm({ paystackSubaccountCode: "ACCT_abc12345" })).ok).toBe(true);
    expect(validateWizard(baseForm({ paystackSubaccountCode: "nope" })).fields.paystackSubaccountCode).toMatch(/ACCT_/);
    expect(validateWizard(baseForm({ paystackSubaccountCode: "ACCT_a1" })).ok).toBe(true);
  });
});

describe("validateWizard: contract-driven rules (editRules, limits, grandfathering)", () => {
  const serverLimits = {
    title: { min: 3, max: 120 }, description: { min: 10, max: 5000 }, categories: ["Music", "Tech"],
    tiersMax: 3, tierName: { min: 1, max: 100 }, tierDescriptionMax: 255, quantityMax: 500, showCapacityMax: 600,
    priceMinPaidKobo: 50000, priceMaxKobo: 100000000, freeTicketsPerEmailPerEvent: 0, tagsMax: 5,
    tagLength: { min: 1, max: 20 }, maxDurationDays: 2, termsVersion: "2026-11",
  };

  it("converts the server's limits object into the validator's flat limits", () => {
    const l = limitsFromServer(serverLimits);
    expect(l.titleMax).toBe(120);
    expect(l.maxTiers).toBe(3);
    expect(l.maxQuantity).toBe(500);
    expect(l.maxTicketsPerEvent).toBe(600);
    expect(l.minPaidPriceKobo).toBe(50000);
    expect(l.tagMax).toBe(20);
    expect(l.categories).toEqual(["Music", "Tech"]);
    expect(l.freeTicketsEnabled).toBe(false);
    expect(l.termsVersion).toBe("2026-11");
    expect(limitsFromServer({}).freeTicketsEnabled).toBeUndefined();
    expect(limitsFromServer(undefined)).toEqual({});
  });

  it("uses the server limits: free disabled, minimum price, category list, event length", () => {
    const limits = limitsFromServer(serverLimits);
    const free = validateWizard(baseForm({ tickets: [{ id: "a", tierName: "F", price: "0", quantity: 5 }] }), { limits });
    expect(free.fields["tickets[0].price"]).toMatch(/not available/);
    const cheap = validateWizard(baseForm({ tickets: [{ id: "a", tierName: "T", price: "200", quantity: 5 }] }), { limits });
    expect(cheap.fields["tickets[0].price"]).toMatch(/₦500/);
    expect(validateWizard(baseForm({ category: "Sports" }), { limits }).fields.category).toMatch(/list/);
    const long = validateWizard(baseForm({ startDate: futureDate(10), endDate: futureDate(14) }), { limits });
    expect(long.fields.endDate).toMatch(/2 days/);
  });

  it("grandfathers values the person did not change (older events are not blocked)", () => {
    const limits = limitsFromServer(serverLimits);
    const initial = {
      eventTitle: "Hi", category: "Sports",
      tickets: [{ id: "a", tierName: "Cheap", priceKobo: 5000 }],
    };
    const r = validateWizard(
      baseForm({ eventTitle: "Hi", category: "Sports", tickets: [{ id: "a", tierName: "Cheap", price: "50", quantity: 5 }] }),
      { limits, initial },
    );
    expect(r.fields.eventTitle).toBeUndefined();
    expect(r.fields.category).toBeUndefined();
    expect(r.fields["tickets[0].price"]).toBeUndefined();
    // changing it brings the limit back
    const changed = validateWizard(baseForm({ eventTitle: "Yo", category: "Sports" }), { limits, initial });
    expect(changed.fields.eventTitle).toMatch(/at least 3/);
  });

  it("treats non-editable dates as read-only (no past-date error on a locked event)", () => {
    const r = validateWizard(baseForm({ startDate: "2020-01-01", endDate: "2020-01-02" }), {
      editRules: { fields: { dates: "locked" } },
    });
    expect(r.fields.startDate).toBeUndefined();
    expect(r.fields.endDate).toBeUndefined();
  });

  it("blocks removing a tier the server says has orders, naming it", () => {
    const initial = { tickets: [{ id: "a", tierName: "VIP" }, { id: "b", tierName: "General" }] };
    const editRules = { tiers: { a: { canRemove: false, committed: 3 }, b: { canRemove: true } } };
    const r = validateWizard(baseForm({ tickets: [{ id: "b", tierName: "General", price: "500", quantity: 5 }] }), { initial, editRules });
    expect(r.fields.tickets).toMatch(/VIP/);
  });

  it("checks fee bearer values and its lock", () => {
    expect(validateWizard(baseForm({ feeBearer: "buyer" })).ok).toBe(true);
    expect(validateWizard(baseForm({ feeBearer: "organizer" })).ok).toBe(true);
    expect(validateWizard(baseForm({ feeBearer: "nobody" })).fields.feeBearer).toBeDefined();
    const locked = validateWizard(baseForm({ feeBearer: "organizer" }), {
      editRules: { fields: { feeBearer: "locked" } }, initial: { feeBearer: "buyer" },
    });
    expect(locked.fields.feeBearer).toMatch(/locked/);
  });

  it("locks the event type when the server says orders exist", () => {
    const r = validateWizard(baseForm({ eventType: "virtual", virtualPlatform: "Zoom", meetingLink: "https://zoom.us/j/1" }), {
      editRules: { fields: { eventType: "locked" } }, initial: { eventType: "physical" },
    });
    expect(r.fields.eventType).toMatch(/locked/);
  });

  it("when publishing, needs the current terms and payout readiness for paid tiers only", () => {
    const limits = { termsVersion: "2026-11" };
    const payout = { required: true, ready: false, reasons: ["No payout account"] };
    const notAccepted = validateWizard(baseForm(), { limits, publishing: true, payout });
    expect(notAccepted.fields.termsVersion).toBeDefined();
    expect(notAccepted.fields.payout).toMatch(/payout/i);
    expect(notAccepted.firstStep).toBe(4);
    const ok = validateWizard(baseForm({ termsVersion: "2026-11" }), { limits, publishing: true, payout: { ready: true } });
    expect(ok.ok).toBe(true);
    const freeOnly = validateWizard(
      baseForm({ termsVersion: "2026-11", tickets: [{ id: "a", tierName: "Free", price: "0", quantity: 5 }] }),
      { limits, publishing: true, payout },
    );
    expect(freeOnly.fields.payout).toBeUndefined();
    // drafting never asks for terms or payout
    expect(validateWizard(baseForm(), { limits, payout }).ok).toBe(true);
  });
});

describe("validateWizard: where to send the person", () => {
  it("reports the earliest step that has an error", () => {
    const r = validateWizard(baseForm({ eventTitle: "", tickets: [] }));
    expect(r.firstStep).toBe(1);
    expect(r.firstPath).toBe("eventTitle");
    expect(r.stepsWithErrors).toEqual([1, 3]);
  });

  it("maps field paths to wizard steps", () => {
    expect(stepForField("eventImage")).toBe(1);
    expect(stepForField("endDate")).toBe(2);
    expect(stepForField("venueName")).toBe(2);
    expect(stepForField("tickets[2].price")).toBe(3);
    expect(stepForField("tickets")).toBe(3);
    expect(stepForField("maxAttendees")).toBe(4);
    expect(stepForField("paystackSubaccountCode")).toBe(4);
  });
});

describe("path helpers", () => {
  it("translates between form paths and server paths and back", () => {
    expect(toServerPath("tickets[1].price")).toBe("ticketTiers[1].priceKobo");
    expect(toServerPath("tickets[1].tierName")).toBe("ticketTiers[1].tierName");
    expect(toServerPath("tickets")).toBe("ticketTiers");
    expect(toServerPath("eventTitle")).toBe("eventTitle");
    ["tickets[0].price", "tickets[3].quantity", "tickets", "endDate"].forEach((p) => {
      expect(fromServerPath(toServerPath(p))).toBe(p);
    });
  });

  it("produces the legacy keys the current step components read", () => {
    expect(toLegacyErrorMap({ "tickets[0].price": "x", "tickets[2].tierName": "y", eventTitle: "z", tickets: "w" })).toEqual({
      ticket_0_price: "x",
      ticket_2_tierName: "y",
      eventTitle: "z",
      tickets: "w",
    });
  });
});

describe("hasPaidTier", () => {
  it("is true only when some tier costs money", () => {
    expect(hasPaidTier([{ price: "7500" }])).toBe(true);
    expect(hasPaidTier([{ price: "0" }, { isFree: true, price: 5000 }])).toBe(false);
    expect(hasPaidTier([])).toBe(false);
  });
});

describe("wallClockKey", () => {
  it("renders the wall clock in the given zone, never as 24:xx", () => {
    expect(wallClockKey("Africa/Lagos", new Date("2027-01-16T10:00:00Z"))).toBe("2027-01-16T11:00");
    expect(wallClockKey("UTC", new Date("2027-01-16T10:00:00Z"))).toBe("2027-01-16T10:00");
    expect(wallClockKey("Africa/Lagos", new Date("2027-01-16T23:30:00Z"))).toBe("2027-01-17T00:30");
  });
});
