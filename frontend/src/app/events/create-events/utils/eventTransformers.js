// frontend/src/app/events/create-events/utils/eventTransformers.js
import {
  DEFAULT_TIME_ZONE,
  isValidTimeZone,
  instantToZonedParts,
  zonedWallClockToRfc3339,
} from "./eventTime";

const FORM_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A ticket-tier id the SERVER issued. The form's own keys ("temp-123...", client-made UUIDs) are not. */
export const isServerTierId = (id) => typeof id === "string" && UUID_PATTERN.test(id);

// A form-shaped object has a plain date ("2027-01-16") AND a separate startTime.
// Converting one of those a second time would corrupt the times (E12), so the
// transformer returns it unchanged.
const isFormShaped = (event) =>
  typeof event?.startTime === "string" && FORM_DATE.test(String(event.startDate || ""));

/**
 * Transforms Backend Event data into the shape required by the React Form.
 * Maps Go Model JSON tags -> Frontend Form Field Names.
 * Dates and times are split in the EVENT's own time zone (never the browser's).
 * Idempotent: an already-transformed form object comes back unchanged (E12).
 */
export const transformEventToFormData = (event) => {
  if (!event) return null;
  if (isFormShaped(event)) return event;

  const timeZone = isValidTimeZone(event.timezone) ? event.timezone : DEFAULT_TIME_ZONE;
  const start = instantToZonedParts(event.startDate, timeZone);
  const end = instantToZonedParts(event.endDate, timeZone);

  return {
    // Identity
    id: event.id,
    organizerId: event.organizerId || event.userId,

    // Core Info (Check both Title and eventTitle for safety)
    eventTitle: event.eventTitle || event.title || "",
    eventDescription: event.eventDescription || event.description || "",
    category: event.category || "",
    eventType: event.eventType || "physical",

    // Dates & Times (wall clock in the event's zone)
    timezone: timeZone,
    startDate: start ? start.date : "",
    startTime: start ? start.time : "",
    endDate: end ? end.date : "",
    endTime: end ? end.time : "",

    // Location
    venueName: event.venueName || "",
    venueAddress: event.venueAddress || "",
    city: event.city || "",
    state: event.state || "",
    country: event.country || "",
    virtualPlatform: event.virtualPlatform || "",
    meetingLink: event.meetingLink || "",

    // Tickets (Crucial: Map Go "capacity" or "quantity" to form "quantity")
    tickets: (event.tickets || []).map((t) => ({
      id: t.id,
      tierName: t.tierName || t.name || "",
      price: Number(t.price || 0),
      quantity: Number(t.quantity || t.capacity || 0),
      description: t.description || "",
      soldCount: t.soldCount || 0,
      isFree: Number(t.price) === 0,
    })),

    // Media
    eventImage: event.eventImage || "",
    eventImagePreview: event.eventImage || "", // Use same URL for preview

    // Other
    tags: Array.isArray(event.tags) ? event.tags : [],
    maxAttendees: Number(event.maxAttendees || 0),
  };
};

/**
 * Transforms Form/UI data into the JSON payload the Go Backend expects.
 * @param formData  the wizard's form state
 * @param imageUrl  the URL of an image uploaded during this submit; it wins over formData.eventImage (E7)
 * @param options   { isUpdate } tier ids are sent only on an update and only when they are real server ids (E6):
 *                  an id the server did not issue ("temp-..." or a client UUID) makes the whole update a 400, and on
 *                  create the server assigns every id. A tier without an id is a NEW tier.
 */
export function prepareEventPayload(formData, imageUrl, { isUpdate = true } = {}) {
  const timeZone = isValidTimeZone(formData.timezone) ? formData.timezone : DEFAULT_TIME_ZONE;

  // Instants are built from the event's zone and carry an explicit offset (RFC 3339).
  // A missing start time means 00:00; a missing end time means the end of that day.
  const startDate = zonedWallClockToRfc3339(formData.startDate, formData.startTime || "00:00", timeZone);
  const endDate = zonedWallClockToRfc3339(formData.endDate, formData.endTime || "23:59", timeZone);

  return {
    organizerId: formData.organizerId,
    eventTitle: formData.eventTitle,
    eventDescription: formData.eventDescription,
    category: formData.category,
    eventType: formData.eventType,
    eventImage: typeof imageUrl === "string" && imageUrl ? imageUrl : formData.eventImage, // Maps to EventImageURL via json:"eventImage"
    venueName: formData.venueName || null,
    venueAddress: formData.venueAddress || null,
    city: formData.city || null,
    state: formData.state || null,
    country: formData.country || null,
    virtualPlatform: formData.virtualPlatform || null,
    meetingLink: formData.meetingLink || null,
    startDate,
    endDate,
    timezone: timeZone,
    maxAttendees: formData.maxAttendees ? Number(formData.maxAttendees) : null,
    tags: formData.tags || [],

    // Ticket Mapping: Aligning with Go's TicketTier JSON tags
    tickets: (formData.tickets || []).map((ticket) => ({
      id: isUpdate && isServerTierId(ticket.id) ? ticket.id : undefined,
      tierName: ticket.tierName, // json:"tierName"
      description: ticket.description || "",
      price: Number(ticket.price), // float64
      quantity: Number(ticket.quantity), // json:"quantity" (maps to Capacity in Go)
    })),
  };
}

/**
 * Normalizes the Backend response back into the Frontend structure.
 */
export function normalizeEventResponse(data) {
  if (!data) return null;

  return {
    ...data,
    tickets: (data.tickets || []).map((t) => ({
      ...t,
      tierName: t.tierName || "",
      price: Number(t.price || 0),
      quantity: Number(t.quantity || 0),
      soldCount: Number(t.soldCount || 0),
      available: Number(t.available || 0),
    })),
  };
}
// Helper: Format price for display
export const formatPriceDisplay = (kobo) => {
  const naira = kobo / 100;
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(naira);
};

// Helper: Check if any fields should be locked (tickets sold)
export const getFieldLockStatus = (tickets = []) => {
  const hasTicketsSold = tickets.some((t) => (t.soldCount || 0) > 0);

  return {
    priceFields: hasTicketsSold,
    quantityFields: hasTicketsSold,
    ticketStructure: hasTicketsSold,
    venueFields: hasTicketsSold,
    paystackSubaccount: hasTicketsSold,
    lockReason: hasTicketsSold
      ? "These fields cannot be modified because tickets have been sold"
      : null,
  };
};
