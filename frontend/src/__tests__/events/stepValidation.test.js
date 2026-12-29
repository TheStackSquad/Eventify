import { validateStep } from "@/components/create-events/stepValidation";

const now = Date.parse("2027-01-01T00:00:00Z");
const good = { startDate: "2027-02-01", startTime: "18:00", endDate: "2027-02-01", endTime: "22:00", timezone: "Africa/Lagos", eventType: "physical", venueName: "Hall", venueAddress: "1 Road", city: "Ikeja", state: "Lagos" };

describe("validateStep", () => {
  it("accepts a complete date and place step", () => {
    expect(validateStep(2, good, { now })).toEqual({});
  });
  it("asks for a start time that was never chosen", () => {
    expect(validateStep(2, { ...good, startTime: "" }, { now }).startTime).toBe("Choose the start time.");
  });
  it("refuses an end before the start and a start in the past", () => {
    expect(validateStep(2, { ...good, endTime: "17:00" }, { now }).endDate).toBeDefined();
    expect(validateStep(2, { ...good, startDate: "2026-12-01" }, { now }).startTime).toBeDefined();
    expect(validateStep(2, { ...good, startDate: "2026-12-01", endDate: "2026-12-02" }, { now, isEditMode: true })).toEqual({});
  });
  it("lists the missing basics in screen order", () => {
    expect(Object.keys(validateStep(1, {}))).toEqual(["eventTitle", "eventDescription", "category", "eventImage"]);
  });
});
