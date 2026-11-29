// frontend/src/__tests__/events/eventTime.test.js
import {
  DEFAULT_TIME_ZONE,
  isValidTimeZone,
  offsetMinutesAt,
  zonedWallClockToRfc3339,
  instantToZonedParts,
} from "@/app/events/create-events/utils/eventTime";

describe("isValidTimeZone", () => {
  it("accepts IANA names and rejects junk", () => {
    expect(isValidTimeZone("Africa/Lagos")).toBe(true);
    expect(isValidTimeZone("America/New_York")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone(undefined)).toBe(false);
  });
  it("defaults to Lagos", () => {
    expect(DEFAULT_TIME_ZONE).toBe("Africa/Lagos");
  });
});

describe("offsetMinutesAt", () => {
  it("is fixed at +60 for Lagos and changes with DST elsewhere", () => {
    expect(
      offsetMinutesAt("Africa/Lagos", Date.parse("2027-01-16T12:00:00Z")),
    ).toBe(60);
    expect(
      offsetMinutesAt("Africa/Lagos", Date.parse("2027-07-16T12:00:00Z")),
    ).toBe(60);
    expect(
      offsetMinutesAt("America/New_York", Date.parse("2027-01-16T12:00:00Z")),
    ).toBe(-300);
    expect(
      offsetMinutesAt("America/New_York", Date.parse("2027-07-16T12:00:00Z")),
    ).toBe(-240);
    expect(
      offsetMinutesAt("Asia/Kolkata", Date.parse("2027-01-16T12:00:00Z")),
    ).toBe(330);
  });
  it("falls back to Lagos for an invalid zone", () => {
    expect(
      offsetMinutesAt("Nope/Zone", Date.parse("2027-01-16T12:00:00Z")),
    ).toBe(60);
  });
});

describe("zonedWallClockToRfc3339", () => {
  it("builds the instant from the EVENT's zone, whatever the browser zone is", () => {
    expect(zonedWallClockToRfc3339("2027-01-16", "18:00", "Africa/Lagos")).toBe(
      "2027-01-16T18:00:00+01:00",
    );
    expect(
      zonedWallClockToRfc3339("2027-01-16", "12:00", "America/New_York"),
    ).toBe("2027-01-16T12:00:00-05:00");
    expect(
      zonedWallClockToRfc3339("2027-07-01", "12:00", "America/New_York"),
    ).toBe("2027-07-01T12:00:00-04:00");
    expect(zonedWallClockToRfc3339("2027-01-16", "18:00", "Asia/Kolkata")).toBe(
      "2027-01-16T18:00:00+05:30",
    );
  });

  it("produces the same absolute instant as the zone's wall clock implies", () => {
    const s = zonedWallClockToRfc3339("2027-01-16", "18:00", "Africa/Lagos");
    expect(new Date(s).toISOString()).toBe("2027-01-16T17:00:00.000Z");
    const ny = zonedWallClockToRfc3339(
      "2027-07-01",
      "12:00",
      "America/New_York",
    );
    expect(new Date(ny).toISOString()).toBe("2027-07-01T16:00:00.000Z");
  });

  it("keeps midnight on the right day", () => {
    expect(zonedWallClockToRfc3339("2027-01-17", "00:30", "Africa/Lagos")).toBe(
      "2027-01-17T00:30:00+01:00",
    );
    expect(new Date("2027-01-17T00:30:00+01:00").toISOString()).toBe(
      "2027-01-16T23:30:00.000Z",
    );
  });

  it("handles the DST boundary in a DST zone (spring forward 2027-03-14 in New York)", () => {
    expect(
      zonedWallClockToRfc3339("2027-03-14", "01:30", "America/New_York"),
    ).toBe("2027-03-14T01:30:00-05:00");
    expect(
      zonedWallClockToRfc3339("2027-03-14", "03:30", "America/New_York"),
    ).toBe("2027-03-14T03:30:00-04:00");
  });

  it("returns null for missing or malformed input and impossible dates", () => {
    expect(zonedWallClockToRfc3339("", "18:00", "Africa/Lagos")).toBeNull();
    expect(
      zonedWallClockToRfc3339("2027-01-16", "", "Africa/Lagos"),
    ).toBeNull();
    expect(
      zonedWallClockToRfc3339("2027-01-16", "25:00", "Africa/Lagos"),
    ).toBeNull();
    expect(
      zonedWallClockToRfc3339("16/01/2027", "18:00", "Africa/Lagos"),
    ).toBeNull();
    expect(
      zonedWallClockToRfc3339("2027-02-31", "10:00", "Africa/Lagos"),
    ).toBeNull();
    expect(zonedWallClockToRfc3339(null, null, "Africa/Lagos")).toBeNull();
  });

  it("falls back to Lagos when the zone is unknown", () => {
    expect(zonedWallClockToRfc3339("2027-01-16", "18:00", "Nope/Zone")).toBe(
      "2027-01-16T18:00:00+01:00",
    );
    expect(zonedWallClockToRfc3339("2027-01-16", "18:00", undefined)).toBe(
      "2027-01-16T18:00:00+01:00",
    );
  });
});

describe("instantToZonedParts", () => {
  it("splits an instant into the zone's own date and time", () => {
    expect(instantToZonedParts("2027-01-16T17:00:00Z", "Africa/Lagos")).toEqual(
      { date: "2027-01-16", time: "18:00" },
    );
    expect(instantToZonedParts("2027-01-17T00:00:00Z", "Africa/Lagos")).toEqual(
      { date: "2027-01-17", time: "01:00" },
    );
    expect(instantToZonedParts("2027-01-16T23:30:00Z", "Africa/Lagos")).toEqual(
      { date: "2027-01-17", time: "00:30" },
    );
    expect(
      instantToZonedParts("2027-01-16T17:00:00Z", "America/New_York"),
    ).toEqual({ date: "2027-01-16", time: "12:00" });
  });

  it("reads offsets in the input as well as Z", () => {
    expect(
      instantToZonedParts("2027-01-16T18:00:00+01:00", "Africa/Lagos"),
    ).toEqual({ date: "2027-01-16", time: "18:00" });
  });

  it("returns null for missing or invalid input and never returns 24:00", () => {
    expect(instantToZonedParts(null, "Africa/Lagos")).toBeNull();
    expect(instantToZonedParts("", "Africa/Lagos")).toBeNull();
    expect(instantToZonedParts("not a date", "Africa/Lagos")).toBeNull();
    expect(instantToZonedParts("2027-01-16T23:00:00Z", "UTC").time).toBe(
      "23:00",
    );
    expect(instantToZonedParts("2027-01-16T00:00:00Z", "UTC").time).toBe(
      "00:00",
    );
  });

  it("round-trips with zonedWallClockToRfc3339 in several zones and seasons", () => {
    const cases = [
      ["Africa/Lagos", "2027-01-16", "18:00"],
      ["Africa/Lagos", "2027-12-31", "23:59"],
      ["America/New_York", "2027-07-01", "09:15"],
      ["Asia/Kolkata", "2027-03-01", "00:00"],
      ["Pacific/Auckland", "2027-01-16", "06:00"],
      ["Europe/London", "2027-06-30", "23:30"],
    ];
    cases.forEach(([zone, date, time]) => {
      const iso = zonedWallClockToRfc3339(date, time, zone);
      expect(instantToZonedParts(iso, zone)).toEqual({ date, time });
    });
  });
});
