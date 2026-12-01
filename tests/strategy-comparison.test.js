"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const engine=require("../lib/strategy-comparison-engine");

function strongTrendCandles(count=24*80) {
  const out=[]; const start=Date.UTC(2026,0,1); let p=2000;
  for(let i=0;i<count;i++){const open=p,close=p+(0.1+i*0.0002);out.push({time:start+i*3600000,open,high:close+0.05,low:open-0.05,close});p=close;}
  return out;
}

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


test("H4 Bollinger candidate only accepts a completed London-session upside breakout with expanded D1 ATR",()=>{
  const start=Date.UTC(2026,0,1,8), h4=[];
  for(let i=0;i<121;i++){
    const time=start+i*4*3600000, close=i===120?2020:2000;
    h4.push({time,end:time+4*3600000,open:2000,high:i===120?2021:2001,
      low:i===120?1999:1999,close});
  }
  const d1=[]; let p=2000;
  for(let i=0;i<121;i++){
    const range=i>=108?8:2, time=Date.UTC(2026,0,1)+i*86400000;
    d1.push({time,end:time+86400000,open:p,high:p+range/2,low:p-range/2,close:p});
  }
  const result=engine.h4BollingerSignal(h4,d1,120,120);
  assert.equal(result.gate,null);
  assert.equal(result.signal.side,"BUY");
  assert.ok(result.signal.stop<h4[120].low);
});

test("H4 Bollinger candidate blocks missing D1 ATR100 history and non-London signals",()=>{
  const start=Date.UTC(2026,0,1,20), h4=[];
  for(let i=0;i<121;i++){
    const time=start+i*4*3600000, close=i===120?2020:2000;
    h4.push({time,end:time+4*3600000,open:2000,high:close+1,low:1999,close});
  }
  const d1=[]; for(let i=0;i<121;i++){const time=Date.UTC(2026,0,1)+i*86400000;d1.push({time,end:time+86400000,open:2000,high:2001,low:1999,close:2000});}
  assert.equal(engine.h4BollingerSignal(h4,d1,120,80).gate,"D1_ATR100_WARMUP");
  assert.equal(engine.h4BollingerSignal(h4,d1,120,120).gate,"D1_VOLATILITY_NOT_EXPANDED");
});

test("rolling ATR and Bollinger calculations have explicit warmup",()=>{
  const bars=Array.from({length:25},(_,i)=>({open:100,high:101,low:99,close:100+i*0.1}));
  assert.equal(engine.rollingAtr(bars,14)[13],null);
  assert.ok(Number.isFinite(engine.rollingAtr(bars,14)[14]));
  assert.equal(engine.bollingerAt(bars,18),null);
  assert.ok(engine.bollingerAt(bars,19).upper>engine.bollingerAt(bars,19).middle);
});


test("H4 Bollinger volatility filter uses only the prior 50 ATR values and has a warmup gate",()=>{
  const start=Date.UTC(2026,0,1,20), h4=[];
  for(let i=0;i<121;i++){
    const time=start+i*4*3600000, close=i===120?2020:2000;
    h4.push({time,end:time+4*3600000,open:2000,high:close+1,low:1999,close});
  }
  const atr=Array(121).fill(2); atr[120]=4;
  const result=engine.h4BollingerSignal(h4,[],120,-1,{h4Atr14:atr},"H4_ATR14_GT_MEDIAN50");
  assert.equal(result.gate,null);
  assert.equal(result.signal.side,"BUY");
  assert.equal(engine.h4BollingerSignal(h4,[],63,-1,{h4Atr14:atr},"H4_ATR14_GT_MEDIAN50").gate,"H4_ATR50_WARMUP");
});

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

test("comparison exposes seven fixed strategy variants and both cost stresses",()=>{
  const result=engine.runComparison(candles());
  assert.equal(result.strategySet.length,7);
  assert.ok(result.results.length>=7*3*2);
  assert.equal(result.executionStatus,"RESEARCH_ONLY_NOT_TRADE_READY");
  assert.ok(result.results.every(x=>x.slippagePerSideUSD===0.1||x.slippagePerSideUSD===0.2));
});

test("breakout model emits a BUY only after a completed close clears the prior 20-bar high",()=>{
  const h1=strongTrendCandles();
  const h4=require("../api/backtest").__test.makeH4(h1);
  const d1=engine.aggregateD1(h1);
  const indicators=require("../api/backtest").__test.buildIndicators(h1);
  const i=h1.length-5; indicators.histogram[i]=1;
  const closeTime=h1[i].time+3600000;
  const h4Index=h4.findIndex(x=>x.end>closeTime)-1;
  const d1Index=engine.findD1Index(d1,closeTime);
  const result=engine.candidateSignal("B_20_BAR_BREAKOUT","ON",h1,h4,d1,indicators,i,h4Index,d1Index);
  assert.equal(result.gate,null);
  assert.equal(result.signal.side,"BUY");
});

test("pullback model rejects a trend candle that never touched EMA20",()=>{
  const h1=candles(24*80);
  const core=require("../api/backtest").__test;
  const h4=core.makeH4(h1), d1=engine.aggregateD1(h1), indicators=core.buildIndicators(h1);
  const i=h1.length-5, closeTime=h1[i].time+3600000; indicators.histogram[i]=1;
  const h4Index=h4.findIndex(x=>x.end>closeTime)-1, d1Index=engine.findD1Index(d1,closeTime);
  const result=engine.candidateSignal("A_PULLBACK_RECLAIM","OFF",h1,h4,d1,indicators,i,h4Index,d1Index);
  assert.equal(result.signal,null);
  assert.equal(result.gate,"PULLBACK_NOT_TOUCHED");
});

test("comparison API mode returns seven models across three periods without changing the live route",async()=>{
  const handler=require("../api/backtest");
  const values=[];
  const start=Date.UTC(2026,1,1);
  let price=2500;
  const count=303*24;
  for(let i=0;i<count;i++){
    const drift=0.015+Math.sin(i/37)*0.012;
    const open=price,close=price+drift;
    values.push({datetime:new Date(start+i*3600000).toISOString().slice(0,19).replace("T"," "),
      open:String(open),high:String(Math.max(open,close)+0.18),
      low:String(Math.min(open,close)-0.18),close:String(close)});
    price=close;
  }
  const oldFetch=global.fetch, oldKey=process.env.TWELVE_DATA_API_KEY;
  global.fetch=async()=>({ok:true,json:async()=>({values})});
  process.env.TWELVE_DATA_API_KEY="test-key";
  const response={headers:{},code:200,body:null,setHeader(k,v){this.headers[k]=v;},
    status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  try{
    await handler({method:"GET",query:{mode:"compare"}},response);
  } finally {
    global.fetch=oldFetch;
    if(oldKey===undefined) delete process.env.TWELVE_DATA_API_KEY; else process.env.TWELVE_DATA_API_KEY=oldKey;
  }
  assert.equal(response.code,200);
  assert.equal(response.body.results.length,42);
  assert.equal(response.body.strategySet.length,7);
  assert.equal(response.body.walkForwardProtocol.previouslyViewedPeriod,"EYLUL_KASIM");
  assert.equal(response.body.executionStatus,"RESEARCH_ONLY_NOT_TRADE_READY");
});
