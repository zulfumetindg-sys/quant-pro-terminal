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


function rollingAtr(candles, period) {
  const tr = candles.map((c, i) => i === 0 ? null : Math.max(
    c.high - c.low,
    Math.abs(c.high - candles[i - 1].close),
    Math.abs(c.low - candles[i - 1].close)
  ));
  return candles.map((_, i) => {
    if (i < period) return null;
    const values = tr.slice(i - period + 1, i + 1);
    if (values.length !== period || values.some(x => !Number.isFinite(x))) return null;
    return values.reduce((a, b) => a + b, 0) / period;
  });
}

function bollingerAt(candles, index, period=20, deviations=2) {
  if (index < period - 1) return null;
  const values = candles.slice(index - period + 1, index + 1).map(x => x.close);
  const mean = values.reduce((a,b)=>a+b,0)/period;
  const variance = values.reduce((sum,x)=>sum+(x-mean)**2,0)/period;
  const sd = Math.sqrt(variance);
  return { middle:mean, upper:mean+deviations*sd, lower:mean-deviations*sd };
}

function dailyAtrFilter(d1, index) {
  if (index < 100) return {pass:false, reason:"D1_ATR100_WARMUP"};
  const atr14=rollingAtr(d1,14)[index], atr100=rollingAtr(d1,100)[index];
  if (!Number.isFinite(atr14)||!Number.isFinite(atr100)) return {pass:false,reason:"D1_ATR_UNAVAILABLE"};
  return {pass:atr14>atr100, atr14, atr100, reason:atr14>atr100?null:"D1_VOLATILITY_NOT_EXPANDED"};
}

function h4BollingerSignal(h4,d1,index,d1Index,precomputed={},filterMode="D1_ATR14_GT_ATR100") {
  if(index<19) return {signal:null,gate:"H4_BB_WARMUP"};
  const bar=h4[index], bands=bollingerAt(h4,index,20,2);
  if(!bands) return {signal:null,gate:"H4_BB_UNAVAILABLE"};
  let volatility;
  if(filterMode==="H4_ATR14_GT_MEDIAN50") {
    const atrSeries=precomputed.h4Atr14||rollingAtr(h4,14);
    if(index<64) return {signal:null,gate:"H4_ATR50_WARMUP"};
    const previous=atrSeries.slice(index-50,index).filter(Number.isFinite).sort((a,b)=>a-b);
    if(previous.length!==50||!Number.isFinite(atrSeries[index])) return {signal:null,gate:"H4_ATR_UNAVAILABLE"};
    const median=(previous[24]+previous[25])/2;
    volatility={pass:atrSeries[index]>median,atr14:atrSeries[index],medianAtr50:median,
      reason:atrSeries[index]>median?null:"H4_VOLATILITY_NOT_EXPANDED"};
  } else {
    volatility=precomputed.d1Atr14&&precomputed.d1Atr100
      ? (Number.isFinite(precomputed.d1Atr14[d1Index])&&Number.isFinite(precomputed.d1Atr100[d1Index])
        ? {pass:precomputed.d1Atr14[d1Index]>precomputed.d1Atr100[d1Index],atr14:precomputed.d1Atr14[d1Index],atr100:precomputed.d1Atr100[d1Index],reason:precomputed.d1Atr14[d1Index]>precomputed.d1Atr100[d1Index]?null:"D1_VOLATILITY_NOT_EXPANDED"}
        : {pass:false,reason:"D1_ATR_UNAVAILABLE"})
      : dailyAtrFilter(d1,d1Index);
  }
  if(!volatility.pass) return {signal:null,gate:volatility.reason};
  if(!(bar.close>bands.upper)) return {signal:null,gate:"NO_UPPER_BAND_CLOSE"};
  const atr=(precomputed.h4Atr14||rollingAtr(h4,14))[index];
  if(!Number.isFinite(atr)||atr<=0) return {signal:null,gate:"H4_ATR_UNAVAILABLE"};
  const stop=bar.low-0.25*atr;
  return {signal:{side:"BUY",atr,stop,volatility},gate:null};
}

function simulateH4Bollinger(h4,d1,period,slippage,filterMode="D1_ATR14_GT_ATR100") {
  const start=Date.parse(period.start),end=Date.parse(period.end);
  const warm=h4.filter(x=>x.end<=start), dailyWarm=d1.filter(x=>x.end<=start);
  const warmup={h4Bars:warm.length,d1Bars:dailyWarm.length,
    h4Complete:warm.length>=100,d1Atr100Complete:filterMode!=="D1_ATR14_GT_ATR100"||dailyWarm.length>=101,
    h4Atr50Complete:warm.length>=64};
  const model=filterMode==="H4_ATR14_GT_MEDIAN50"?"D_H4_BOLLINGER_H4_VOLATILITY":"C_H4_BOLLINGER_D1_VOLATILITY";
  const baseResult={model,d1Filter:filterMode,entryModel:"NEXT_H4_OPEN",
    slippagePerSideUSD:slippage,period:period.name};
  if(!warmup.h4Complete||!warmup.d1Atr100Complete||!warmup.h4Atr50Complete)
    return {...baseResult,status:"WARMUP_INCOMPLETE",warmup,metrics:null,gateCounts:{}};
  const inPeriod=h4.filter(x=>x.time>=start&&x.time<end);
  if(!inPeriod.length) return {...baseResult,status:"NO_PERIOD_DATA",warmup,metrics:null,gateCounts:{}};
  let continuity=inPeriod[0].time-start<=72*3600000;
  for(let k=1;k<inPeriod.length;k++) if(inPeriod[k].time-inPeriod[k-1].time>72*3600000) continuity=false;
  if(!continuity) return {...baseResult,status:"DATA_GAP",warmup,metrics:null,gateCounts:{}};
  const atr14=rollingAtr(h4,14), d1Atr14=rollingAtr(d1,14), d1Atr100=rollingAtr(d1,100), precomputed={h4Atr14:atr14,d1Atr14,d1Atr100}, gates={}, trades=[];
  const halfSpread=SPREAD_USD/2, maxHold=72*3600000;
  let i=Math.max(20,h4.findIndex(x=>x.time>=start)), openTrade=null;
  const endIndex=h4.findIndex(x=>x.time>=end);
  const maxIndex=endIndex>=0?endIndex-1:h4.length-1;
  while(i<maxIndex) {
    const bar=h4[i], closeTime=bar.end;
    if(closeTime<=start||closeTime>=end){i++;continue;}
    const d1Index=findD1Index(d1,closeTime);
    const sig=h4BollingerSignal(h4,d1,i,d1Index,precomputed,filterMode);
    if(!sig.signal){gates[sig.gate]=(gates[sig.gate]||0)+1;i++;continue;}
    const next=h4[i+1];
    if(!next||!Number.isFinite(next.open)){gates.NO_NEXT_H4_OPEN=(gates.NO_NEXT_H4_OPEN||0)+1;i++;continue;}
    const entry=next.open+halfSpread+slippage;
    const stop=sig.signal.stop;
    const risk=entry-stop;
    if(!(risk>0)){gates.INVALID_STOP=(gates.INVALID_STOP||0)+1;i++;continue;}
    const target=entry+risk*1.5;
    let closed=null;
    const maxExitTime=closeTime+maxHold;
    for(let j=i+1;j<=maxIndex;j++){
      const c=h4[j], hitSL=c.low-halfSpread<=stop, hitTP=c.high-halfSpread>=target;
      if(hitSL||hitTP){
        const openQuote=c.open-halfSpread;
        const gap=openQuote<=stop;
        const exit=hitSL?(gap?openQuote-slippage:stop-slippage):target-slippage;
        closed={side:"BUY",signalTime:new Date(closeTime).toISOString(),
          entryReference:next.open,entry,stopLoss:stop,takeProfit:target,exit,
          exitTime:new Date(c.end).toISOString(),exitReason:hitSL?"STOP_LOSS":"TAKE_PROFIT",
          netR:+((exit-entry)/risk).toFixed(3),exitIndex:j};
        break;
      }
      if(c.end>=maxExitTime||j===maxIndex){
        const exit=c.close-halfSpread-slippage;
        closed={side:"BUY",signalTime:new Date(closeTime).toISOString(),
          entryReference:next.open,entry,stopLoss:stop,takeProfit:target,exit,
          exitTime:new Date(c.end).toISOString(),exitReason:"TIME_EXIT",
          netR:+((exit-entry)/risk).toFixed(3),exitIndex:j};
        break;
      }
    }
    if(!closed){openTrade={status:"OPEN_NOT_COUNTED",side:"BUY",signalTime:new Date(closeTime).toISOString()};break;}
    trades.push(closed);gates.ACCEPTED=(gates.ACCEPTED||0)+1;i=Math.max(i+1,closed.exitIndex+1);
  }
  if(inPeriod.at(-1).end<end-72*3600000)
    return {...baseResult,status:"PERIOD_END_GAP",warmup,metrics:null,gateCounts:gates};
  const cleaned=trades.map(t=>({...t,signalTime:t.signalTime,exitTime:t.exitTime}));
  return {...baseResult,status:"OK",warmup,periodStart:new Date(start).toISOString(),
    periodEnd:new Date(end).toISOString(),tradeCount:cleaned.length,gateCounts:gates,
    metrics:metrics(cleaned),openTrade,
    closedTrades:cleaned.slice(-10),
    costModel:{assumedSpreadUSD:SPREAD_USD,slippagePerSideUSD:slippage,
      commission:"NOT_INCLUDED_UNVERIFIED",swap:"NOT_INCLUDED_UNVERIFIED"},
    entryModel:"NEXT_COMPLETED_H4_OPEN_PROXY; SIGNAL_CLOSE_FILL_NOT_ASSUMED"};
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
  for(const period of PERIODS) for(const slippage of SLIPPAGES) {
    results.push(simulateH4Bollinger(h4,d1,period,slippage,"D1_ATR14_GT_ATR100"));
    results.push(simulateH4Bollinger(h4,d1,period,slippage,"H4_ATR14_GT_MEDIAN50"));
  }
  const labelledResults=results.map(result=>({...result, sampleRole:result.period==="EYLUL_KASIM"?"PREVIOUSLY_VIEWED_EXPLORATORY":"DEVELOPMENT_SEGMENT"}));
  return {
    engine:"QUANT_PRO_STRATEGY_COMPARISON_V1",
    mode:"RESEARCH_ONLY",
    symbol:SYMBOL,
    timeframe:"H1 + COMPLETED H4; optional COMPLETED UTC D1 filter",
    strategySet:[...models.map(([model,d1Filter])=>({model,d1Filter})),{model:"C_H4_BOLLINGER_D1_VOLATILITY",d1Filter:"D1_ATR14_GT_ATR100",side:"LONG_ONLY"},{model:"D_H4_BOLLINGER_H4_VOLATILITY",d1Filter:"H4_ATR14_GT_MEDIAN50",side:"LONG_ONLY"}],
    data:{provider:"Twelve Data",h1Count:candles.length,h4Count:h4.length,d1Count:d1.length,
      firstCandle:candles[0]?new Date(candles[0].time).toISOString():null,
      lastCandle:candles.at(-1)?new Date(candles.at(-1).time).toISOString():null},
    execution:{entry:"Existing models: NEXT_H1_OPEN; H4 Bollinger: NEXT_H4_OPEN",spreadUSD:SPREAD_USD,slippagePerSideUSD:SLIPPAGES,
      stop:"Existing models: max(ATR14 x 1.5, 0.10% of entry); H4 BB: signal H4 low - 0.25 x H4 ATR14",target:"Existing models: 2R; H4 BB: 1.5R",maxHoldHours:MAX_HOLD_HOURS,
      commission:"NOT_INCLUDED_UNVERIFIED",swap:"NOT_INCLUDED_UNVERIFIED"},
    results:labelledResults,executionStatus:"RESEARCH_ONLY_NOT_TRADE_READY",
    candidateRules:{C_H4_BOLLINGER_BREAKOUT:"Long only; completed H4 close above Bollinger(20,2) upper band; completed D1 ATR14 > ATR100; H4 candle open 08:00-16:59 UTC; stop signal-H4 low minus 0.25 x H4 ATR14; target 1.5R; conservative next H4 open entry proxy; max hold 72h."},
    warning:"Historical OHLC simulation only. Commission/swap and XM bid/ask execution are unverified. H4 candidates use SMA true-range ATR approximation; volatility filters are explicit proxies because vendor exact filter is undisclosed; vendor original entry-at-close is replaced by next-H4-open proxy. Historical results are not live win probability."
  };
}

module.exports={aggregateD1,d1Direction,findD1Index,candidateSignal,metrics,simulate,rollingAtr,bollingerAt,dailyAtrFilter,h4BollingerSignal,simulateH4Bollinger,runComparison,PERIODS};
