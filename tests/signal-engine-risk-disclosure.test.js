const test = require("node:test");
const assert = require("node:assert/strict");
const { __test } = require("../api/signal-engine");

test("risk reward disclosure never presents gross R:R as verified net R:R", () => {
  const disclosure = __test.getRiskRewardDisclosure();
  assert.equal(disclosure.grossRiskReward, "1:2.0");
  assert.equal(disclosure.grossRiskRewardBasis, "BEFORE_SPREAD_SLIPPAGE_AND_COMMISSION");
  assert.equal(disclosure.netRiskReward, null);
  assert.equal(disclosure.netRiskRewardStatus, "UNAVAILABLE_BROKER_EXECUTION_COSTS_NOT_VERIFIED");
  assert.equal(disclosure.minimumRequiredNetRiskReward, "1:1.8");
  assert.equal(disclosure.tradeReady, false);
  assert.equal(disclosure.tradeReadinessReason, "XM_BID_ASK_SPREAD_SLIPPAGE_AND_COMMISSION_NOT_VERIFIED");
});
