// backend/pkg/middleware/error_code_table.go

package middleware

// codeMessages lists, for each stable error code, the plain-English messages the handlers send for it. Messages are written trimmed
// and in lower case, because they are compared that way. TestEveryErrorMessageHasACode fails when a handler sends a message that is
// not listed here (and does not set its own "code"): add the new message under the right code, or under a new one, and give the
// new code a line in the frontend message catalogue.
var codeMessages = map[string][]string{
    // access and session
    "AUTH_REQUIRED": {
        "authentication required",
        "authentication required.",
        "authentication required. please log in.",
        "unauthorized access.",
        "unauthorized",
        "no active session.",
    },
    "SESSION_EXPIRED": {
        "your session has expired. please log in again.",
        "session expired or invalid.",
    },
    "SESSION_INVALID": {
        "user session invalid.",
        "invalid session",
    },
    "AUTH_TEMPORARY": {
        "temporary authentication failure. please try again.",
    },
    "ACCESS_DENIED": {
        "you don't have permission to view this event's analytics",
        "you don't have permission to access this event",
        "access denied: authentication failure.",
        "access denied: invalid user identifier.",
        "access denied: invalid id format.",
        "access denied: user not found.",
    },
    "ADMIN_ONLY": {
        "authorization failed: insufficient permissions.",
    },
    "NOT_OWNER": {
        "you do not own this profile",
    },
    "RATE_LIMITED": {
		"too_many_requests",
		"rate limit exceeded. please try again later.",
	},

    // login, sign-up, passwords
    "ACCOUNT_LOCKED": {
        "account temporarily locked.",
    },
    "INVALID_CREDENTIALS": {
        "invalid email or password.",
    },
    "EMAIL_TAKEN": {
        "an account with this email already exists.",
    },
    "SIGNUP_FAILED": {
        "could not create account.",
    },
    "INVALID_EMAIL": {
        "invalid email address.",
    },
    "RESET_LINK_INVALID": {
        "failed to reset password. link may be expired.",
    },
    "RESET_UNAVAILABLE": {
        "could not reset the password right now. please try again.",
    },

    // everyday
    "INVALID_INPUT": {
        "invalid request.",
        "invalid request",
        "invalid input details.",
        "invalid request payload.",
        "invalid request body",
        "invalid request data",
        "invalid update data",
        "invalid input data",
        "validation failed",
        "please provide all required fields correctly.",
        "invalid transaction reference format",
        "failed to read request body",
    },
    "INVALID_ID": {
        "invalid event id format",
        "invalid event id",
        "invalid feedback id format",
        "invalid vendor id",
        "invalid vendor id format.",
        "invalid vendor id format",
        "invalid vendor id format (must be uuid)",
        "vendor id is required",
        "inquiry id is required",
    },
    "REFERENCE_REQUIRED": {
        "reference is required",
        "payment reference is required",
        "transaction reference is required",
    },
    "NOT_FOUND": {
        "feedback not found",
        "vendor analytics not found or you do not have permission to view them",
    },
    "LOAD_FAILED": {
        "failed to fetch preferences",
        "failed to fetch events",
        "failed to fetch analytics",
        "failed to fetch analytics. please try again later.",
        "failed to fetch feedback",
        "failed to fetch inquiries",
        "failed to fetch reviews",
        "failed to fetch subscription",
        "failed to retrieve vendor",
        "failed to retrieve leaderboard",
        "failed to retrieve vendors list.",
        "failed to retrieve vendor profile.",
        "failed to refresh analytics",
    },
    "SAVE_FAILED": {
        "failed to update preferences",
        "failed to update event",
        "failed to update profile",
        "update failed",
    },
    "DELETE_FAILED": {
        "failed to delete event",
        "failed to delete feedback",
        "failed to delete inquiry",
    },
    "SERVER_ERROR": {
        "internal server error",
        "internal server error: id format mismatch",
        "an internal error occurred.",
        "internal error checking user role.",
        "security token generation failed.",
        "handler configuration error",
    },
    "SERVICE_UNAVAILABLE": {
        "failed to check analytics health",
        "database or view is not responding",
    },
    "NOT_IMPLEMENTED": {
        "timeline analytics coming soon",
        "organizer-wide analytics coming soon",
        "export functionality coming soon",
        "detailed trend analytics coming soon in phase 2",
        "comparative analytics coming soon in phase 2",
        "export functionality coming soon in phase 2",
        "admin analytics dashboard coming soon",
    },

    // events, tickets, search
    "EVENT_NOT_FOUND": {
        "event not found",
        "event not found or has been deleted",
    },
    "EVENT_CREATE_FAILED": {
        "failed to create event",
    },
    "SEARCH_QUERY_REQUIRED": {
        "search query is required",
    },
    "SEARCH_FAILED": {
        "search failed",
    },
    "TICKET_CODE_REQUIRED": {
        "valid ticket code required",
    },

    // orders and payments
    "ORDER_NOT_FOUND": {
        "order not found",
    },
    "ORDER_NOT_YOURS": {
        "you do not have permission to view this order",
    },
    "IDENTITY_REQUIRED": {
        "identity could not be established.",
    },
    "GATEWAY_UNAVAILABLE": {
        "payment gateway currently unavailable",
    },
    "INVALID_SIGNATURE": {
        "invalid signature",
    },
    "TEMPORARY_FAILURE": {
        "temporary failure",
    },

    // vendors
    "VENDOR_NOT_FOUND": {
        "vendor not found",
        "vendor profile not found.",
    },
    "NO_VENDOR_PROFILE": {
        "no vendor profile found",
    },
    "CONTACT_UNAVAILABLE": {
        "contact details not available",
    },
    "CONTACT_RATE_LIMITED": {
        "too many contact requests. please try again later.",
    },
    "VERIFICATION_PAUSED": {
        "verification is temporarily unavailable",
    },
    "VNIN_REQUIRED": {
        "please verify your vnin to continue",
    },
    "BUSINESS_NEEDS_VNIN": {
        "verify your vnin before verifying your business",
    },
    "VERIFICATION_EXPIRED": {
        "verification expired or invalid. please verify again.",
    },
    "VENDOR_EXISTS": {
        "you already have a vendor profile. please use the edit function to update it.",
    },
    "VENDOR_DUPLICATE": {
        "a vendor with this information already exists",
    },
    "REGISTRATION_FAILED": {
        "registration failed",
    },

    // reviews and messages
    "REVIEW_DUPLICATE": {
        "you've already reviewed this vendor",
    },
    "REVIEW_SAVE_FAILED": {
        "an unexpected error occurred while saving your review.",
    },
    "INQUIRY_FAILED": {
        "failed to submit inquiry",
    },
}

// messageCodePrefixes covers messages that continue with a variable part, such as the parser error after "invalid request format:".
var messageCodePrefixes = []struct{ prefix, code string }{
    {"invalid request format:", "INVALID_INPUT"},
}

// messageCodes is codeMessages turned around: normalized message to code.
var messageCodes = func() map[string]string {
    m := make(map[string]string)
    for code, msgs := range codeMessages {
        for _, msg := range msgs {
            m[msg] = code
        }
    }
    return m
}()
