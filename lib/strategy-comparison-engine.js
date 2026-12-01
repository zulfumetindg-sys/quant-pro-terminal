"use strict";

const base = require("../api/backtest").__test;

const SYMBOL = "XAU/USD";
const SPREAD_USD = 0.30;
const SLIPPAGES = [0.10, 0.20];
const STOP_ATR = 1.5;
const TARGET_R = 2.0;
const MAX_HOLD_HOURS = 72;
const MAX_ENTRY_DISTANCE_PERCENT = 0.10;
const PERIODS = [
  { name: "MAYIS_HAZIRAN", start: "2026-05-01T00:00:00Z", end: "2026-07-01T00:00:00Z" },
  { name: "TEMMUZ_AGUSTOS", start: "2026-07-01T00:00:00Z", end: "2026-09-01T00:00:00Z" },
  { name: "EYLUL_KASIM", start: "2026-09-01T00:00:00Z", end: "2026-12-01T00:00:00Z" }
];

function aggregateD1(h1, now=Date.now()) {
  const groups = new Map();
  for (const c of h1) {
    const day = Math.floor(c.time / 86400000) * 86400000;
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(c);
  }
  return [...groups.entries()].sort((a,b)=>a[0]-b[0]).flatMap(([time, bars]) => {
    bars.sort((a,b)=>a.time-b.time);
    if (time + 86400000 > now ||
        bars.length < 20 ||
        bars[0].time > time + 3600000 ||
        bars[bars.length-1].time < time + 22*3600000) return [];
    for (let i=1;i<bars.length;i++) if (bars[i].time-bars[i-1].time > 2*3600000) return [];
    return [{
      time, end:time+86400000, open:bars[0].open,
      high:Math.max(...bars.map(x=>x.high)),
      low:Math.min(...bars.map(x=>x.low)),
      close:bars[bars.length-1].close
    }];
  });
}

function d1Direction(d1, index) {
  if (index < 49) return null;
  const closes=d1.slice(0,index+1).map(x=>x.close);
  const fast=base.ema(closes,20), slow=base.ema(closes,50), close=closes.at(-1);
  if (![fast,slow,close].every(Number.isFinite)) return null;
  if (fast>slow && close>fast && close>slow) return "BUY";
  if (fast<slow && close<fast && close<slow) return "SELL";
  return "WAIT";
}

function findD1Index(d1, closeTime) {
  let lo=0, hi=d1.length-1, answer=-1;
  while(lo<=hi) {
    const mid=(lo+hi)>>1;
    if(d1[mid].end<=closeTime){answer=mid;lo=mid+1;} else hi=mid-1;
  }
  return answer;
}

function closeTimeTooOld(signalCloseTime,d1CloseTime) { return signalCloseTime-d1CloseTime>72*3600000; }

function candidateSignal(model, d1Mode, candles, h4, d1, indicators, i, h4Index, d1Index) {
  if(h4Index<20) return {signal:null,gate:"H4_WARMUP"};
  const close=candles[i].close;
  const h1Trend=indicators.e20[i]>indicators.e50[i]&&close>indicators.e20[i]&&close>indicators.e50[i]?"BUY":
    indicators.e20[i]<indicators.e50[i]&&close<indicators.e20[i]&&close<indicators.e50[i]?"SELL":"WAIT";
  if(h1Trend==="WAIT") return {signal:null,gate:"H1_DIRECTION_NOT_CONFIRMED"};
  const h4Trend=base.trend(h4,h4Index,8,20);
  if(!h4Trend||h4Trend==="WAIT") return {signal:null,gate:"H4_DIRECTION_NOT_CONFIRMED"};
  if(h1Trend!==h4Trend) return {signal:null,gate:"H1_H4_DIRECTION_MISMATCH"};
  const histogram=indicators.histogram[i];
  if(histogram===null||!Number.isFinite(histogram)||
    (h1Trend==="BUY"&&histogram<=0)||(h1Trend==="SELL"&&histogram>=0)) {
    return {signal:null,gate:"MACD_DIRECTION_MISMATCH"};
  }
  const atr=indicators.atr[i];
  if(!Number.isFinite(atr)||atr<=0) return {signal:null,gate:"ATR_UNAVAILABLE"};
  const signal={side:h1Trend,atr};
  if(d1Mode==="ON") {
    if(d1Index<49||!d1[d1Index]||closeTimeTooOld(candles[i].time+3600000,d1[d1Index].end)) {
      return {signal:null,gate:"D1_WARMUP_OR_MISSING"};
    }
    const direction=d1Direction(d1,d1Index);
    if(direction!==h1Trend) return {signal:null,gate:"D1_DIRECTION_MISMATCH"};
  }
  if(model==="A_PULLBACK_RECLAIM") {
    const ema20=indicators.e20[i];
    const touched=h1Trend==="BUY"?candles[i].low<=ema20:candles[i].high>=ema20;
    if(!touched) return {signal:null,gate:"PULLBACK_NOT_TOUCHED"};
    const reclaimed=h1Trend==="BUY"?close>ema20:close<ema20;
    if(!reclaimed) return {signal:null,gate:"PULLBACK_NO_RECLAIM"};
  } else if(model==="B_20_BAR_BREAKOUT") {
    if(i<20) return {signal:null,gate:"BREAKOUT_WARMUP"};
    const previous=candles.slice(i-20,i);
    const level=h1Trend==="BUY"?Math.max(...previous.map(x=>x.high)):Math.min(...previous.map(x=>x.low));
    const broken=h1Trend==="BUY"?close>level:close<level;
    if(!broken) return {signal:null,gate:"BREAKOUT_NOT_CONFIRMED"};
  } else if(model!=="CONTROL") {
    return {signal:null,gate:"UNKNOWN_MODEL"};
  }
  const nextOpen=candles[i+1]?.open;
  const distance=Number.isFinite(nextOpen)&&close>0?Math.abs(nextOpen-close)/Math.abs(close)*100:Infinity;
  if(distance>MAX_ENTRY_DISTANCE_PERCENT) return {signal:null,gate:"ENTRY_DISTANCE"};
  return {signal,gate:null};
}

function metrics(trades) {
  const rs=trades.map(x=>x.netR);
  const wins=rs.filter(x=>x>0), losses=rs.filter(x=>x<0);
  const grossWin=wins.reduce((a,b)=>a+b,0), grossLoss=Math.abs(losses.reduce((a,b)=>a+b,0));
  let equity=0, peak=0, maxDD=0, streak=0, maxStreak=0;
  for(const r of rs){equity+=r;peak=Math.max(peak,equity);maxDD=Math.max(maxDD,peak-equity);streak=r<0?streak+1:0;maxStreak=Math.max(maxStreak,streak);}
  const durations=trades.map(t=>(Date.parse(t.exitTime)-Date.parse(t.signalTime))/3600000).filter(Number.isFinite);
  return {
    tradeCount:trades.length, wins:wins.length, losses:losses.length,
    winRatePercent:trades.length?+(wins.length/trades.length*100).toFixed(2):null,
    expectancyR:trades.length?+(rs.reduce((a,b)=>a+b,0)/trades.length).toFixed(4):null,
    profitFactor:grossLoss?+(grossWin/grossLoss).toFixed(3):grossWin?"NO_LOSSES":null,
    netR:+rs.reduce((a,b)=>a+b,0).toFixed(3), maxDrawdownR:+maxDD.toFixed(3),
    maxConsecutiveLosses:maxStreak,
    averageHoldingHours:durations.length?+(durations.reduce((a,b)=>a+b,0)/durations.length).toFixed(2):null,
    exitReasons:{stopLoss:trades.filter(x=>x.exitReason==="STOP_LOSS").length,
      takeProfit:trades.filter(x=>x.exitReason==="TAKE_PROFIT").length,
      timeExit:trades.filter(x=>x.exitReason==="TIME_EXIT").length},
    insufficientSample:trades.length<30
  };
}

function simulate(candles,h4,d1,indicators,period,model,d1Mode,slippage) {
  const start=Date.parse(period.start), end=Date.parse(period.end);
  const h1Warm=candles.filter(c=>c.time+3600000<=start);
  const h4Warm=h4.filter(c=>c.end<=start);
  const d1Warm=d1.filter(c=>c.end<=start);
  const warmup={h1:h1Warm.length>=400,h4:h4Warm.length>=100,d1:d1Mode==="OFF"||d1Warm.length>=50};
  if(!warmup.h1||!warmup.h4||!warmup.d1) return {
    model,d1Filter:d1Mode,slippagePerSideUSD:slippage,period:period.name,
    status:"WARMUP_INCOMPLETE",warmup,metrics:null,gateCounts:{}
  };
  const inPeriod=candles.filter(c=>c.time>=start&&c.time<end);
  if(!inPeriod.length) return {model,d1Filter:d1Mode,slippagePerSideUSD:slippage,period:period.name,status:"NO_PERIOD_DATA",warmup,metrics:null,gateCounts:{}};
  const allPeriod=candles.filter(c=>c.time>=start&&c.time<end);
  const maxGap=72*3600000;
  let continuity=allPeriod[0].time-start<=maxGap;
  for(let k=1;k<allPeriod.length;k++) if(allPeriod[k].time-allPeriod[k-1].time>maxGap) continuity=false;
  if(!continuity) return {model,d1Filter:d1Mode,slippagePerSideUSD:slippage,period:period.name,status:"DATA_GAP",warmup,metrics:null,gateCounts:{}};

  const trades=[], gates={BASE_TREND_OR_MACD:0,PULLBACK_NOT_TOUCHED:0,PULLBACK_NO_RECLAIM:0,BREAKOUT_WARMUP:0,BREAKOUT_NOT_CONFIRMED:0,D1_WARMUP_OR_MISSING:0,D1_DIRECTION_MISMATCH:0,ENTRY_DISTANCE:0,ACCEPTED:0};
  let h4Index=-1, i=Math.max(60,candles.findIndex(c=>c.time>=start)), openTrade=null;
  const lastIndex=candles.findIndex(c=>c.time>=end);
  const maxIndex=lastIndex>=0?lastIndex-1:candles.length-1;
  while(i<maxIndex) {
    const closeTime=candles[i].time+3600000;
    if(closeTime<=start||closeTime>=end){i++;continue;}
    while(h4Index+1<h4.length&&h4[h4Index+1].end<=closeTime)h4Index++;
    const d1Index=findD1Index(d1,closeTime);
    const result=candidateSignal(model,d1Mode,candles,h4,d1,indicators,i,h4Index,d1Index);
    if(!result.signal){gates[result.gate]=(gates[result.gate]||0)+1;i++;continue;}
    const nextOpen=candles[i+1]?.open;
    const distance=Math.abs(nextOpen-candles[i].close)/Math.abs(candles[i].close)*100;
    if(!Number.isFinite(distance)||distance>MAX_ENTRY_DISTANCE_PERCENT){gates.ENTRY_DISTANCE++;i++;continue;}
    gates.ACCEPTED++;
    const trade=base.calculateTrade(candles,i,result.signal,slippage,maxIndex,true);
    if(trade.open){openTrade=trade;break;}
    const exitIndex=trade.exitIndex;delete trade.exitIndex;trades.push(trade);
    i=Math.max(i+1,exitIndex+1);
  }
  const lastClose=allPeriod.at(-1).time+3600000;
  if(lastClose<end-maxGap) return {model,d1Filter:d1Mode,slippagePerSideUSD:slippage,period:period.name,status:"PERIOD_END_GAP",warmup,metrics:null,gateCounts:gates};
  return {
    model,d1Filter:d1Mode,slippagePerSideUSD:slippage,period:period.name,
    status:"OK",warmup,periodStart:new Date(start).toISOString(),periodEnd:new Date(end).toISOString(),
    tradeCount:trades.length,gateCounts:gates,metrics:metrics(trades),
    openTrade:openTrade?{status:"OPEN_NOT_COUNTED",side:openTrade.side}:null,
    closedTrades:trades.slice(-10),
    costModel:{assumedSpreadUSD:SPREAD_USD,slippagePerSideUSD:slippage,
      commission:"NOT_INCLUDED_UNVERIFIED",swap:"NOT_INCLUDED_UNVERIFIED"},
    entryModel:model==="CONTROL"?"NEXT_H1_OPEN_CONTROL":model
  };
}


function runComparison(candles, now=Date.now()) {
  const h4=base.makeH4(candles).filter(x=>x.end<=now), d1=aggregateD1(candles,now), indicators=base.buildIndicators(candles);
  const models=[["CONTROL","OFF"],["A_PULLBACK_RECLAIM","OFF"],["A_PULLBACK_RECLAIM","ON"],["B_20_BAR_BREAKOUT","OFF"],["B_20_BAR_BREAKOUT","ON"]];
  const results=[];
  for(const period of PERIODS) {
    for(const [model,d1Mode] of models) {
      for(const slippage of SLIPPAGES) results.push(simulate(candles,h4,d1,indicators,period,model,d1Mode,slippage));
    }
  }
  const labelledResults=results.map(result=>({...result, sampleRole:result.period==="EYLUL_KASIM"?"PREVIOUSLY_VIEWED_EXPLORATORY":"DEVELOPMENT_SEGMENT"}));
  return {
    engine:"QUANT_PRO_STRATEGY_COMPARISON_V1",
    mode:"RESEARCH_ONLY",
    symbol:SYMBOL,
    timeframe:"H1 + COMPLETED H4; optional COMPLETED UTC D1 filter",
    strategySet:models.map(([model,d1Filter])=>({model,d1Filter})),
    data:{provider:"Twelve Data",h1Count:candles.length,h4Count:h4.length,d1Count:d1.length,
      firstCandle:candles[0]?new Date(candles[0].time).toISOString():null,
      lastCandle:candles.at(-1)?new Date(candles.at(-1).time).toISOString():null},
    execution:{entry:"NEXT_H1_OPEN_AFTER_SIGNAL",spreadUSD:SPREAD_USD,slippagePerSideUSD:SLIPPAGES,
      stop:"max(ATR14 x 1.5, 0.10% of entry)",target:"2R",maxHoldHours:MAX_HOLD_HOURS,
      commission:"NOT_INCLUDED_UNVERIFIED",swap:"NOT_INCLUDED_UNVERIFIED"},
    results:labelledResults,executionStatus:"RESEARCH_ONLY_NOT_TRADE_READY",
    warning:"Historical OHLC simulation only. The five research variants all retain H1 direction, completed-H4 confirmation, next-H1-open entry, a 2R gross target and the same declared spread/slippage assumptions. Commission and swap are not included or verified. Historical win rates are not live win probabilities."
  };
}

module.exports={aggregateD1,d1Direction,findD1Index,candidateSignal,metrics,simulate,runComparison,PERIODS};
