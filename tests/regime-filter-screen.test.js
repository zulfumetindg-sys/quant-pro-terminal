"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {THRESHOLDS,H4_THRESHOLDS,DEV_PERIODS}=require("../scripts/run-regime-filter-screen");
const {THRESHOLDS:ADX_THRESHOLDS,DEVELOPMENT:ADX_DEVELOPMENT,adxSeries}=require("../scripts/run-adx-regime-screen");
const {DEVELOPMENT:D1_DEVELOPMENT,CANDIDATES:D1_CANDIDATES,buildD1Diagnostics}=require("../scripts/run-d1-confirmation-screen");
const {DEVELOPMENT:SESSION_DEVELOPMENT,CANDIDATES:SESSION_CANDIDATES}=require("../scripts/run-session-screen");
const {DEVELOPMENT:EXIT_DEVELOPMENT,CANDIDATES:EXIT_CANDIDATES,customTrade}=require("../scripts/run-exit-policy-screen");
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




test("exit policy screen is fixed and development-only",()=>{
 assert.deepEqual(EXIT_DEVELOPMENT.map(p=>p.name),["2022","2023"]);
 assert.deepEqual(EXIT_CANDIDATES,["FIXED_2R","H1_EMA20_CLOSE","H1_EMA50_CLOSE","H1_MACD_FLIP","H4_TREND_FLIP"]);
});

test("EMA20 close exit occurs only after the completed H1 candle confirms the exit",()=>{
 const candles=[
  {time:0,open:100,high:101,low:99,close:100},
  {time:3600000,open:100,high:103,low:99,close:102},
  {time:7200000,open:102,high:103,low:100,close:100}
 ];
 const indicators={e20:[101,101,101],e50:[99,99,99],histogram:[1,1,1]};
 const h4=[];
 const trade=customTrade(candles,h4,indicators,0,{side:"BUY",atr:2},"H1_EMA20_CLOSE",2);
 assert.equal(trade.exitReason,"H1_EMA20_CLOSE");
 assert.equal(trade.exitIndex,2);
 assert.ok(trade.netR<0);
});

test("session screen has fixed timezone-aware windows and development-only dates",()=>{
 assert.deepEqual(SESSION_DEVELOPMENT.map(p=>p.name),["2022","2023"]);
 assert.deepEqual(SESSION_CANDIDATES,["SESSION_LONDON_AM","SESSION_NY_AM","SESSION_OVERLAP","SESSION_ACTIVE_UTC"]);
});

test("session filter uses the next H1 entry timestamp and London DST rules",()=>{
 const start=Date.parse("2025-01-02T01:00:00Z");
 const candles=Array.from({length:24},(_,i)=>({time:start+i*3600000,open:120,high:121,low:119,close:120}));
 const h4=Array.from({length:25},(_,i)=>({time:i*14400000,end:(i+1)*14400000,open:100+i,high:102+i,low:99+i,close:101+i}));
 const indicators={e20:Array(24).fill(110),e50:Array(24).fill(105),histogram:Array(24).fill(0.1),atr:Array(24).fill(2)};
 assert.equal(strategySignal(candles,h4,indicators,6,24,"SESSION_LONDON_AM")?.side,"BUY");
 assert.equal(strategySignal(candles,h4,indicators,5,24,"SESSION_LONDON_AM"),null);
});

test("D1 screen is limited to 2022-2023 and uses fixed candidates",()=>{
 assert.deepEqual(D1_DEVELOPMENT.map(p=>p.name),["2022","2023"]);
 assert.deepEqual(D1_CANDIDATES,["D1_ALIGNMENT","D1_EMA_ORDER"]);
});

test("D1 confirmation is not visible until the UTC day is complete",()=>{
 const candles=[];
 for(let day=0;day<60;day++){
  for(let hour=0;hour<24;hour++){
   const close=100+day+hour/100;
   candles.push({time:day*86400000+hour*3600000,open:close-0.01,high:close+0.1,low:close-0.1,close});
  }
 }
 const result=buildD1Diagnostics(candles);
 const lastHourOfDay49=49*24+23;
 assert.equal(result.byH1[lastHourOfDay49-1],null);
 assert.equal(result.byH1[lastHourOfDay49]?.confirmation,"BUY");
 assert.ok(result.daily.length>=50);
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
