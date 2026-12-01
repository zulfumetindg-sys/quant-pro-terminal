"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { runForwardCandidateTests } = require("../lib/forward-candidate-engine");

test("frozen H4 candidates refuse to score before required completed-bar warmup", () => {
  const hour = 3600000;
  const start = Date.UTC(2026, 11, 1, 0, 0, 0);
  const candles = Array.from({ length: 48 }, (_, i) => {
    const time = start - 48 * hour + i * hour;
    const close = 2600 + i * 0.2 + Math.sin(i / 3) * 0.4;
    return {
      time,
      open: close - 0.1,
      high: close + 0.8,
      low: close - 0.8,
      close
    };
  });
  const result = runForwardCandidateTests(candles, start, start + 48 * hour);

  assert.equal(result.rulesFrozen, true);
  assert.equal(result.results.length, 4);
  for (const variant of result.results) {
    assert.equal(variant.status, "WARMUP_INCOMPLETE");
    assert.equal(variant.metrics, null);
    assert.deepEqual(variant.closedTrades, []);
    assert.equal(variant.openTrade, null);
  }
});

test("forward candidate results never publish a win probability", () => {
  const hour = 3600000;
  const start = Date.UTC(2026, 11, 1, 0, 0, 0);
  const candles = Array.from({ length: 48 }, (_, i) => {
    const time = start - 48 * hour + i * hour;
    const close = 2600 + Math.sin(i / 2);
    return { time, open: close, high: close + 1, low: close - 1, close };
  });
  const result = runForwardCandidateTests(candles, start, start + 48 * hour);
  for (const variant of result.results) {
    assert.equal(variant.winProbability, "UNAVAILABLE");
  }
});
