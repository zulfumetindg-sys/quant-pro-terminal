"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const engine=require("../lib/strategy-comparison-engine");

function candles(count=24*70) {
  const out=[];
  const start=Date.UTC(2026,0,1);
  let p=2000;
  for(let i=0;i<count;i++) {
    const drift=0.08+Math.sin(i/17)*0.03;
    const open=p, close=p+drift;
    out.push({time:start+i*3600000,open,high:Math.max(open,close)+0.4,
      low:Math.min(open,close)-0.4,close});
    p=close;
  }
  return out;
}

test("D1 aggregation uses completed UTC-day buckets and correct OHLC",()=>{
  const h1=candles();
  const d1=engine.aggregateD1(h1);
  assert.ok(d1.length>=50);
  const day=d1[10];
  assert.equal(day.end,day.time+86400000);
  assert.ok(day.high>=day.open&&day.high>=day.close);
  assert.ok(day.low<=day.open&&day.low<=day.close);
});

test("D1 index selects only a candle closed by signal time",()=>{
  const d1=[{time:0,end:86400000},{time:86400000,end:172800000}];
  assert.equal(engine.findD1Index(d1,86399999),-1);
  assert.equal(engine.findD1Index(d1,86400000),0);
  assert.equal(engine.findD1Index(d1,172800000),1);
});

test("metrics include expectancy, profit factor, drawdown and losing streak",()=>{
  const trades=[1,-0.5,-1,2,-0.25].map((netR,i)=>({
    netR,signalTime:new Date(i*3600000).toISOString(),
    exitTime:new Date((i+1)*3600000).toISOString(),exitReason:"TIME_EXIT"
  }));
  const m=engine.metrics(trades);
  assert.equal(m.tradeCount,5);
  assert.equal(m.expectancyR,0.25);
  assert.equal(m.maxConsecutiveLosses,2);
  assert.equal(m.maxDrawdownR,1.5);
  assert.equal(m.exitReasons.timeExit,5);
});

test("comparison exposes five fixed strategy variants and both cost stresses",()=>{
  const result=engine.runComparison(candles());
  assert.equal(result.strategySet.length,5);
  assert.ok(result.results.length>=5*3*2);
  assert.equal(result.executionStatus,"RESEARCH_ONLY_NOT_TRADE_READY");
  assert.ok(result.results.every(x=>x.slippagePerSideUSD===0.1||x.slippagePerSideUSD===0.2));
});
