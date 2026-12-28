import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DAY_MS,
  FULL_REFUND_DAYS,
  HALF_REFUND_DAYS,
  refundAmountFor,
  refundPercentFor,
} from "../lib/refund-policy";

const start = new Date("2027-01-20T03:30:00.000Z"); // 9:00 AM IST
const before = (ms: number) => new Date(start.getTime() - ms);

describe("refundPercentFor: every boundary", () => {
  it("exactly 10 days before -> 100", () => {
    assert.equal(refundPercentFor(start, before(FULL_REFUND_DAYS * DAY_MS)), 100);
  });
  it("more than 10 days before -> 100", () => {
    assert.equal(refundPercentFor(start, before(30 * DAY_MS)), 100);
  });
  it("10 days minus 1 second -> 50", () => {
    assert.equal(refundPercentFor(start, before(FULL_REFUND_DAYS * DAY_MS - 1000)), 50);
  });
  it("exactly 5 days before -> 50", () => {
    assert.equal(refundPercentFor(start, before(HALF_REFUND_DAYS * DAY_MS)), 50);
  });
  it("5 days minus 1 second -> 0", () => {
    assert.equal(refundPercentFor(start, before(HALF_REFUND_DAYS * DAY_MS - 1000)), 0);
  });
  it("at the start -> 0", () => {
    assert.equal(refundPercentFor(start, start), 0);
  });
  it("after the start -> 0", () => {
    assert.equal(refundPercentFor(start, new Date(start.getTime() + 60_000)), 0);
  });
  it("uses exact 24-hour days in IST terms (start 9:00 IST on the 20th)", () => {
    // 9:00 AM IST on the 10th is exactly 10 x 24 h before.
    assert.equal(refundPercentFor(start, new Date("2027-01-10T03:30:00.000Z")), 100);
    assert.equal(refundPercentFor(start, new Date("2027-01-10T03:30:01.000Z")), 50);
  });
});

describe("refundAmountFor: integer minor units", () => {
  it("100% is the full amount", () => assert.equal(refundAmountFor(17582, 100), 17582));
  it("50% of an even amount", () => assert.equal(refundAmountFor(17582, 50), 8791));
  it("50% of an odd paise amount rounds DOWN", () => {
    assert.equal(refundAmountFor(17583, 50), 8791);
    assert.equal(refundAmountFor(1, 50), 0);
  });
  it("0% is nothing", () => assert.equal(refundAmountFor(17582, 0), 0));
  it("always an integer", () => {
    for (const total of [999, 1001, 17582, 17583, 123457]) {
      for (const p of [0, 50, 100] as const) assert.ok(Number.isInteger(refundAmountFor(total, p)));
    }
  });
  it("rejects a non-integer total", () => {
    assert.throws(() => refundAmountFor(175.82, 100));
  });
});
