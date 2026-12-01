"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {strategySignal,STRATEGIES,metrics,calculateTradeBid}=require("../scripts/run-entry-strategy-comparison");

test("comparison uses a fixed, predeclared candidate set",()=>{
  assert.deepEqual(STRATEGIES,["BASELINE_EMA_MACD","PULLBACK_RECLAIM_EMA20","BREAKOUT_20_H1"]);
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

test("block bootstrap is deterministic and reports a confidence interval",()=>{\n  const trades=Array.from({length:50},(_,i)=>({netR:i%2===0?1:-0.5}));\n  const {blockBootstrapExpectancyCI}=require("../scripts/run-entry-strategy-comparison");\n  assert.deepEqual(blockBootstrapExpectancyCI(trades),blockBootstrapExpectancyCI(trades));\n  assert.equal(blockBootstrapExpectancyCI([]).lower95,null);\n});\n\ntest("metrics reports empty samples honestly",()=>{
  const result=metrics([]);
  assert.equal(result.trades,0);
  assert.equal(result.winRatePercent,null);
  assert.equal(result.profitFactor,null);
});
