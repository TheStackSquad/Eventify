//frontend/src/__tests__/api/rateLimit.test.js requireUser.test.js

/** @jest-environment node */
const { allow } = require("../../utils/server/ratelimit");

let n = 0;
const key = () => `rate-test-${++n}`;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date("2026-01-01T00:00:00Z"));
});
afterEach(() => jest.useRealTimers());

describe("allow", () => {
  it("allows up to the limit, then refuses", () => {
    const k = key();
    expect([allow(k, 3, 1000), allow(k, 3, 1000), allow(k, 3, 1000), allow(k, 3, 1000)]).toEqual([
      true, true, true, false,
    ]);
  });

  it("counts each key on its own", () => {
    const a = key();
    const b = key();
    allow(a, 1, 1000);
    expect(allow(a, 1, 1000)).toBe(false);
    expect(allow(b, 1, 1000)).toBe(true);
  });

  it("opens a new window once the old one has expired", () => {
    const k = key();
    allow(k, 1, 1000);
    expect(allow(k, 1, 1000)).toBe(false);
    jest.advanceTimersByTime(999);
    expect(allow(k, 1, 1000)).toBe(false);
    jest.advanceTimersByTime(1);
    expect(allow(k, 1, 1000)).toBe(true);
  });

  it("does not extend the window when it refuses", () => {
    const k = key();
    allow(k, 1, 1000);
    jest.advanceTimersByTime(600);
    allow(k, 1, 1000); // refused
    jest.advanceTimersByTime(400);
    expect(allow(k, 1, 1000)).toBe(true);
  });
});