// frontend/src/app/events/create-events/utils/eventTime.js
//
// Time helpers for events (fixes E12/D8). An event happens at a wall-clock time
// in ITS OWN zone ("Africa/Lagos" by default), not in whatever zone the
// organizer's browser is set to. These helpers convert between
//   (date "YYYY-MM-DD", time "HH:mm", IANA zone)  <->  an RFC 3339 instant with an offset
// using only Intl, so there is no new dependency and DST is handled.

export const DEFAULT_TIME_ZONE = "Africa/Lagos";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const formatters = new Map();

export function isValidTimeZone(timeZone) {
  if (typeof timeZone !== "string" || timeZone === "") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

const resolveZone = (timeZone) =>
  isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;

function formatterFor(timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(
      timeZone,
      new Intl.DateTimeFormat("en-CA", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
    );
  }
  return formatters.get(timeZone);
}

/** Wall-clock parts of an instant (ms since epoch) in a zone. */
function partsAt(ms, timeZone) {
  const parts = formatterFor(timeZone).formatToParts(new Date(ms));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return {
    y: get("year"),
    mo: get("month"),
    d: get("day"),
    h: get("hour"),
    mi: get("minute"),
    s: get("second"),
  };
}

/** Offset of the zone from UTC at an instant, in minutes (Lagos = 60). */
export function offsetMinutesAt(timeZone, ms) {
  const p = partsAt(ms, resolveZone(timeZone));
  const wallAsUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return Math.round((wallAsUtc - Math.floor(ms / 1000) * 1000) / 60000);
}

const pad = (n) => String(n).padStart(2, "0");

function formatOffset(minutes) {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/**
 * ("2027-01-16", "18:00", "Africa/Lagos") -> "2027-01-16T18:00:00+01:00"
 * Returns null when the date or time is missing or malformed.
 */
export function zonedWallClockToRfc3339(date, time, timeZone) {
  if (
    !DATE_PATTERN.test(String(date || "")) ||
    !TIME_PATTERN.test(String(time || ""))
  )
    return null;
  const zone = resolveZone(timeZone);
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wallAsUtc = Date.UTC(y, mo - 1, d, h, mi, 0);
  if (new Date(wallAsUtc).getUTCMonth() !== mo - 1) return null; // e.g. 2027-02-31
  // Two passes settle the offset around DST changes.
  let instant = wallAsUtc - offsetMinutesAt(zone, wallAsUtc) * 60000;
  instant = wallAsUtc - offsetMinutesAt(zone, instant) * 60000;
  const offset = offsetMinutesAt(zone, instant);
  return `${date}T${time}:00${formatOffset(offset)}`;
}

/**
 * An instant (ISO string, Date or ms) -> { date: "YYYY-MM-DD", time: "HH:mm" } in the zone.
 * Returns null for a missing or invalid instant.
 */
export function instantToZonedParts(instant, timeZone) {
  if (instant === null || instant === undefined || instant === "") return null;
  const ms =
    instant instanceof Date
      ? instant.getTime()
      : typeof instant === "number"
        ? instant
        : Date.parse(instant);
  if (!Number.isFinite(ms)) return null;
  const p = partsAt(ms, resolveZone(timeZone));
  return {
    date: `${p.y}-${pad(p.mo)}-${pad(p.d)}`,
    time: `${pad(p.h)}:${pad(p.mi)}`,
  };
}
