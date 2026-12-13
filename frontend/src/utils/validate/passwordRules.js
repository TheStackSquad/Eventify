// frontend/src/utils/validate/passwordRules.js
//
// The password rules the server enforces (backend/pkg/handlers/auth/password_policy.go), mirrored for live feedback.
// The server decides: it also turns away very common passwords, which are not listed here.

import { MESSAGES } from "@/utils/messages";

export const MIN_PASSWORD_CHARS = 8;
export const MAX_PASSWORD_BYTES = 72;

// UTF-8 length without TextEncoder, which the test environment does not provide.
export function byteLength(text = "") {
  let bytes = 0;
  for (const character of text) {
    const point = character.codePointAt(0);
    bytes += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
  }
  return bytes;
}

export function charLength(text = "") {
  return Array.from(text).length;
}

export function passwordChecks(password = "", confirm = "") {
  return [
    { id: "length", label: `At least ${MIN_PASSWORD_CHARS} characters`, met: charLength(password) >= MIN_PASSWORD_CHARS },
    {
      id: "bytes",
      label: `${MAX_PASSWORD_BYTES} bytes or fewer`,
      met: password.length > 0 && byteLength(password) <= MAX_PASSWORD_BYTES,
    },
    { id: "match", label: "Both passwords match", met: confirm.length > 0 && confirm === password },
  ];
}

// A catalogue code for the first rule the password breaks, or null.
export function passwordProblem(password = "") {
  if (charLength(password) < MIN_PASSWORD_CHARS) return "PASSWORD_TOO_SHORT";
  if (byteLength(password) > MAX_PASSWORD_BYTES) return "PASSWORD_TOO_LONG";
  return null;
}

export function passwordProblemMessage(password = "") {
  const code = passwordProblem(password);
  return code ? MESSAGES[code].message : "";
}
