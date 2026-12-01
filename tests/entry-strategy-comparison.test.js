"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {strategySignal,STRATEGIES,PERIODS,metrics,calculateTradeBid}=require("../scripts/run-entry-strategy-comparison");

test("comparison uses a fixed, predeclared candidate set",()=>{
  assert.deepEqual(STRATEGIES,["BASELINE_EMA_MACD","PULLBACK_RECLAIM_EMA20","BREAKOUT_20_H1","ASIA_RANGE_BREAKOUT","RSI2_RECLAIM_H4_TREND","EMA20_WICK_RECLAIM_H4","BREAKOUT_RETEST_20_H1"]);
});


test("2026 YTD is a separate untouched holdout and not mixed into development",()=>{
  const period=PERIODS.find(x=>x.name==="2026_YTD");
  assert.equal(period?.partition,"UNSEEN_2026_HOLDOUT");
  assert.equal(period?.start,"2026-01-01T00:00:00Z");
  assert.equal(period?.end,"2026-10-01T15:00:00Z");
  assert.equal(PERIODS.filter(x=>x.partition==="DEVELOPMENT").length,2);
});

test("20-bar breakout excludes the signal candle high from its reference range",()=>{
  const candles=Array.from({length:23},(_,i)=>({time:i*3600000,open:100,high:101,low:99,close:100}));
  candles[21]={time:21*3600000,open:100,high:105,low:99,close:102};
  candles[22]={time:22*3600000,open:102,high:103,low:101,close:102};
  const h4=Array.from({length:25},(_,i)=>({time:i*14400000,end:(i+1)*14400000,open:80+i,high:81+i,low:79+i,close:80+i}));
  const indicators={e20:Array(23).fill(101),e50:Array(23).fill(100),histogram:Array(23).fill(1),atr:Array(23).fill(2)};
  const signal=strategySignal(candles,h4,indicators,21,24,"BREAKOUT_20_H1");
  assert.equal(signal?.side,"BUY");
});



test("breakout-retest requires a prior completed breakout and a later reclaim of its level",()=>{
  const candles=Array.from({length:27},(_,i)=>({time:i*3600000,open:100,high:101,low:99,close:100}));
  candles[24]={time:24*3600000,open:100,high:103,low:100,close:102};
  candles[25]={time:25*3600000,open:102,high:103,low:100.5,close:102};
  candles[26]={time:26*3600000,open:102,high:103,low:101,close:102};
  const h4=Array.from({length:25},(_,i)=>({time:i*14400000,end:(i+1)*14400000,open:80+i,high:82+i,low:79+i,close:81+i}));
  const indicators={e20:Array(27).fill(101),e50:Array(27).fill(100),histogram:Array(27).fill(1),atr:Array(27).fill(2)};
  const signal=strategySignal(candles,h4,indicators,25,24,"BREAKOUT_RETEST_20_H1");
  assert.equal(signal?.side,"BUY");
  candles[25].low=102;
  assert.equal(strategySignal(candles,h4,indicators,25,24,"BREAKOUT_RETEST_20_H1"),null);
});

test("Asia range breakout uses only the completed 00:00-05:00 UTC range and completed H4 trend",()=>{
  const start=Date.parse("2025-01-02T00:00:00Z");
  const candles=Array.from({length:8},(_,i)=>({
    time:start+i*3600000,open:100,high:i<6?101:103,low:99,close:i===6?102:100
  }));
  candles[7].open=102;
  const h4=Array.from({length:25},(_,i)=>({
    time:i*14400000,end:(i+1)*14400000,open:80+i,high:82+i,low:79+i,close:81+i
  }));
  const indicators={e20:Array(8).fill(101),e50:Array(8).fill(100),histogram:Array(8).fill(1),atr:Array(8).fill(2)};
  const signal=strategySignal(candles,h4,indicators,6,24,"ASIA_RANGE_BREAKOUT");
  assert.equal(signal?.side,"BUY");
  assert.equal(signal?.asiaRangeHigh,101);
  candles[3].time+=3600000;
  assert.equal(strategySignal(candles,h4,indicators,6,24,"ASIA_RANGE_BREAKOUT"),null);
});


test("RSI2 pullback requires oversold-to-recovery crossing in completed H4 uptrend",()=>{
  const candles=Array.from({length:8},(_,i)=>({time:i*3600000,open:100,high:103,low:99,close:102}));
  candles[6].open=102;
  const h4=Array.from({length:25},(_,i)=>({time:i*14400000,end:(i+1)*14400000,open:80+i,high:82+i,low:79+i,close:81+i}));
  const indicators={e20:Array(8).fill(101),e50:Array(8).fill(100),histogram:Array(8).fill(1),atr:Array(8).fill(2),rsi2:Array(8).fill(50)};
  indicators.rsi2[4]=8; indicators.rsi2[5]=14;
  const signal=strategySignal(candles,h4,indicators,5,24,"RSI2_RECLAIM_H4_TREND");
  assert.equal(signal?.side,"BUY");
  indicators.rsi2[4]=12;
  assert.equal(strategySignal(candles,h4,indicators,5,24,"RSI2_RECLAIM_H4_TREND"),null);
});

test("EMA20 wick-reclaim requires prior close above EMA and a touch followed by close above",()=>{
  const candles=Array.from({length:8},(_,i)=>({time:i*3600000,open:100,high:103,low:99,close:102}));
  candles[6].open=102;
  candles[5].low=100;
  const h4=Array.from({length:25},(_,i)=>({time:i*14400000,end:(i+1)*14400000,open:80+i,high:82+i,low:79+i,close:81+i}));
  const indicators={e20:Array(8).fill(101),e50:Array(8).fill(100),histogram:Array(8).fill(1),atr:Array(8).fill(2)};
  const signal=strategySignal(candles,h4,indicators,5,24,"EMA20_WICK_RECLAIM_H4");
  assert.equal(signal?.side,"BUY");
  candles[4].close=100;
  assert.equal(strategySignal(candles,h4,indicators,5,24,"EMA20_WICK_RECLAIM_H4"),null);
});

test("BID OHLC cost model charges full spread on BUY entry and SELL exit only",()=>{
  const candles=Array.from({length:3},(_,i)=>({time:i*3600000,open:100,high:102,low:99,close:101}));
  const buy=calculateTradeBid(candles,0,{side:"BUY",atr:1},0,2,true,0.5);
  assert.equal(buy.entry,100.5);
  assert.equal(buy.entrySpreadUSD,0.5);
  assert.equal(buy.exitSpreadUSD,0);
  const sell=calculateTradeBid(candles,0,{side:"SELL",atr:1},0,2,true,0.5);
  assert.equal(sell.entry,100);
  assert.equal(sell.entrySpreadUSD,0);
  assert.equal(sell.exitSpreadUSD,0.5);
});

test("block bootstrap is deterministic and reports a confidence interval",()=>{
  const trades=Array.from({length:50},(_,i)=>({netR:i%2===0?1:-0.5}));
  const {blockBootstrapExpectancyCI}=require("../scripts/run-entry-strategy-comparison");
  assert.deepEqual(blockBootstrapExpectancyCI(trades),blockBootstrapExpectancyCI(trades));
  assert.equal(blockBootstrapExpectancyCI([]).lower95,null);
});

test("metrics reports empty samples honestly",()=>{
  const result=metrics([]);
  assert.equal(result.trades,0);
  assert.equal(result.winRatePercent,null);
  assert.equal(result.profitFactor,null);
});
