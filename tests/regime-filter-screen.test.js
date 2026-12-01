"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {THRESHOLDS,H4_THRESHOLDS,DEV_PERIODS}=require("../scripts/run-regime-filter-screen");
const {THRESHOLDS:ADX_THRESHOLDS,DEVELOPMENT:ADX_DEVELOPMENT,adxSeries}=require("../scripts/run-adx-regime-screen");
const {strategySignal}=require("../scripts/run-entry-strategy-comparison");

test("regime screen is a fixed development-only threshold grid",()=>{
 assert.deepEqual(THRESHOLDS,[0.05,0.10,0.15,0.20,0.30]);
 assert.deepEqual(H4_THRESHOLDS,[0.02,0.04,0.06,0.08,0.10]);
 assert.equal(DEV_PERIODS.some(p=>p.partition==="FINAL_HOLDOUT"),false);
});



test("ADX screen uses a fixed grid and development years only",()=>{
 assert.deepEqual(ADX_THRESHOLDS,[10,15,20,25,30,35]);
 assert.deepEqual(ADX_DEVELOPMENT.map(p=>p.name),["2022","2023"]);
});

test("Wilder ADX becomes high on a persistent one-directional trend",()=>{
 const candles=Array.from({length:50},(_,i)=>({
  time:i*3600000,open:100+i,high:101+i,low:99+i,close:100.5+i
 }));
 const values=adxSeries(candles,14);
 assert.equal(values.slice(0,27).every(v=>v===null),true);
 assert.ok(values[49]>90 && values[49]<=100);
});

test("H4 strength candidate filters using completed H4 EMA separation percent",()=>{
 const candles=Array.from({length:24},(_,i)=>({time:i*3600000,open:120,high:121,low:119,close:120}));
 const h4=Array.from({length:25},(_,i)=>({time:i*14400000,end:(i+1)*14400000,open:100+i*2,high:103+i*2,low:99+i*2,close:102+i*2}));
 const indicators={e20:Array(24).fill(110),e50:Array(24).fill(105),histogram:Array(24).fill(0.1),atr:Array(24).fill(2)};
 const accepted=strategySignal(candles,h4,indicators,22,24,"H4_STRENGTH_0.02");
 assert.equal(accepted?.side,"BUY");
 assert.ok(accepted.trendDiagnostics.h4EmaSpreadPercent>=0.02);
 assert.equal(strategySignal(candles,h4,indicators,22,24,"H4_STRENGTH_10.00"),null);
});

test("MACD zero-cross candidate requires a completed H1 histogram cross",()=>{
 const candles=Array.from({length:24},(_,i)=>({time:i*3600000,open:120,high:121,low:119,close:120}));
 const h4=Array.from({length:25},(_,i)=>({time:i*14400000,end:(i+1)*14400000,open:100+i,high:102+i,low:99+i,close:101+i}));
 const indicators={e20:Array(24).fill(110),e50:Array(24).fill(105),histogram:Array(24).fill(0.1),atr:Array(24).fill(2)};
 indicators.histogram[21]=-0.1;
 assert.equal(strategySignal(candles,h4,indicators,22,24,"MACD_ZERO_CROSS")?.side,"BUY");
 indicators.histogram[21]=0.05;
 assert.equal(strategySignal(candles,h4,indicators,22,24,"MACD_ZERO_CROSS"),null);
});
