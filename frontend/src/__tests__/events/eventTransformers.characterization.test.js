// frontend/src/__tests__/events/eventTransformers.characterization.test.js
//
// CHARACTERIZATION TESTS: these pin what the code does TODAY, bugs included,
// so that each fix shows up as an intentional, reviewed change to a test.
// Every test names the finding it documents. When a finding is fixed, change
// the expectation in the same commit and keep the finding id in the title.
//
// Time-zone note: most tests pass in any zone. Tests marked LAGOS compare with
// a snapshot generated under TZ=Africa/Lagos and are skipped elsewhere. To run
// them in Git Bash:  TZ=Africa/Lagos npx jest src/__tests__/events

import {
  transformEventToFormData,
  prepareEventPayload,
} from "@/app/events/create-events/utils/eventTransformers";
import serverEvent from "../../__fixtures__/server-event.fixture.json";
import formCreate from "../../__fixtures__/form-create.fixture.json";
import createSnapshot from "../../__fixtures__/payload-create.current.json";
import updateSnapshot from "../../__fixtures__/payload-update.current.json";

const OFFSET_MIN = new Date(2027, 0, 16, 12).getTimezoneOffset();
const lagosIt = OFFSET_MIN === -60 ? it : it.skip;

describe("CHAR prepareEventPayload: shape on the wire today", () => {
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
      "maxAttendees",
      "tags",
      "tickets",
    ]);
  });

  it("E3: the tier list is named 'tickets' (the Go create request binds 'ticketTiers')", () => {
    expect(payload.tickets).toHaveLength(2);
    expect(payload.ticketTiers).toBeUndefined();
  });

  it("E1: tiers never carry soldCount, so the server binds Sold=0 on every edit", () => {
    payload.tickets.forEach((t) => {
      expect(Object.keys(t)).toEqual([
        "id",
        "tierName",
        "description",
        "price",
        "quantity",
      ]);
      expect(t.soldCount).toBeUndefined();
      expect(t.isFree).toBeUndefined();
    });
  });

  it("E8: the payout subaccount code and the timezone are dropped", () => {
    expect(formCreate.paystackSubaccountCode).toBe("ACCT_fixture001");
    expect(payload.paystackSubaccountCode).toBeUndefined();
    expect(payload.timezone).toBeUndefined();
  });

  it("E7: the 2nd/3rd arguments (new image URL, edit flag) are ignored", () => {
    const withNullImage = { ...formCreate, eventImage: null };
    expect(
      prepareEventPayload(withNullImage, "https://new.example/x.jpg", true)
        .eventImage,
    ).toBeNull();
  });

  it("E6: temp- ids are passed straight to the server", () => {
    expect(payload.tickets[1].id).toBe("temp-1700000000000");
  });

  it("D1: prices are naira numbers, and naira*100 truncates (the server does this)", () => {
    expect(
      prepareEventPayload({
        ...formCreate,
        tickets: [{ tierName: "x", price: "19.99", quantity: 1 }],
      }).tickets[0].price,
    ).toBe(19.99);
    expect(Math.trunc(19.99 * 100)).toBe(1998);
  });

  it("E4: empty venue fields become null, but the database columns are NOT NULL", () => {
    const p = prepareEventPayload({
      ...formCreate,
      venueName: "",
      venueAddress: "",
      city: "",
      state: "",
    });
    expect(p.venueName).toBeNull();
    expect(p.venueAddress).toBeNull();
    expect(p.city).toBeNull();
    expect(p.state).toBeNull();
  });

  it("F514: a missing end date becomes null even though the API requires it", () => {
    expect(
      prepareEventPayload({ ...formCreate, endDate: "", endTime: "" }).endDate,
    ).toBeNull();
  });

  it("maxAttendees: blank -> null, text number -> number", () => {
    expect(
      prepareEventPayload({ ...formCreate, maxAttendees: "" }).maxAttendees,
    ).toBeNull();
    expect(
      prepareEventPayload({ ...formCreate, maxAttendees: "50" }).maxAttendees,
    ).toBe(50);
  });

  it("D8: instants are built from the BROWSER's zone, not the event's zone", () => {
    expect(payload.startDate).toBe(new Date("2027-01-16T18:00").toISOString());
    expect(payload.endDate).toBe(new Date("2027-01-17T01:00").toISOString());
  });

  it("a time without a date yields null (nothing is sent)", () => {
    expect(
      prepareEventPayload({ ...formCreate, startDate: "", startTime: "10:00" })
        .startDate,
    ).toBeNull();
  });

  lagosIt("LAGOS: matches the committed create snapshot", () => {
    expect(payload).toEqual(createSnapshot.payload);
    expect(payload.startDate).toBe("2027-01-16T17:00:00.000Z");
  });
});

describe("CHAR transformEventToFormData: server event -> form", () => {
  const form = transformEventToFormData(serverEvent);

  it("maps core fields and splits the instant into date and time parts", () => {
    expect(form.id).toBe(serverEvent.id);
    expect(form.organizerId).toBe(serverEvent.organizerId);
    expect(form.eventTitle).toBe("Fixture Night Live");
    expect(form.startDate).toBe("2027-01-16"); // UTC date of 17:00Z
    expect(form.endDate).toBe("2027-01-17"); // UTC date of 00:00Z
  });

  it("E8: drops paystackSubaccountCode, so edit mode shows it blank", () => {
    expect(serverEvent.paystackSubaccountCode).toBe("ACCT_fixture001");
    expect(form.paystackSubaccountCode).toBeUndefined();
  });

  it("keeps soldCount and derives isFree from price === 0", () => {
    expect(form.tickets[0].soldCount).toBe(5);
    expect(form.tickets[0].isFree).toBe(false);
    const free = transformEventToFormData({
      ...serverEvent,
      tickets: [{ id: "x", tierName: "F", price: 0, quantity: 3 }],
    });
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
});

describe("CHAR D8/F518: the edit form transforms the event TWICE", () => {
  // useEvent() already returns transformEventToFormData(response); useEventForm
  // then calls transformEventToFormData(eventData) on that form-shaped object.
  const first = transformEventToFormData(serverEvent);
  const second = transformEventToFormData(first);

  it("the second pass replaces the real times with the local rendering of midnight UTC", () => {
    expect(second.startTime).toBe(
      new Date("2027-01-16").toTimeString().slice(0, 5),
    );
    expect(second.endTime).toBe(
      new Date("2027-01-17").toTimeString().slice(0, 5),
    );
    expect(second.startTime).not.toBe(first.startTime);
  });

  it("saving without touching the times moves the event (a second pass always changes the instant)", () => {
    const original = new Date(serverEvent.startDate).toISOString();
    // In zones far ahead of UTC the UTC date and the local date differ, so even the
    // first pass already shifts the day (F518 below). Elsewhere one pass is lossless.
    const localDate = new Date(serverEvent.startDate).toLocaleDateString(
      "en-CA",
    );
    if (localDate === serverEvent.startDate.slice(0, 10)) {
      expect(prepareEventPayload(first).startDate).toBe(original);
    }
    expect(prepareEventPayload(second).startDate).not.toBe(original);
  });

  it("the second pass keeps ids and prices", () => {
    expect(second.tickets[0].id).toBe(serverEvent.tickets[0].id);
    expect(second.tickets[0].price).toBe(7500);
  });

  lagosIt(
    "LAGOS: an 18:00 event is saved back at 01:00 (17 hours earlier)",
    () => {
      expect(first.startTime).toBe("18:00");
      expect(second.startTime).toBe("01:00");
      expect(prepareEventPayload(second).startDate).toBe(
        "2027-01-16T00:00:00.000Z",
      );
      expect(prepareEventPayload(second).startDate).toBe(
        updateSnapshot.payload.startDate,
      );
    },
  );
});

describe("CHAR F518: the first pass mixes a UTC date with a local time", () => {
  it("near midnight, zones ahead of UTC save the event a day early", () => {
    const night = {
      ...serverEvent,
      startDate: "2027-01-16T23:30:00Z",
      endDate: "2027-01-17T02:00:00Z",
    };
    const resaved = prepareEventPayload(
      transformEventToFormData(night),
    ).startDate;
    if (OFFSET_MIN < 0) {
      expect(resaved).toBe("2027-01-15T23:30:00.000Z");
    } else {
      expect(resaved).toBe("2027-01-16T23:30:00.000Z");
    }
  });
});
