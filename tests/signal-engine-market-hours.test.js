const test = require("node:test");
const assert = require("node:assert/strict");
const { __test } = require("../api/signal-engine");

test("provider market session opens only for a successful verified quote", () => {
  const session = __test.getProviderMarketSession({ status: "ok", price: 2650 });
  assert.equal(session.isOpen, true);
  assert.equal(session.status, "OPEN");
  assert.equal(session.source, "TWELVE_DATA_IS_MARKET_OPEN");
});

test("provider market session reports a provider-declared closed market", () => {
  const session = __test.getProviderMarketSession({ status: "error", errorCode: "PROVIDER_MARKET_CLOSED" });
  assert.equal(session.isOpen, false);
  assert.equal(session.status, "CLOSED");
  assert.equal(session.reason, "PROVIDER_MARKET_CLOSED");
});

test("provider market session fails closed when market status is missing", () => {
  const session = __test.getProviderMarketSession({ status: "error", errorCode: "PROVIDER_MARKET_STATUS_UNAVAILABLE" });
  assert.equal(session.isOpen, false);
  assert.equal(session.status, "UNVERIFIED");
});

test("provider market session does not confuse API failures with a closed market", () => {
  const session = __test.getProviderMarketSession({ status: "error", errorCode: "API_CREDIT_LIMIT" });
  assert.equal(session.isOpen, false);
  assert.equal(session.status, "UNVERIFIED");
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
