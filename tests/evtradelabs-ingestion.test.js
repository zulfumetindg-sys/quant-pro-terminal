"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { convertRows } = require("../scripts/convert-evtradelabs-xauusd");

test("EV bid/ask OHLC is converted to mid OHLC and sorted by UTC epoch", () => {
  const result = convertRows([
    { ts: 3600, o: 10, h: 12, l: 9, c: 11, ao: 10.2, ah: 12.2, al: 9.2, ac: 11.2 },
    { ts: 0, o: 8, h: 9, l: 7, c: 8.5, ao: 8.2, ah: 9.2, al: 7.2, ac: 8.7 }
  ]);
  assert.equal(result.candles.length, 2);
  assert.equal(result.candles[0].datetime, "1970-01-01T00:00:00Z");
  assert.equal(result.candles[0].open, 8.1);
  assert.equal(result.candles[0].spreadUSD, 0.2);
  assert.equal(result.candles[1].close, 11.1);
  assert.equal(result.bidAskRows, 2);
  assert.equal(result.observedOpenSpreadUSD.median, 0.2);
  assert.equal(result.observedOpenSpreadUSD.sampleCount, 2);
});

test("invalid ask data falls back to bid OHLC and is disclosed", () => {
  const result = convertRows([
    { ts: 3600, o: 10, h: 12, l: 9, c: 11, ao: 9, ah: 12, al: 8, ac: 11 }
  ]);
  assert.equal(result.candles[0].open, 10);
  assert.equal(result.candles[0].spreadUSD, null);
  assert.equal(result.bidOnlyRows, 1);
});

test("invalid OHLC rows are rejected", () => {
  const result = convertRows([
    { ts: 3600, o: 10, h: 8, l: 9, c: 11 }
  ]);
  assert.equal(result.candles.length, 0);
  assert.equal(result.invalidRows, 1);
});
