// frontend/src/__tests__/events/validateEventForm.characterization.test.js
//
// Pins today's validateEventForm (services/eventServices.js), holes included.
// The wizard will move to validateWizard; this file stays until the old
// validator is deleted, so the change is deliberate and reviewed.

import { validateEventForm } from "@/app/events/create-events/services/eventServices";
import { transformEventToFormData } from "@/app/events/create-events/utils/eventTransformers";
import serverEvent from "./fixtures/server-event.fixture.json";

// eventServices imports the axios instance; these tests never call the network.
jest.mock("@/axiosConfig/axios", () => ({ frontendInstance: {} }));

const futureDate = (days) =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

const base = (over = {}) => ({
  eventTitle: "T",
  eventDescription: "D",
  category: "Music",
  eventType: "physical",
  startDate: futureDate(10),
  startTime: "18:00",
  endDate: "",
  endTime: "",
  venueName: "V",
  city: "C",
  state: "",
  eventImage: "https://example.com/x.jpg",
  tickets: [{ id: "a", tierName: "GA", price: 5000, quantity: 10 }],
  ...over,
});

const keys = (r) => Object.keys(r.errorMap);

describe("CHAR validateEventForm: what it lets through today", () => {
  it("F514: a form with no end date and no state is valid (the API/DB need both)", () => {
    expect(validateEventForm(base()).isValid).toBe(true);
  });

  it("F514: a start date in the past is only caught when an end date is also set", () => {
    expect(validateEventForm(base({ startDate: "2020-01-01" })).isValid).toBe(
      true,
    );
    const withEnd = validateEventForm(
      base({ startDate: "2020-01-01", endDate: "2020-01-02" }),
    );
    expect(keys(withEnd)).toEqual(["startDate"]);
  });

  it("E5-adjacent: a free tier (price 0) passes the client check", () => {
    expect(
      validateEventForm(
        base({ tickets: [{ id: "a", tierName: "F", price: 0, quantity: 5 }] }),
      ).isValid,
    ).toBe(true);
  });

  it("price as a text number passes (no type check)", () => {
    expect(
      validateEventForm(
        base({
          tickets: [{ id: "a", tierName: "F", price: "5000", quantity: 5 }],
        }),
      ).isValid,
    ).toBe(true);
  });

  it("an upload preview alone counts as having an image", () => {
    expect(
      validateEventForm(base({ eventImage: "", eventImagePreview: "blob:x" }))
        .isValid,
    ).toBe(true);
  });
});

describe("CHAR validateEventForm: the rules that do fire", () => {
  it("negative price, zero capacity, end before start, virtual without a link, no image", () => {
    expect(
      keys(
        validateEventForm(
          base({
            tickets: [{ id: "a", tierName: "F", price: -1, quantity: 5 }],
          }),
        ),
      ),
    ).toContain("ticket_0_price");
    expect(
      keys(
        validateEventForm(
          base({
            tickets: [{ id: "a", tierName: "GA", price: 5, quantity: 0 }],
          }),
        ),
      ),
    ).toContain("ticket_0_quantity");
    expect(keys(validateEventForm(base({ endDate: futureDate(5) })))).toContain(
      "endDate",
    );
    expect(keys(validateEventForm(base({ eventType: "virtual" })))).toContain(
      "meetingLink",
    );
    expect(keys(validateEventForm(base({ eventImage: "" })))).toContain(
      "eventImage",
    );
  });
});

describe("CHAR validateEventForm: edit-mode rules depend on initialData", () => {
  const initial = {
    startDate: "2030-01-01T10:00:00Z",
    tickets: [
      { id: "a", tierName: "GA", price: 5000, quantity: 10, soldCount: 4 },
    ],
  };

  it("price locked on a tier with sales; capacity cannot drop below sold; a sold tier cannot be removed", () => {
    expect(
      keys(
        validateEventForm(
          base({
            tickets: [{ id: "a", tierName: "GA", price: 6000, quantity: 10 }],
          }),
          initial,
        ),
      ),
    ).toContain("ticket_0_price");
    expect(
      keys(
        validateEventForm(
          base({
            tickets: [{ id: "a", tierName: "GA", price: 5000, quantity: 3 }],
          }),
          initial,
        ),
      ),
    ).toContain("ticket_0_quantity");
    expect(
      keys(
        validateEventForm(
          base({
            tickets: [{ id: "b", tierName: "New", price: 5000, quantity: 3 }],
          }),
          initial,
        ),
      ),
    ).toContain("tickets");
  });

  it("U-bug: ANY non-null initialData switches the validator into edit mode (create mode passes INITIAL_FORM_DATA)", () => {
    const createModeInitial = {
      tickets: [{ id: "a", price: 5000, soldCount: 2 }],
    };
    const r = validateEventForm(
      base({ tickets: [{ id: "a", tierName: "GA", price: 1, quantity: 10 }] }),
      createModeInitial,
    );
    expect(keys(r)).toContain("ticket_0_price");
  });

  it("F522: the event-level date lock reads initialData.soldCount, which the transformer never sets, so it never fires", () => {
    const initialFromServer = transformEventToFormData(serverEvent);
    expect(initialFromServer.soldCount).toBeUndefined();
    const moved = base({
      startDate: futureDate(20),
      endDate: futureDate(21),
      tickets: initialFromServer.tickets.map((t) => ({ ...t })),
    });
    const r = validateEventForm(moved, initialFromServer);
    expect(r.errorMap.startDate).toBeUndefined();
  });
});
