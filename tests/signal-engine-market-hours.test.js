const test = require("node:test");
const assert = require("node:assert/strict");
const { __test } = require("../api/signal-engine");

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

test("H4 freshness reports the completed candle close time and age", () => {
  const candle = { time: Date.parse("2026-11-30T12:00:00.000Z") };
  const now = Date.parse("2026-11-30T16:06:00.000Z");
  const freshness = __test.checkLatestCompletedH4Freshness([candle], now);
  assert.equal(freshness.fresh, true);
  assert.equal(freshness.closedAt, "2026-11-30T16:00:00.000Z");
  assert.equal(freshness.ageSeconds, 360);
  assert.equal(freshness.maxAgeSeconds, 14400);
});

test("H4 freshness fails closed when the last completed candle is over four hours old", () => {
  const candle = { time: Date.parse("2026-11-30T12:00:00.000Z") };
  const now = Date.parse("2026-11-30T20:01:00.000Z");
  const freshness = __test.checkLatestCompletedH4Freshness([candle], now);
  assert.equal(freshness.fresh, false);
  assert.equal(freshness.reason, "H4_CANDLES_STALE");
});

test("H1 freshness retains close timestamp and age when stale", () => {
  const candle = { time: Date.parse("2026-11-30T14:00:00.000Z") };
  const now = Date.parse("2026-11-30T16:05:00.000Z");
  const freshness = __test.checkLatestCompletedH1Freshness([candle], now);
  assert.equal(freshness.fresh, false);
  assert.equal(freshness.reason, "H1_CANDLES_STALE");
  assert.equal(freshness.closedAt, "2026-11-30T15:00:00.000Z");
  assert.equal(freshness.ageSeconds, 3900);
});
