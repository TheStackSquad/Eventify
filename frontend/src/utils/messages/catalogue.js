// frontend/src/utils/messages/catalogue.js
//
// Every line a person reads when something goes wrong (or right) in the app, keyed by a stable code.
// Backend codes come from backend/pkg/middleware/error_code_table.go and from handlers that set their own "code";
// messages.test.js fails when a backend code has no line here. Lines are short, direct and warm: not stiff, not slangy.
// tone: "error" (something broke), "warn" (the person can fix it), "info" (nothing is wrong).

import { APP_NAME } from "./appName";

const line = (message, tone = "error") => ({ message, tone });
const csrf = line("That request didn't look right. Refresh the page and try again.", "warn");
const unconfirmed = line("We couldn't confirm your payment yet. If you were charged, it will be confirmed on its own.", "info");
const tangled = line("That checkout got tangled. Refresh the page and start again.", "warn");

export const MESSAGES = {
  // access and session
  AUTH_REQUIRED: line("Log in to continue. It only takes a moment.", "warn"),
  SESSION_EXPIRED: line("Your session timed out. Log in again and pick up where you left off.", "warn"),
  SESSION_INVALID: line("We couldn't confirm who you are. Log in again to continue.", "warn"),
  TOKEN_REVOKED: line("You were signed out on this device. Log in again to continue.", "warn"),
  SECURITY_VIOLATION: line("That session was used in two places, so we closed it to be safe. Log in again.", "warn"),
  AUTH_TEMPORARY: line("We couldn't check your session just now. Try again in a moment."),
  ACCESS_DENIED: line("That's off limits for your account.", "warn"),
  ADMIN_ONLY: line(`That area is for the ${APP_NAME} team.`, "warn"),
  VENDOR_PROFILE_REQUIRED: line("That part is for vendors. Set up your vendor profile to unlock it.", "info"),
  NOT_OWNER: line("That belongs to someone else, so you can't change it.", "warn"),
  CSRF_TOKEN_MISSING: csrf,
  CSRF_TOKEN_REQUIRED: csrf,
  CSRF_TOKEN_INVALID: csrf,
  RATE_LIMITED: line("A lot of requests at once. Give it a minute and try again.", "warn"),
  ACCOUNT_LOCKED: line("Too many tries. Give it 10 minutes and try again.", "warn"),
  INVALID_CREDENTIALS: line("That email and password don't match. Try again, or reset your password.", "warn"),

  // sign-up, passwords, reset
  EMAIL_TAKEN: line("That email already has an account. Try logging in instead.", "warn"),
  SIGNUP_FAILED: line("We couldn't create your account just now. Try again in a moment."),
  INVALID_EMAIL: line("That email doesn't look right. Check it and try again.", "warn"),
  PASSWORD_TOO_SHORT: line("Give it at least 8 characters. Longer is harder to guess.", "warn"),
  PASSWORD_TOO_LONG: line("That one's a mouthful. Keep it to 72 bytes or fewer (about 70 characters).", "warn"),
  PASSWORD_TOO_COMMON: line("That one's too easy to guess. Try a phrase only you would think of.", "warn"),
  RESET_LINK_INVALID: line("This link has run its course. Ask for a fresh one and you're back in.", "warn"),
  RESET_UNAVAILABLE: line("We couldn't update your password just now. Your link still works, so try again."),

  // everyday
  INVALID_INPUT: line("Something in that doesn't look right. Check it and try again.", "warn"),
  INVALID_ID: line("That link doesn't point to anything we can find. Go back and try again.", "warn"),
  NOT_FOUND: line("We couldn't find that. It may have moved or been removed.", "warn"),
  CONFLICT: line("That clashes with something that already exists. Check it and try again.", "warn"),
  LOAD_FAILED: line("That didn't load. Try again in a moment."),
  SAVE_FAILED: line("That didn't save. Try again in a moment."),
  DELETE_FAILED: line("We couldn't remove that. Try again in a moment."),
  SERVER_ERROR: line("Something broke on our side. Try again in a moment."),
  SERVICE_UNAVAILABLE: line(`${APP_NAME} is catching its breath. Try again in a moment.`),
  NOT_IMPLEMENTED: line("That one's coming soon. Check back shortly.", "info"),
  NETWORK_ERROR: line(`Can't reach ${APP_NAME} right now. Check your connection and try again.`),
  TIMEOUT: line("That took too long. Check your connection and try again."),
  UNKNOWN: line("Something unexpected happened. Try again, and if it keeps happening, let us know."),

  // events, tickets, search
  EVENT_NOT_FOUND: line("We couldn't find that event. It may have ended or been taken down.", "warn"),
  EVENT_CREATE_FAILED: line("We couldn't publish your event just now. Try again in a moment."),
  SEARCH_QUERY_REQUIRED: line("Type something to search for.", "info"),
  SEARCH_FAILED: line("Search hit a snag. Try again in a moment."),
  TICKET_CODE_REQUIRED: line("Enter a valid ticket code to check it in.", "warn"),
  TICKET_UNAVAILABLE: line("That ticket type is no longer available. Pick another one.", "warn"),
  SOLD_OUT: line("Those tickets just sold out. Pick another tier or check back soon.", "warn"),
  PRICE_CHANGED: line("The price changed while you were checking out. Check the new total, then pay.", "warn"),
  QUOTE_FAILED: line("We couldn't price your cart just now. Try again in a moment."),
  FREE_TICKETS_UNSUPPORTED: line("Free tickets can't be booked through checkout yet.", "info"),

  // orders and payments
  ORDER_NOT_FOUND: line("We couldn't find that order.", "warn"),
  ORDER_NOT_YOURS: line("That order belongs to a different account.", "warn"),
  IDENTITY_REQUIRED: line("We couldn't tell who's ordering. Refresh the page and try again.", "warn"),
  INVALID_IDEMPOTENCY_KEY: tangled,
  IDEMPOTENCY_KEY_REUSED: tangled,
  INVALID_ORDER: line("Something about that order doesn't add up. Check your cart and try again.", "warn"),
  ORDER_FAILED: line("We couldn't place that order just now. Try again in a moment."),
  CHECKOUT_BUSY: line("Lots of people are checking out at once. Give it a few seconds and try again.", "warn"),
  REQUEST_IN_PROGRESS: line("We're already working on that order. Give it a moment before trying again.", "info"),
  REFERENCE_REQUIRED: line("We need a payment reference to check that.", "warn"),
  PAYMENT_NOT_FOUND: line("We couldn't find that payment.", "warn"),
  PAYMENT_NOT_SUCCESSFUL: line("That payment didn't go through, so nothing has been booked.", "warn"),
  PAYMENT_UNCONFIRMED: unconfirmed,
  VERIFY_FAILED: unconfirmed,
  VERIFICATION_UNAVAILABLE: unconfirmed,
  PAYMENT_PENDING: line("Your payment is still processing. Give it a minute, then check again.", "info"),
  PAYMENT_UNDER_REVIEW: line("Your payment came through and our team is taking a look. No need to pay again.", "info"),
  PAYMENT_UNAVAILABLE: line("We can't start payments right now. Try again in a moment."),
  GATEWAY_UNAVAILABLE: line("The payment service isn't answering right now. Try again in a moment."),
  AMOUNT_MISMATCH: line("The amount paid doesn't match your order, so our team is checking it. No need to pay again.", "info"),
  PAID_NOT_FULFILLED: line("Your payment went through and our team is getting your tickets ready. No need to pay again.", "info"),

  // vendors and plans
  VENDOR_NOT_FOUND: line("We couldn't find that vendor.", "warn"),
  NO_VENDOR_PROFILE: line("You don't have a vendor profile yet. Set one up to get started.", "info"),
  VENDOR_EXISTS: line("You already have a vendor profile. Edit it instead of starting a new one.", "info"),
  VENDOR_DUPLICATE: line("A vendor with these details already exists. Check them and try again.", "warn"),
  REGISTRATION_FAILED: line("We couldn't finish your registration just now. Try again in a moment."),
  VNIN_REQUIRED: line("Verify your vNIN first, then we'll carry on.", "warn"),
  BUSINESS_NEEDS_VNIN: line("Verify your vNIN before your business.", "warn"),
  VERIFICATION_EXPIRED: line("That verification has expired. Run it again to continue.", "warn"),
  VERIFICATION_PAUSED: line("Verification is taking a break. Try again shortly.", "warn"),
  CONTACT_UNAVAILABLE: line("This vendor's contact details aren't available.", "info"),
  CONTACT_RATE_LIMITED: line("You've reached out a lot in a short time. Give it a little while.", "warn"),
  ACTIVE_PLAN_EXISTS: line("You already have an active plan. Let it run its course or cancel it before switching.", "warn"),
  INVALID_TIER: line("That plan isn't one we offer. Pick one from the list.", "warn"),

  // reviews and messages
  REVIEW_DUPLICATE: line("You've already reviewed this vendor. Thanks for the feedback.", "info"),
  REVIEW_SAVE_FAILED: line("We couldn't save your review just now. Try again in a moment."),
  INQUIRY_DUPLICATE: line("You've already messaged this vendor. Give them time to reply.", "info"),
  INQUIRY_FAILED: line("Your message didn't go through. Try again in a moment."),
};

// Good news, in the same voice.
export const SUCCESS = {
  LOGIN_OK: "Welcome back.",
  LOGOUT_OK: "You're logged out. See you soon.",
  SIGNUP_OK: "You're in. Log in to get started.",
  RESET_REQUESTED: "If there's an account for that email, a link is on its way. It works for 15 minutes.",
  RESET_DONE: "Password updated. Log in with your new one.",
  PLAN_ACTIVATED: "You're in. Your plan is active.",
  TICKET_VERIFIED: "Verified! Welcome to the event.",
};

// When a response carries no code the catalogue knows, its status picks the line.
export const STATUS_CODES = {
  400: "INVALID_INPUT",
  401: "AUTH_REQUIRED",
  403: "ACCESS_DENIED",
  404: "NOT_FOUND",
  408: "TIMEOUT",
  409: "CONFLICT",
  422: "INVALID_INPUT",
  429: "RATE_LIMITED",
  500: "SERVER_ERROR",
  501: "NOT_IMPLEMENTED",
  502: "SERVICE_UNAVAILABLE",
  503: "SERVICE_UNAVAILABLE",
  504: "SERVICE_UNAVAILABLE",
};
