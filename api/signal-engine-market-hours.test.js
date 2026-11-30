const test = require("node:test");
const assert = require("node:assert/strict");
const { __test } = require("./signal-engine");

test("XM gold session rejects Sunday signals even when the data provider has a fresh quote", () => {
  const session = __test.getXmGoldMarketSession(Date.parse("2026-11-29T16:56:00.000Z"));
  assert.equal(session.isOpen, false);
  assert.equal(session.status, "CLOSED");
  assert.equal(session.reason, "WEEKEND_CLOSED");
});

test("XM gold session allows Monday after the broker's 01:05 server-time open", () => {
  const session = __test.getXmGoldMarketSession(Date.parse("2026-11-30T03:17:00.000Z"));
  assert.equal(session.isOpen, true);
  assert.equal(session.status, "OPEN");
  assert.equal(session.brokerTimeZone, "Europe/Nicosia");
});

test("XM gold session blocks the daily maintenance window", () => {
  const session = __test.getXmGoldMarketSession(Date.parse("2026-11-30T22:30:00.000Z"));
  assert.equal(session.isOpen, false);
  assert.equal(session.reason, "BEFORE_XM_GOLD_OPEN");
});

test("XM gold session observes the earlier Friday close", () => {
  const session = __test.getXmGoldMarketSession(Date.parse("2026-12-04T21:52:00.000Z"));
  assert.equal(session.isOpen, false);
  assert.equal(session.reason, "XM_GOLD_DAILY_CLOSE");
});
