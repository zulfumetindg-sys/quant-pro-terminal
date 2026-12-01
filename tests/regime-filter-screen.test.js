"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {THRESHOLDS,DEV_PERIODS}=require("../scripts/run-regime-filter-screen");
const {strategySignal}=require("../scripts/run-entry-strategy-comparison");

test("regime screen is a fixed development-only threshold grid",()=>{
 assert.deepEqual(THRESHOLDS,[0.05,0.10,0.15,0.20,0.30]);
 assert.equal(DEV_PERIODS.some(p=>p.partition==="FINAL_HOLDOUT"),false);
});

test("trend-strength candidates are explicit variants of the baseline signal",()=>{
 assert.equal(typeof strategySignal,"function");
});
