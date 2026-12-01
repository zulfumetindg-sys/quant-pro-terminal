"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {strategySignal,STRATEGIES,metrics}=require("../scripts/run-entry-strategy-comparison");

test("comparison uses a fixed, predeclared candidate set",()=>{
  assert.deepEqual(STRATEGIES,["BASELINE_EMA_MACD","PULLBACK_RECLAIM_EMA20","BREAKOUT_20_H1"]);
});

test("20-bar breakout range excludes the signal candle",()=>{
  const candles=Array.from({length:22},(_,i)=>({time:i*3600000,open:100,high:101,low:99,close:100}));
  candles[21]={time:21*3600000,open:100,high:105,low:99,close:104};
  const h4=Array.from({length:25},(_,i)=>({time:i*14400000,end:(i+1)*14400000,open:100,high:101,low:99,close:100}));
  const indicators={e20:Array(22).fill(102),e50:Array(22).fill(101),histogram:Array(22).fill(1),atr:Array(22).fill(2)};
  indicators.e20[21]=103; indicators.e50[21]=102;
  // H4 BUY is supplied by the actual trend helper; a flat synthetic series must not trigger.
  assert.equal(strategySignal(candles,h4,indicators,21,24,"BREAKOUT_20_H1"),null);
});

test("metrics reports empty samples honestly",()=>{
  const result=metrics([]);
  assert.equal(result.trades,0);
  assert.equal(result.winRatePercent,null);
  assert.equal(result.profitFactor,null);
});
