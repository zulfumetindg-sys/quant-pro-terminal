const test = require("node:test");
const assert = require("node:assert/strict");
const { __test } = require("../api/signal-engine");

test("risk reward disclosure describes technical levels without broker-specific execution claims", () => {
  const disclosure = __test.getRiskRewardDisclosure();
  assert.equal(disclosure.riskReward, "1:2.0");
  assert.equal(disclosure.riskRewardBasis, "TECHNICAL_PRICE_LEVELS_ONLY");
  assert.equal(disclosure.signalMode, "INDEPENDENT_MARKET_ANALYSIS");
  assert.equal(disclosure.historicalWinProbability, "UNAVAILABLE");
  assert.equal(disclosure.backtestStatus, "NOT_VALIDATED_FOR_THIS_EXACT_LIVE_ENTRY_MODEL");
  assert.equal("tradeReady" in disclosure, false);
  assert.equal("tradeReadinessReason" in disclosure, false);
});
