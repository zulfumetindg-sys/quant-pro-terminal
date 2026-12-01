"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { completedCalendarYears, aggregateTrades } = require("../scripts/run-evtradelabs-walkforward");

test("calendar-year windows exclude incomplete first and last years", () => {
  const candles = [
    { time: Date.parse("2003-05-05T00:00:00Z") },
    { time: Date.parse("2004-01-01T00:00:00Z") },
    { time: Date.parse("2005-01-01T00:00:00Z") },
    { time: Date.parse("2006-06-01T00:00:00Z") }
  ];
  const periods = completedCalendarYears(candles);
  assert.deepEqual(periods.map(x => x.name), ["2004", "2005"]);
  assert.equal(periods[0].start, "2004-01-01T00:00:00.000Z");
  assert.equal(periods[0].end, "2005-01-01T00:00:00.000Z");
});

test("aggregate metrics use chronological net R and count losses", () => {
  const trades = [
    { netR: 2, exitTime: "2024-01-02T00:00:00Z" },
    { netR: -1, exitTime: "2024-01-03T00:00:00Z" },
    { netR: -1, exitTime: "2024-01-04T00:00:00Z" },
    { netR: 2, exitTime: "2024-01-05T00:00:00Z" }
  ];
  const result = aggregateTrades(trades);
  assert.equal(result.trades, 4);
  assert.equal(result.winRatePercent, 50);
  assert.equal(result.profitFactor, 2);
  assert.equal(result.netR, 2);
  assert.equal(result.expectancyR, 0.5);
  assert.equal(result.longestConsecutiveLosses, 2);
});
