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
  if (step === 3) {
    const tickets = data.tickets ?? [];
    if (!tickets.length) errors.tickets = "Add at least one ticket type.";
    if (tickets.length > 10) errors.tickets = "Use 10 ticket types or fewer.";
    const names = new Set();
    tickets.forEach((ticket, i) => {
      const sold = ticket.soldCount || 0;
      const name = String(ticket.tierName ?? "").trim().toLowerCase();
      const price = Number(ticket.price);
      const quantity = Number(ticket.quantity);
      if (!name) errors[`ticket_${i}_tierName`] = "Name this ticket type.";
      else if (names.has(name)) errors[`ticket_${i}_tierName`] = "Each ticket type needs its own name.";
      names.add(name);
      // A sold ticket type keeps its price: the server refuses changes, so it is not checked again.
      if (!sold) {
        if (ticket.price === "" || ticket.price == null) errors[`ticket_${i}_price`] = "Enter a price.";
        else if (!(price >= 100)) errors[`ticket_${i}_price`] = "The lowest price is ₦100. Free tickets are coming later.";
        else if (price > 5000000) errors[`ticket_${i}_price`] = "The highest price is ₦5,000,000.";
      }
      if (!Number.isInteger(quantity) || quantity < 1) errors[`ticket_${i}_quantity`] = "Enter how many tickets, at least 1.";
      else if (quantity < sold) errors[`ticket_${i}_quantity`] = `${sold} are already sold.`;
      else if (quantity > 30000) errors[`ticket_${i}_quantity`] = "The limit is 30,000.";
    });
  }
  return errors;
}
