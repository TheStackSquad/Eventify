import { zonedWallClockToRfc3339 } from "@/app/events/create-events/utils/eventTime";

/** Errors for steps 1 and 2 as { field: message }, in the order the fields appear. */
export function validateStep(step, data, { isEditMode = false, now = Date.now() } = {}) {
  const errors = {};
  const need = (field, message) => {
    if (!String(data[field] ?? "").trim()) errors[field] = message;
  };
  if (step === 1) {
    need("eventTitle", "Give your event a title.");
    need("eventDescription", "Describe your event.");
    need("category", "Choose a category.");
    if (!data.eventImage && !data.eventImagePreview && !data.eventImageFile) errors.eventImage = "Add a cover image.";
  }
  if (step === 2) {
    need("startDate", "Choose the start date.");
    need("startTime", "Choose the start time.");
    need("endDate", "Choose the end date.");
    const at = (date, time) => Date.parse(zonedWallClockToRfc3339(date, time, data.timezone) ?? "");
    const start = at(data.startDate, data.startTime);
    const end = at(data.endDate, data.endTime || "23:59");
    if (!isEditMode && start <= now) errors.startTime = "The start must be in the future.";
    if (end <= start) errors.endDate = "The event must end after it starts.";
    if (data.eventType === "virtual") {
      need("virtualPlatform", "Name the platform.");
      if (!/^https?:\/\/\S+$/.test(String(data.meetingLink ?? "").trim())) errors.meetingLink = "Enter a link that starts with https://";
    } else {
      need("venueName", "Enter the venue name.");
      need("venueAddress", "Enter the venue address.");
      need("city", "Enter the city.");
      need("state", "Enter the state.");
    }
  }
  return errors;
}
