/**
 * PASSWORD RULES TESTS
 * Tests for: src/utils/validate/passwordRules.js
 *
 * Run: npx jest passwordRules.test.js
 */

import {
  byteLength,
  charLength,
  passwordChecks,
  passwordProblem,
  passwordProblemMessage,
} from "@/utils/validate/passwordRules";
import { MESSAGES } from "@/utils/messages";

describe("byteLength() and charLength()", () => {
  it("counts UTF-8 bytes the way the server does", () => {
    expect(byteLength("")).toBe(0);
    expect(byteLength("abc")).toBe(3);
    expect(byteLength("\u00e9")).toBe(2);
    expect(byteLength("\u20ac")).toBe(3);
    expect(byteLength("\u{1F600}")).toBe(4);
  });

  it("counts characters, not bytes", () => {
    expect(charLength("\u00e9\u00e9")).toBe(2);
    expect(charLength("\u{1F600}\u{1F600}")).toBe(2);
  });
});

describe("passwordProblem()", () => {
  it("refuses fewer than 8 characters", () => {
    expect(passwordProblem("")).toBe("PASSWORD_TOO_SHORT");
    expect(passwordProblem("Ab1!xyz")).toBe("PASSWORD_TOO_SHORT");
  });

  it("accepts 8 characters and symbols", () => {
    expect(passwordProblem("Ab1!xyzq")).toBeNull();
    expect(passwordProblem(".$AuditPwordHard123")).toBeNull();
  });

  it("refuses more than 72 bytes, counting bytes and not characters", () => {
    expect(passwordProblem("a".repeat(72))).toBeNull();
    expect(passwordProblem("a".repeat(73))).toBe("PASSWORD_TOO_LONG");
    expect(passwordProblem("\u00e9".repeat(36))).toBeNull();
    expect(passwordProblem("\u00e9".repeat(37))).toBe("PASSWORD_TOO_LONG");
  });

  it("words the problem from the catalogue", () => {
    expect(passwordProblemMessage("abc")).toBe(MESSAGES.PASSWORD_TOO_SHORT.message);
    expect(passwordProblemMessage("a".repeat(80))).toBe(MESSAGES.PASSWORD_TOO_LONG.message);
    expect(passwordProblemMessage("Sunrise-over-Lagos")).toBe("");
  });
});

describe("passwordChecks()", () => {
  const met = (password, confirm) =>
    Object.fromEntries(passwordChecks(password, confirm).map((check) => [check.id, check.met]));

  it("starts with nothing met", () => {
    expect(met("", "")).toEqual({ length: false, bytes: false, match: false });
  });

  it("marks each rule on its own", () => {
    expect(met("short", "short")).toEqual({ length: false, bytes: true, match: true });
    expect(met("Sunrise-over-Lagos", "other")).toEqual({ length: true, bytes: true, match: false });
    expect(met("a".repeat(80), "a".repeat(80))).toEqual({ length: true, bytes: false, match: true });
    expect(met("Sunrise-over-Lagos", "Sunrise-over-Lagos")).toEqual({ length: true, bytes: true, match: true });
  });
});
