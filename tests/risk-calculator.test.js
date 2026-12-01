"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {calculate}=require("../public/risk-calculator.js");

test("blocks lot sizing when broker contract and cost inputs are missing",()=>{
 const r=calculate({balanceEUR:160,riskPercent:2,entryPrice:2650,stopPrice:2640});
 assert.equal(r.ok,false);
 assert.equal(r.riskBudgetEUR,3.2);
 assert.equal(r.reason,"BROKER_SPEC_OR_COST_DATA_MISSING");
});

test("enforces 2 percent maximum risk cap",()=>{
 const r=calculate({balanceEUR:160,riskPercent:2.1,entryPrice:2650,stopPrice:2640,contractSize:100,usdToEur:0.92,minVolume:0.01,volumeStep:0.01,roundTripCostEURPerLot:5});
 assert.equal(r.ok,false);
 assert.equal(r.reason,"RISK_LIMIT_MUST_BE_0_TO_2_PERCENT");
});

test("calculates stepped volume without exceeding risk budget",()=>{
 const r=calculate({balanceEUR:160,riskPercent:2,entryPrice:2650,stopPrice:2649,contractSize:100,usdToEur:0.92,minVolume:0.01,volumeStep:0.01,roundTripCostEURPerLot:1});
 assert.equal(r.ok,true);
 assert.equal(r.volume,0.03);
 assert.ok(r.estimatedRiskEUR<=r.riskBudgetEUR);
});

test("blocks when broker minimum lot exceeds the risk budget",()=>{
 const r=calculate({balanceEUR:160,riskPercent:2,entryPrice:2650,stopPrice:2640,contractSize:100,usdToEur:0.92,minVolume:0.01,volumeStep:0.01,roundTripCostEURPerLot:1});
 assert.equal(r.ok,false);
 assert.equal(r.reason,"MINIMUM_VOLUME_EXCEEDS_RISK_BUDGET");
});
