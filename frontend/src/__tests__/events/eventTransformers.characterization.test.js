// frontend/src/__tests__/events/eventTransformers.characterization.test.js
//
// Characterization tests: they pin what the code does so that every change shows
// up as an intentional, reviewed edit to a test. Each test names its finding id.
// M1-a changed three things on purpose (marked FIXED): E7 (new image URL reaches
// the payload), D8/E12 (times built from the event's zone, never converted twice),
// and the payload now carries `timezone`. Everything else is still pinned as-is.
// These tests pass in every browser time zone.

import {
  transformEventToFormData,
  prepareEventPayload,
  isServerTierId,
} from "@/app/events/create-events/utils/eventTransformers";
import serverEvent from "./fixtures/server-event.fixture.json";
import formCreate from "./fixtures/form-create.fixture.json";
import createSnapshot from "./fixtures/payload-create.current.json";
import updateSnapshot from "./fixtures/payload-update.current.json";

describe("CHAR prepareEventPayload: shape on the wire", () => {
  const payload = prepareEventPayload(formCreate);

  it("sends exactly these top-level keys", () => {
    expect(Object.keys(payload)).toEqual([
      "organizerId",
      "eventTitle",
      "eventDescription",
      "category",
      "eventType",
      "eventImage",
      "venueName",
      "venueAddress",
      "city",
      "state",
      "country",
      "virtualPlatform",
      "meetingLink",
      "startDate",
      "endDate",
      "timezone",
      "maxAttendees",
      "tags",
      "tickets",
    ]);
  });

  it("E3: the tier list is named 'tickets' (the Go create request binds 'ticketTiers'; moves at M2)", () => {
    expect(payload.tickets).toHaveLength(2);
    expect(payload.ticketTiers).toBeUndefined();
  });

  it("E1: tiers never carry soldCount, so the server binds Sold=0 on every edit (backend fix H2)", () => {
    payload.tickets.forEach((t) => {
      expect(Object.keys(t)).toEqual(["id", "tierName", "description", "price", "quantity"]);
      expect(t.soldCount).toBeUndefined();
      expect(t.isFree).toBeUndefined();
    });
  });

  it("E8: the payout subaccount code is still dropped (moves at M2); the timezone is now sent", () => {
    expect(formCreate.paystackSubaccountCode).toBe("ACCT_fixture001");
    expect(payload.paystackSubaccountCode).toBeUndefined();
    expect(payload.timezone).toBe("Africa/Lagos");
  });

  it("FIXED E7: an image URL uploaded during this submit wins over the form's image", () => {
    const withNullImage = { ...formCreate, eventImage: null };
    expect(prepareEventPayload(withNullImage, "https://new.example/x.jpg").eventImage).toBe("https://new.example/x.jpg");
    expect(prepareEventPayload(withNullImage, "https://new.example/x.jpg", true).eventImage).toBe("https://new.example/x.jpg");
  });

  it("E7: without an uploaded URL the form's own image is sent unchanged", () => {
    expect(prepareEventPayload(formCreate).eventImage).toBe(formCreate.eventImage);
    expect(prepareEventPayload({ ...formCreate, eventImage: null }).eventImage).toBeNull();
    expect(prepareEventPayload(formCreate, "").eventImage).toBe(formCreate.eventImage);
  });

  it("FIXED E6: only ids the server issued are sent, and only on an update", () => {
    // update (the default): a real server id is kept, the form's "temp-..." key is dropped (a tier without id is a NEW tier)
    expect(payload.tickets[0].id).toBe("44444444-4444-4444-8444-444444444441");
    expect(payload.tickets[1].id).toBeUndefined();
    // create: the server assigns every id, so none is sent
    const created = prepareEventPayload(formCreate, undefined, { isUpdate: false });
    created.tickets.forEach((t) => expect(t.id).toBeUndefined());
  });

  it("FIXED E6: ids that merely look odd are dropped (client keys, numbers, empty, malformed)", () => {
    const ids = ["temp-123", "123", "", null, undefined, 42, "not-a-uuid", "44444444-4444-4444-8444-44444444444"];
    ids.forEach((id) => {
      const p = prepareEventPayload({ ...formCreate, tickets: [{ id, tierName: "x", price: 100, quantity: 1 }] });
      expect(p.tickets[0].id).toBeUndefined();
    });
    expect(isServerTierId("AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE")).toBe(true);
  });

  it("an existing tier keeps its id when its name, price or quantity are edited (so the server updates it, not deletes it)", () => {
    const id = "33333333-3333-4333-8333-333333333331";
    const p = prepareEventPayload({ ...formCreate, tickets: [{ id, tierName: "Renamed", price: 8000, quantity: 120 }] });
    expect(p.tickets[0]).toMatchObject({ id, tierName: "Renamed", price: 8000, quantity: 120 });
  });

  it("D1: prices are naira numbers, and naira*100 truncates (the server does this; moves to kobo at M2)", () => {
    expect(prepareEventPayload({ ...formCreate, tickets: [{ tierName: "x", price: "19.99", quantity: 1 }] }).tickets[0].price).toBe(19.99);
    expect(Math.trunc(19.99 * 100)).toBe(1998);
  });

  it("E4: empty venue fields become null, but the database columns are NOT NULL (backend M1-a)", () => {
    const p = prepareEventPayload({ ...formCreate, venueName: "", venueAddress: "", city: "", state: "" });
    expect(p.venueName).toBeNull();
    expect(p.venueAddress).toBeNull();
    expect(p.city).toBeNull();
    expect(p.state).toBeNull();
  });

  it("maxAttendees: blank -> null, text number -> number", () => {
    expect(prepareEventPayload({ ...formCreate, maxAttendees: "" }).maxAttendees).toBeNull();
    expect(prepareEventPayload({ ...formCreate, maxAttendees: "50" }).maxAttendees).toBe(50);
  });

  it("FIXED D8: instants carry an explicit offset built from the EVENT's zone, in any browser zone", () => {
    expect(payload.startDate).toBe("2027-01-16T18:00:00+01:00");
    expect(payload.endDate).toBe("2027-01-17T01:00:00+01:00");
    expect(new Date(payload.startDate).toISOString()).toBe("2027-01-16T17:00:00.000Z");
  });

  it("uses the form's timezone when it is set, and Lagos when it is missing or invalid", () => {
    expect(prepareEventPayload({ ...formCreate, timezone: "America/New_York" }).startDate).toBe("2027-01-16T18:00:00-05:00");
    expect(prepareEventPayload({ ...formCreate, timezone: undefined }).startDate).toBe("2027-01-16T18:00:00+01:00");
    expect(prepareEventPayload({ ...formCreate, timezone: "Nope/Zone" }).timezone).toBe("Africa/Lagos");
  });

  it("a missing end date is still null (the API requires it; wizard validator now blocks it); a missing end time means 23:59", () => {
    expect(prepareEventPayload({ ...formCreate, endDate: "", endTime: "" }).endDate).toBeNull();
    expect(prepareEventPayload({ ...formCreate, endTime: "" }).endDate).toBe("2027-01-17T23:59:00+01:00");
  });

  it("a time without a date yields null (nothing is sent)", () => {
    expect(prepareEventPayload({ ...formCreate, startDate: "", startTime: "10:00" }).startDate).toBeNull();
  });

  it("matches the committed create snapshot (identical in every zone; create mode sends no tier ids)", () => {
    expect(prepareEventPayload(formCreate, undefined, { isUpdate: false })).toEqual(createSnapshot.payload);
  });
});

describe("CHAR transformEventToFormData: server event -> form", () => {
  const form = transformEventToFormData(serverEvent);

  it("maps core fields and splits the instants in the event's zone", () => {
    expect(form.id).toBe(serverEvent.id);
    expect(form.organizerId).toBe(serverEvent.organizerId);
    expect(form.eventTitle).toBe("Fixture Night Live");
    expect(form.timezone).toBe("Africa/Lagos");
    expect(form.startDate).toBe("2027-01-16");
    expect(form.startTime).toBe("18:00");
    expect(form.endDate).toBe("2027-01-17");
    expect(form.endTime).toBe("01:00");
  });

  it("honours the event's own timezone when the server sends one", () => {
    const ny = transformEventToFormData({ ...serverEvent, timezone: "America/New_York" });
    expect(ny.timezone).toBe("America/New_York");
    expect(ny.startTime).toBe("12:00");
    expect(transformEventToFormData({ ...serverEvent, timezone: "Nope/Zone" }).timezone).toBe("Africa/Lagos");
  });

  it("E8: still drops paystackSubaccountCode, so edit mode shows it blank (moves at M2)", () => {
    expect(serverEvent.paystackSubaccountCode).toBe("ACCT_fixture001");
    expect(form.paystackSubaccountCode).toBeUndefined();
  });

  it("keeps soldCount and derives isFree from price === 0", () => {
    expect(form.tickets[0].soldCount).toBe(5);
    expect(form.tickets[0].isFree).toBe(false);
    const free = transformEventToFormData({ ...serverEvent, tickets: [{ id: "x", tierName: "F", price: 0, quantity: 3 }] });
    expect(free.tickets[0].isFree).toBe(true);
  });

  it("D1: prices stay naira numbers (19.99 stays 19.99)", () => {
    expect(form.tickets[1].price).toBe(19.99);
  });

  it("returns null for a missing event", () => {
    expect(transformEventToFormData(null)).toBeNull();
    expect(transformEventToFormData(undefined)).toBeNull();
  });

  it("maxAttendees null becomes 0 (a form value that means 'unlimited')", () => {
    expect(form.maxAttendees).toBe(0);
  });

  it("leaves dates blank when the server sends none", () => {
    const blank = transformEventToFormData({ ...serverEvent, startDate: null, endDate: undefined });
    expect(blank.startDate).toBe("");
    expect(blank.startTime).toBe("");
    expect(blank.endDate).toBe("");
  });
});

describe("FIXED E12: converting an already-converted form is a no-op", () => {
  // useEvent() returns transformEventToFormData(response) and useEventForm then
  // calls transformEventToFormData(eventData) on that form-shaped object.
  const first = transformEventToFormData(serverEvent);
  const second = transformEventToFormData(first);

  it("the second pass returns the same object, times intact", () => {
    expect(second).toBe(first);
    expect(second.startTime).toBe("18:00");
    expect(second.endTime).toBe("01:00");
  });

  it("saving without touching the times keeps the event's instants (any browser zone)", () => {
    const resaved = prepareEventPayload(second);
    expect(new Date(resaved.startDate).toISOString()).toBe(new Date(serverEvent.startDate).toISOString());
    expect(new Date(resaved.endDate).toISOString()).toBe(new Date(serverEvent.endDate).toISOString());
    expect(resaved).toEqual(updateSnapshot.payload);
    expect(resaved.startDate).toBe(prepareEventPayload(first).startDate);
  });

  it("keeps ids and prices", () => {
    expect(second.tickets[0].id).toBe(serverEvent.tickets[0].id);
    expect(second.tickets[0].price).toBe(7500);
  });

  it("does not mistake a server event for a form (a server instant is never a bare date plus a startTime)", () => {
    const again = transformEventToFormData(serverEvent);
    expect(again).not.toBe(serverEvent);
    expect(again.startDate).toBe("2027-01-16");
  });
});

describe("FIXED F518: dates and times come from the same zone", () => {
  it("a 23:30Z event is on the next day in Lagos and is re-saved as the same instant", () => {
    const night = { ...serverEvent, startDate: "2027-01-16T23:30:00Z", endDate: "2027-01-17T02:00:00Z" };
    const form = transformEventToFormData(night);
    expect(form.startDate).toBe("2027-01-17");
    expect(form.startTime).toBe("00:30");
    const resaved = prepareEventPayload(form).startDate;
    expect(new Date(resaved).toISOString()).toBe("2027-01-16T23:30:00.000Z");
  });

  it("survives a daylight-saving zone", () => {
    const summer = { ...serverEvent, timezone: "America/New_York", startDate: "2027-07-01T16:00:00Z", endDate: "2027-07-01T20:00:00Z" };
    const form = transformEventToFormData(summer);
    expect(form.startTime).toBe("12:00");
    expect(prepareEventPayload(form).startDate).toBe("2027-07-01T12:00:00-04:00");
  });
});
