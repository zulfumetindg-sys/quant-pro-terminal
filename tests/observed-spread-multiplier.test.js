"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { __test } = require("../api/backtest");

function run(multiplier, spreadUSD = 0.4) {
  const candles = [
    { time: Date.parse("2025-01-01T00:00:00Z"), open: 2000, high: 2001, low: 1999, close: 2000, spreadUSD },
    { time: Date.parse("2025-01-01T01:00:00Z"), open: 2000, high: 2000.5, low: 1998.7, close: 1999, spreadUSD }
  ];
  return __test.calculateTrade(
    candles, 0, { side: "BUY", atr: 1 }, 0.1, 1, false, 0.3, multiplier
  );
}

test("observed per-candle spread is scaled by the stress multiplier", () => {
  const base = run(1);
  const stressed = run(2);
  assert.equal(base.entrySpreadUSD, 0.4);
  assert.equal(stressed.entrySpreadUSD, 0.8);
  assert.ok(stressed.entry > base.entry);
  assert.equal(base.open, true);
  assert.equal(stressed.exitReason, "STOP_LOSS");
});

test("missing observed spread fallback is scaled in cost stress scenarios", () => {
  const base = run(1, null);
  const stressed = run(2, null);
  assert.equal(base.entrySpreadUSD, 0.3);
  assert.equal(stressed.entrySpreadUSD, 0.6);
});
