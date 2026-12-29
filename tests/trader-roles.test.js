"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { validateTrade } = require("../api/trader-roles");

const now = Date.parse("2026-12-29T18:00:00Z");
function validInput() {
  return {
    side: "BUY",
    scanner: { completed: true, timestamp: now - 60_000, volume: 240, averageVolume: 100 },
    news: { verified: true, timestamp: now - 60_000, sentiment: "neutral" },
    entry: 100, stopLoss: 99, takeProfit: 102,
    technical: { h1: "BUY", h4: "BUY", d1: "BUY", macd: "BUY", volatilityShock: 1.2 },
    risk: { verified: true, tradeRiskPercent: 0.5, dailyLossPercent: 0, consecutiveLosses: 0 }
  };
}

test("all five independent gates approve a valid manual-review candidate", () => {
  const result = validateTrade(validInput(), now);
  assert.equal(result.approved, true);
  assert.equal(result.status, "APPROVED_FOR_MANUAL_REVIEW");
  assert.equal(result.execution, "MANUAL_ONLY");
  assert.equal(result.roles.length, 5);
});

test("missing volume blocks instead of assuming confirmation", () => {
  const input = validInput();
  delete input.scanner.volume;
  const result = validateTrade(input, now);
  assert.equal(result.approved, false);
  assert.equal(result.roles[0].reason, "HACIM_VERISI_YOK");
});

test("missing verified news blocks", () => {
  const input = validInput();
  input.news.verified = false;
  assert.equal(validateTrade(input, now).approved, false);
});

test("poor reward-to-risk blocks", () => {
  const input = validInput();
  input.takeProfit = 101.5;
  assert.equal(validateTrade(input, now).roles[2].approved, false);
});

test("opposing H4 and excessive volatility block", () => {
  const input = validInput();
  input.technical.h4 = "SELL";
  assert.equal(validateTrade(input, now).roles[3].approved, false);
  input.technical.h4 = "BUY";
  input.technical.volatilityShock = 2.1;
  assert.equal(validateTrade(input, now).roles[3].approved, false);
});

test("risk limit breach blocks", () => {
  const input = validInput();
  input.risk.dailyLossPercent = 3;
  assert.equal(validateTrade(input, now).roles[4].approved, false);
});

test("stale scanner data blocks", () => {
  const input = validInput();
  input.scanner.timestamp = now - 61 * 60 * 1000;
  assert.equal(validateTrade(input, now).roles[0].approved, false);
});
