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


test("forward candidates use completed H4 history and keep every scored trade inside the frozen window", () => {
  const hour = 3600000;
  const day = 24 * hour;
  const origin = Date.UTC(2026, 0, 1, 0, 0, 0);
  const start = origin + 190 * day;
  const now = origin + 200 * day;
  const candles = Array.from({ length: 200 * 24 }, (_, i) => {
    const time = origin + i * hour;
    const close = 2600 + i * 0.025 + 7 * Math.sin(i / 17) + 2 * Math.sin(i / 5);
    const previous = i === 0 ? close - 0.1 : 2600 + (i - 1) * 0.025 + 7 * Math.sin((i - 1) / 17) + 2 * Math.sin((i - 1) / 5);
    return {
      time,
      open: previous,
      high: Math.max(previous, close) + 0.6,
      low: Math.min(previous, close) - 0.6,
      close
    };
  });

  const result = runForwardCandidateTests(candles, start, now);

  assert.equal(result.rulesFrozen, true);
  assert.equal(result.completedH4Count, 1200);
  assert.equal(result.completedD1Count, 200);
  assert.equal(result.results.length, 4);

  for (const variant of result.results) {
    assert.notEqual(variant.status, "WARMUP_INCOMPLETE");
    assert.equal(variant.winProbability, "UNAVAILABLE");
    assert.equal(variant.integrity.valid, true);
    assert.equal(variant.integrity.closedTradeCount, variant.closedTrades.length);
    for (const trade of variant.closedTrades) {
      assert.ok(Date.parse(trade.signalTime) > start);
      assert.ok(Date.parse(trade.exitTime) <= now);
      assert.ok(Date.parse(trade.exitTime) > Date.parse(trade.signalTime));
    }
  }
});
