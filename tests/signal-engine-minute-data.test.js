"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { __test } = require("../api/signal-engine");

test("one-minute normalizer excludes a still-forming candle", () => {
  const now = Date.parse("2026-12-30T12:03:30.000Z");
  const values = [
    { datetime: "2026-12-30 12:03:00", open: "100", high: "102", low: "99", close: "101" },
    { datetime: "2026-12-30 12:02:00", open: "98", high: "101", low: "97", close: "100" },
    { datetime: "2026-12-30 12:01:00", open: "97", high: "99", low: "96", close: "98" }
  ];
  const candles = __test.normalizeOneMinuteCandles(values, now);
  assert.equal(candles.length, 2);
  assert.equal(candles.at(-1).close, 100);
  assert.equal(candles.at(-1).closeTime, Date.parse("2026-12-30T12:03:00.000Z"));
});

test("one-minute normalizer rejects malformed OHLC and non-minute timestamps", () => {
  const now = Date.parse("2026-12-30T12:10:00.000Z");
  const values = [
    { datetime: "2026-12-30 12:08:30", open: "100", high: "102", low: "99", close: "101" },
    { datetime: "2026-12-30 12:09:00", open: "100", high: "99", low: "98", close: "101" }
  ];
  assert.deepEqual(__test.normalizeOneMinuteCandles(values, now), []);
});

test("one-minute normalizer sorts candles and keeps one value per timestamp", () => {
  const now = Date.parse("2026-12-30T12:05:30.000Z");
  const values = [
    { datetime: "2026-12-30 12:04:00", open: "100", high: "102", low: "99", close: "101" },
    { datetime: "2026-12-30 12:03:00", open: "99", high: "101", low: "98", close: "100" },
    { datetime: "2026-12-30 12:04:00", open: "100", high: "103", low: "99", close: "102" }
  ];
  const candles = __test.normalizeOneMinuteCandles(values, now);
  assert.equal(candles.length, 2);
  assert.equal(candles[0].close, 100);
  assert.equal(candles[1].close, 102);
});
