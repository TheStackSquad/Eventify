// frontend/src/app/events/create-events/validation/validateWizard.js
//
// ONE validator for the event wizard (replaces validateEventForm,
// utils/validate/eventValidate.js and the inline switch in create.js).
//
// Pure: no React, no network, no toasts. It returns
//   { ok, fields, firstPath, firstStep, stepsWithErrors }
// where `fields` is { "<path>": "message" }, the same idea as the server's
// error envelope. Paths here are FORM paths ("tickets[0].price"); the helpers
// below translate to and from the server's paths (ticketTiers[0].priceKobo).
//
// The server stays the authority. Every limit below mirrors a server rule so
// people hear about a problem before submitting, never instead of the server.
// Limits and lock rules come from the server (EVENT-CONTRACT.md section 6):
//   options.limits    = limitsFromServer(editRules.limits)  (or GET /api/events/limits)
//   options.editRules = the owner view's editRules (edit mode only)
// The DEFAULT_LIMITS below are placeholders for the moment before limits load.
//
// Grandfathering: limits apply to values the person CHANGES. An older event whose
// title, category or price falls outside today's limits can still be edited
// without being blocked on fields it never touched (pass options.initial).

import { parseNairaToKobo, moneyErrorMessage, formatKobo } from "@/utils/money";

export const DEFAULT_LIMITS = {
  titleMin: 3,
  titleMax: 120,
  descriptionMin: 10,
  descriptionMax: 5000,
  categories: null, // array from the server; null = do not check
  maxTiers: 10,
  tierNameMax: 100,
  tierDescriptionMax: 255,
  minPaidPriceKobo: 10000, // N100 (proposed; owner to confirm)
  maxPriceKobo: 500000000, // N5,000,000
  minQuantity: 1,
  maxQuantity: 30000,
  maxTicketsPerEvent: 30000,
  maxTags: 10,
  tagMax: 30,
  maxDurationDays: 30,
  freeTicketsEnabled: true,
  termsVersion: null,
};

/** Convert the server's `limits` object (contract section 6) into this validator's flat limits. */
export function limitsFromServer(s = {}) {
  const out = {};
  const set = (key, value) => {
    if (value !== undefined && value !== null) out[key] = value;
  };
  set("titleMin", s.title?.min);
  set("titleMax", s.title?.max);
  set("descriptionMin", s.description?.min);
  set("descriptionMax", s.description?.max);
  set("categories", Array.isArray(s.categories) ? s.categories : null);
  set("maxTiers", s.tiersMax);
  set("tierNameMax", s.tierName?.max);
  set("tierDescriptionMax", s.tierDescriptionMax);
  set("maxQuantity", s.quantityMax);
  set("maxTicketsPerEvent", s.showCapacityMax);
  set("minPaidPriceKobo", s.priceMinPaidKobo);
  set("maxPriceKobo", s.priceMaxKobo);
  set("maxTags", s.tagsMax);
  set("tagMax", s.tagLength?.max);
  set("maxDurationDays", s.maxDurationDays);
  set("termsVersion", s.termsVersion);
  if (typeof s.freeTicketsPerEmailPerEvent === "number") {
    out.freeTicketsEnabled = s.freeTicketsPerEmailPerEvent > 0;
  }
  return out;
}

const SUBACCOUNT_PATTERN = /^ACCT_[A-Za-z0-9]+$/;
const HTTPS_PATTERN = /^https:\/\/\S+$/i;
const FEE_BEARERS = ["buyer", "organizer"];

const text = (v) => (typeof v === "string" ? v.trim() : "");

/** "YYYY-MM-DDTHH:mm" for the current moment in the event's own time zone. */
export function wallClockKey(timeZone = "Africa/Lagos", now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** Which wizard step shows a given field path (1 basics, 2 when/where, 3 tickets, 4 capacity, fees, payout, terms). */
export function stepForField(path) {
  if (/^(eventTitle|eventDescription|category|eventType|eventImage|tags)/.test(path)) return 1;
  if (/^(startDate|startTime|endDate|endTime|timezone|venue|city|state|country|virtualPlatform|meetingLink)/.test(path)) return 2;
  if (/^tickets/.test(path)) return 3;
  return 4; // maxAttendees, feeBearer, paystackSubaccountCode, payout, termsVersion
}

/** Form path -> server path. */
export function toServerPath(path) {
  return path
    .replace(/^tickets\[(\d+)\]\.price$/, "ticketTiers[$1].priceKobo")
    .replace(/^tickets\[(\d+)\]/, "ticketTiers[$1]")
    .replace(/^tickets$/, "ticketTiers");
}

/** Server path -> form path (used to place server errors on the right input). */
export function fromServerPath(path) {
  return path
    .replace(/^ticketTiers\[(\d+)\]\.priceKobo$/, "tickets[$1].price")
    .replace(/^ticketTiers\[(\d+)\]/, "tickets[$1]")
    .replace(/^ticketTiers$/, "tickets");
}

/** The existing step components read keys like ticket_0_price. This keeps them working during the migration. */
export function toLegacyErrorMap(fields) {
  const map = {};
  Object.entries(fields).forEach(([path, message]) => {
    const m = path.match(/^tickets\[(\d+)\]\.(\w+)$/);
    map[m ? `ticket_${m[1]}_${m[2]}` : path] = message;
  });
  return map;
}

export function hasPaidTier(tickets = []) {
  return tickets.some((t) => {
    if (t?.isFree) return false;
    const r = parseNairaToKobo(t?.price);
    return r.ok && r.kobo > 0;
  });
}

/**
 * @param form     the wizard's form state
 * @param options  { limits, editRules, initial, timeZone, now, publishing, payout }
 *   editRules:  the server's editRules (edit mode). The client never invents lock rules.
 *   initial:    the form state as first loaded (grandfathering and locked-field comparison)
 *   publishing: true when the person is publishing (checks terms and payout readiness)
 *   payout:     the server's { required, ready, reasons } (only read when publishing)
 */
export function validateWizard(form, options = {}) {
  const limits = { ...DEFAULT_LIMITS, ...(options.limits || {}) };
  const { editRules, initial } = options;
  const ruleFields = editRules?.fields || {};
  const timeZone = text(form.timezone) || options.timeZone || "Africa/Lagos";
  const fields = {};
  const add = (path, message) => {
    if (!(path in fields)) fields[path] = message;
  };

  // ---- Step 1: basics -------------------------------------------------
  const title = text(form.eventTitle);
  const titleUnchanged = initial && text(initial.eventTitle) === title;
  if (!title) add("eventTitle", "Give your event a title.");
  else if (!titleUnchanged && title.length < limits.titleMin)
    add("eventTitle", `The title needs at least ${limits.titleMin} characters.`);
  else if (!titleUnchanged && title.length > limits.titleMax)
    add("eventTitle", `Keep the title under ${limits.titleMax} characters.`);

  const description = text(form.eventDescription);
  const descriptionUnchanged = initial && text(initial.eventDescription) === description;
  if (!description) add("eventDescription", "Tell people what the event is about.");
  else if (!descriptionUnchanged && description.length < limits.descriptionMin)
    add("eventDescription", `Add a little more detail (at least ${limits.descriptionMin} characters).`);
  else if (!descriptionUnchanged && description.length > limits.descriptionMax)
    add("eventDescription", `Keep the description under ${limits.descriptionMax} characters.`);

  const category = text(form.category);
  if (!category) add("category", "Pick a category.");
  else if (
    Array.isArray(limits.categories) &&
    limits.categories.length > 0 &&
    !limits.categories.includes(category) &&
    !(initial && text(initial.category) === category)
  )
    add("category", "Pick a category from the list.");

  if (form.eventType !== "physical" && form.eventType !== "virtual")
    add("eventType", "Choose Physical or Virtual.");
  else if (ruleFields.eventType === "locked" && initial && initial.eventType && initial.eventType !== form.eventType)
    add("eventType", "The event type is locked because orders exist.");

  if (!(form.eventImageFile || form.eventImage || form.eventImagePreview))
    add("eventImage", "Add a cover image.");

  if (Array.isArray(form.tags)) {
    if (form.tags.length > limits.maxTags) add("tags", `Use at most ${limits.maxTags} tags.`);
    else if (form.tags.some((t) => text(t).length > limits.tagMax))
      add("tags", `Each tag must be under ${limits.tagMax} characters.`);
  }

  // ---- Step 2: when and where ------------------------------------------
  // Dates are only validated when the server says they can be edited here.
  const datesEditable = !editRules || (ruleFields.dates ?? "edit") === "edit";
  if (!form.startDate) add("startDate", "Choose a start date.");
  if (!form.startTime) add("startTime", "Choose a start time.");
  if (!form.endDate) add("endDate", "Choose an end date.");

  if (datesEditable && form.startDate && form.startTime) {
    const startKey = `${form.startDate}T${form.startTime}`;
    if (startKey <= wallClockKey(timeZone, options.now || new Date()))
      add("startDate", "The start time has already passed. Pick a time in the future.");
    if (form.endDate) {
      const endKey = `${form.endDate}T${form.endTime || "23:59"}`;
      if (endKey < startKey) add("endDate", "The event cannot end before it starts.");
      else if (limits.maxDurationDays) {
        const span = Date.parse(`${endKey}:00Z`) - Date.parse(`${startKey}:00Z`);
        if (span > limits.maxDurationDays * 86400000)
          add("endDate", `An event can run for at most ${limits.maxDurationDays} days.`);
      }
    }
  }

  if (form.eventType === "physical") {
    if (!text(form.venueName)) add("venueName", "Enter the venue name.");
    if (!text(form.venueAddress)) add("venueAddress", "Enter the venue address.");
    if (!text(form.city)) add("city", "Enter the city.");
    if (!text(form.state)) add("state", "Enter the state.");
  } else if (form.eventType === "virtual") {
    if (!text(form.virtualPlatform)) add("virtualPlatform", "Say which platform you will use (Zoom, Google Meet, ...).");
    if (!HTTPS_PATTERN.test(text(form.meetingLink)))
      add("meetingLink", "Enter the meeting link, starting with https://");
  }

  // ---- Step 3: tickets ---------------------------------------------------
  const tickets = Array.isArray(form.tickets) ? form.tickets : [];
  let totalQuantity = 0;
  if (tickets.length === 0) {
    add("tickets", "Add at least one ticket type.");
  } else if (tickets.length > limits.maxTiers) {
    add("tickets", `An event can have at most ${limits.maxTiers} ticket types.`);
  }
  const seenNames = new Map();

  tickets.forEach((ticket, i) => {
    const base = `tickets[${i}]`;
    const rule = ticket?.id ? editRules?.tiers?.[ticket.id] : undefined;
    const original = ticket?.id ? initial?.tickets?.find((t) => t.id === ticket.id) : undefined;

    const name = text(ticket?.tierName);
    if (!name) add(`${base}.tierName`, "Name this ticket type.");
    else if (name.length > limits.tierNameMax)
      add(`${base}.tierName`, `Keep the name under ${limits.tierNameMax} characters.`);
    else {
      const key = name.toLowerCase();
      if (seenNames.has(key)) add(`${base}.tierName`, "Two ticket types share this name. Make each one different.");
      seenNames.set(key, i);
    }
    if (rule?.nameLocked && original && name !== text(original.tierName))
      add(`${base}.tierName`, "This name is locked because tickets have been sold.");

    if (text(ticket?.description).length > limits.tierDescriptionMax)
      add(`${base}.description`, `Keep the description under ${limits.tierDescriptionMax} characters.`);

    // price: free is allowed (isFree or 0) when the server allows it; paid starts at the minimum
    let priceKobo = null;
    if (ticket?.isFree) {
      priceKobo = 0;
    } else {
      const parsed = parseNairaToKobo(ticket?.price);
      if (!parsed.ok) add(`${base}.price`, moneyErrorMessage(parsed.error));
      else priceKobo = parsed.kobo;
    }
    const originalKobo = original
      ? Number.isInteger(original.priceKobo)
        ? original.priceKobo
        : parseNairaToKobo(original.price).kobo
      : null;
    if (priceKobo !== null && !(originalKobo !== null && originalKobo === priceKobo)) {
      if (priceKobo === 0 && !limits.freeTicketsEnabled)
        add(`${base}.price`, "Free tickets are not available yet.");
      else if (priceKobo > 0 && priceKobo < limits.minPaidPriceKobo)
        add(`${base}.price`, `Paid tickets start at ${formatKobo(limits.minPaidPriceKobo)}. Choose Free or enter ${formatKobo(limits.minPaidPriceKobo)} or more.`);
      else if (priceKobo > limits.maxPriceKobo)
        add(`${base}.price`, `The highest price allowed is ${formatKobo(limits.maxPriceKobo)}.`);
    }
    if (rule?.priceLocked && originalKobo !== null && priceKobo !== null && originalKobo !== priceKobo)
      add(`${base}.price`, "The price is locked because tickets have been sold.");

    // quantity
    const qty = Number(ticket?.quantity);
    if (!Number.isInteger(qty) || qty < limits.minQuantity)
      add(`${base}.quantity`, `Enter how many tickets are available (at least ${limits.minQuantity}).`);
    else if (qty > limits.maxQuantity)
      add(`${base}.quantity`, `One ticket type can have at most ${limits.maxQuantity.toLocaleString("en-NG")} tickets.`);
    else {
      totalQuantity += qty;
      if (rule && Number.isInteger(rule.minQuantity) && qty < rule.minQuantity)
        add(`${base}.quantity`, `At least ${rule.minQuantity} tickets are already sold or reserved, so the total cannot go lower.`);
    }
  });

  if (totalQuantity > limits.maxTicketsPerEvent)
    add("tickets", `An event can have at most ${limits.maxTicketsPerEvent.toLocaleString("en-NG")} tickets in total.`);

  // A ticket type that has orders cannot be removed (the server says which ones).
  if (editRules?.tiers) {
    const present = new Set(tickets.map((t) => t?.id).filter(Boolean));
    Object.entries(editRules.tiers).forEach(([tierId, r]) => {
      if (r?.canRemove === false && !present.has(tierId)) {
        const label = initial?.tickets?.find((t) => t.id === tierId)?.tierName || "A ticket type";
        add("tickets", `"${label}" has orders and cannot be removed.`);
      }
    });
  }

  // ---- Step 4: capacity, fees, payout, terms -------------------------------
  const rawMax = form.maxAttendees;
  if (rawMax !== "" && rawMax !== null && rawMax !== undefined && Number(rawMax) !== 0) {
    const max = Number(rawMax);
    if (!Number.isInteger(max) || max < 1) add("maxAttendees", "Enter a whole number, or leave it blank for no limit.");
    else {
      if (totalQuantity > max)
        add("maxAttendees", `Your ticket types add up to ${totalQuantity}, which is more than this limit (${max}).`);
      const committed = Object.values(editRules?.tiers || {}).reduce((sum, r) => sum + (Number(r?.committed) || 0), 0);
      if (committed > 0 && max < committed)
        add("maxAttendees", `At least ${committed} tickets are already sold or reserved.`);
    }
  }

  if (form.feeBearer !== undefined && form.feeBearer !== null && form.feeBearer !== "") {
    if (!FEE_BEARERS.includes(form.feeBearer)) add("feeBearer", "Choose who pays the booking fee.");
    else if (ruleFields.feeBearer === "locked" && initial?.feeBearer && initial.feeBearer !== form.feeBearer)
      add("feeBearer", "The fee setting is locked because orders exist.");
  }

  const sub = text(form.paystackSubaccountCode);
  if (sub && !SUBACCOUNT_PATTERN.test(sub))
    add("paystackSubaccountCode", "This code should look like ACCT_xxxxxxxx.");

  if (options.publishing) {
    if (limits.termsVersion && form.termsVersion !== limits.termsVersion)
      add("termsVersion", "Please read and accept the Creator Terms to publish.");
    if (hasPaidTier(tickets) && options.payout && options.payout.ready === false)
      add("payout", "Finish payout setup to publish paid tickets.");
  }

  const paths = Object.keys(fields);
  const ordered = [...paths].sort((a, b) => stepForField(a) - stepForField(b));
  return {
    ok: paths.length === 0,
    fields,
    firstPath: ordered[0] || null,
    firstStep: ordered[0] ? stepForField(ordered[0]) : null,
    stepsWithErrors: [...new Set(paths.map(stepForField))].sort(),
  };
}
