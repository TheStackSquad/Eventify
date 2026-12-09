// src/utils/errors/errorUtils.js

import { MESSAGES, resolveError } from "@/utils/messages";

// Older, message-based wording. It only answers when a response carries no code the catalogue knows.
const ERROR_MESSAGES = {
  // Network & connection
  "Network Error": MESSAGES.NETWORK_ERROR.message,
  ERR_NETWORK: MESSAGES.NETWORK_ERROR.message,
  ERR_CONNECTION_REFUSED: MESSAGES.NETWORK_ERROR.message,
  timeout: MESSAGES.TIMEOUT.message,
  ERR_TIMED_OUT: MESSAGES.TIMEOUT.message,

  // Authentication
  "Invalid credentials": MESSAGES.INVALID_CREDENTIALS.message,
  "User not found": "We couldn't find that account.",
  "Email already exists": MESSAGES.EMAIL_TAKEN.message,
  "Email already in use": MESSAGES.EMAIL_TAKEN.message,
  "Invalid token": MESSAGES.SESSION_EXPIRED.message,
  "Token expired": MESSAGES.SESSION_EXPIRED.message,
  Unauthorized: MESSAGES.AUTH_REQUIRED.message,
  "Invalid email or password": MESSAGES.INVALID_CREDENTIALS.message,
  "Account locked": MESSAGES.ACCOUNT_LOCKED.message,
  "Account not verified": "Verify your email address first, then log in.",

  // Validation
  "Email is required": "Add your email address to continue.",
  "Password is required": "Add your password to continue.",
  "Name is required": "Add your name to continue.",
  "Invalid email format": MESSAGES.INVALID_EMAIL.message,
  "Password too short": MESSAGES.PASSWORD_TOO_SHORT.message,
  "Passwords do not match": "Those passwords don't match. Check them and try again.",
  "Weak password": "Pick a stronger password. Mix letters, numbers and a symbol.",

  // Server
  "Internal server error": MESSAGES.SERVER_ERROR.message,
  "Service unavailable": MESSAGES.SERVICE_UNAVAILABLE.message,
  "Bad gateway": MESSAGES.SERVICE_UNAVAILABLE.message,
  500: MESSAGES.SERVER_ERROR.message,
  502: MESSAGES.SERVICE_UNAVAILABLE.message,
  503: MESSAGES.SERVICE_UNAVAILABLE.message,
  504: MESSAGES.TIMEOUT.message,

  // Rate limiting
  "Too many requests": MESSAGES.RATE_LIMITED.message,
  "Rate limit exceeded": MESSAGES.RATE_LIMITED.message,
  429: MESSAGES.RATE_LIMITED.message,

  // Generic fallbacks
  "Login failed": "That login didn't work. Check your details and try again.",
  "Signup failed": MESSAGES.SIGNUP_FAILED.message,
  "An unexpected error occurred": MESSAGES.UNKNOWN.message,
  "Something went wrong": MESSAGES.UNKNOWN.message,
};

export function getUserFriendlyError(error, defaultMessage = MESSAGES.UNKNOWN.message) {
  if (!error) return defaultMessage;

  // A code from the backend, or a network problem: the central catalogue words it.
  const resolved = resolveError(error);
  if (resolved.source === "code" || resolved.source === "network" || resolved.source === "timeout") {
    return resolved.message;
  }

  // Older message-based wording, for responses that carry no code the catalogue knows.
  let errorMessage = "";

  if (typeof error === "string") {
    errorMessage = error;
  } else if (error.response?.data?.message) {
    errorMessage = error.response.data.message;
  } else if (error.response?.data?.error) {
    errorMessage = error.response.data.error;
  } else if (error.message) {
    errorMessage = error.message;
  } else if (error.response?.status) {
    errorMessage = error.response.status.toString();
  }

  if (ERROR_MESSAGES[errorMessage]) {
    return ERROR_MESSAGES[errorMessage];
  }

  const lowerErrorMsg = errorMessage.toLowerCase();
  for (const [key, value] of Object.entries(ERROR_MESSAGES)) {
    if (lowerErrorMsg.includes(key.toLowerCase())) {
      return value;
    }
  }

  return defaultMessage;
}

export function isNetworkError(error) {
  if (!error) return false;

  const errorMessage = error.message || "";
  const errorCode = error.code || "";

  return (
    errorMessage.includes("Network Error") ||
    errorMessage.includes("ERR_NETWORK") ||
    errorMessage.includes("ERR_CONNECTION_REFUSED") ||
    errorCode === "ECONNABORTED" ||
    errorCode === "ENOTFOUND" ||
    errorCode === "ECONNREFUSED"
  );
}

export function isAuthError(error) {
  if (!error) return false;

  const statusCode = error.response?.status;
  const errorMessage = (error.message || "").toLowerCase();

  return (
    statusCode === 401 ||
    statusCode === 403 ||
    errorMessage.includes("unauthorized") ||
    errorMessage.includes("invalid credentials") ||
    errorMessage.includes("invalid token")
  );
}

export function isRateLimitError(error) {
  if (!error) return false;

  const statusCode = error.response?.status;
  const errorMessage = (error.message || "").toLowerCase();

  return (
    statusCode === 429 ||
    errorMessage.includes("too many requests") ||
    errorMessage.includes("rate limit")
  );
}

export function getRetryMessage(error) {
  if (isNetworkError(error)) {
    return "Check your internet connection and try again.";
  }

  if (isRateLimitError(error)) {
    return "Please wait a moment before trying again.";
  }

  if (isAuthError(error)) {
    return "Please check your credentials and try again.";
  }

  return "Please try again in a moment.";
}
