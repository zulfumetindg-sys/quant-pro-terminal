"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { __test } = require("../api/backtest");

test("historical normalizer preserves observed per-candle spread", () => {
  const candles = __test.normalizeHistoricalCandles([
    { datetime: "2025-01-02T10:00:00Z", open: 2650, high: 2655, low: 2648, close: 2652, spreadUSD: "0.58" },
    { datetime: "2025-01-02T11:00:00Z", open: 2652, high: 2657, low: 2650, close: 2654, spreadUSD: "" }
  ], Date.parse("2026-01-01T00:00:00Z"));
  assert.equal(candles.length, 2);
  assert.equal(candles[0].spreadUSD, 0.58);
  assert.equal(candles[1].spreadUSD, null);
});
