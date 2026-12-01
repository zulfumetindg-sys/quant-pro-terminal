"use strict";

// Completed-D1 confirmation screen; development data only, no holdout access.
const fs = require("node:fs");
const {
  PERIODS, loadCandles, runOne, metrics
} = require("./run-entry-strategy-comparison");
const engine = require("../api/backtest").__test;

const DEVELOPMENT = PERIODS.filter(p => p.partition === "DEVELOPMENT");
const CANDIDATES = ["D1_ALIGNMENT", "D1_EMA_ORDER"];
const SPREAD_USD = 0.50;
const SLIPPAGE_USD = 0.20;
const BLOCK_LENGTH = 10;
const REPLICATES = 10000;
const FAMILY_ALPHA = 0.05;

function buildD1Diagnostics(candles) {
  const groups = new Map();
  for (const c of candles) {
    const day = Math.floor(c.time / 86400000) * 86400000;
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(c);
  }
  const daily = [];
  for (const [day, group] of [...groups.entries()].sort((a,b)=>a[0]-b[0])) {
    group.sort((a,b)=>a.time-b.time);
    if (group.length < 20 || group[group.length-1].time + 3600000 < day + 86400000) continue;
    let continuous = true;
    for (let i=1;i<group.length;i++) {
      if (group[i].time - group[i-1].time > 2*3600000) { continuous=false; break; }
    }
    if (!continuous) continue;
    daily.push({
      time: day, end: day + 86400000,
      open: group[0].open,
      high: Math.max(...group.map(c=>c.high)),
      low: Math.min(...group.map(c=>c.low)),
      close: group[group.length-1].close
    });
  }
  const closes = daily.map(c=>c.close);
  const fast = engine.emaSeries(closes,20);
  const slow = engine.emaSeries(closes,50);
  const byH1 = Array(candles.length).fill(null);
  let d = -1;
  for (let i=0;i<candles.length;i++) {
    const closeTime = candles[i].time + 3600000;
    while (d+1<daily.length && daily[d+1].end<=closeTime) d++;
    if (d<0 || !Number.isFinite(fast[d]) || !Number.isFinite(slow[d])) continue;
    const c = daily[d].close;
    const emaTrend = fast[d]>slow[d] ? "BUY" : fast[d]<slow[d] ? "SELL" : "WAIT";
    const confirmation = emaTrend==="BUY" && c>fast[d] && c>slow[d] ? "BUY"
      : emaTrend==="SELL" && c<fast[d] && c<slow[d] ? "SELL" : "WAIT";
    byH1[i] = { emaTrend, confirmation, dailyClose:c, dailyEnd:daily[d].end };
  }
  return { daily, byH1 };
}

function familywiseLowerBound(trades, candidateIndex) {
  const values=trades.map(t=>t.netR).filter(Number.isFinite);
  if(!values.length) return null;
  let state=(20261201+candidateIndex*104729)>>>0;
  const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296;};
  const means=[];
  for(let b=0;b<REPLICATES;b++){
    let total=0,count=0;
    while(count<values.length){
      const start=Math.floor(random()*values.length);
      for(let k=0;k<BLOCK_LENGTH&&count<values.length;k++){total+=values[(start+k)%values.length];count++;}
    }
    means.push(total/values.length);
  }
  means.sort((a,b)=>a-b);
  const alpha=FAMILY_ALPHA/CANDIDATES.length;
  const ix=Math.max(0,Math.min(means.length-1,Math.floor(alpha*(means.length-1))));
  return {lowerFamilywise95:+means[ix].toFixed(4),adjustedAlpha:+alpha.toFixed(5),
    familyTests:CANDIDATES.length,replicates:REPLICATES,blockLength:BLOCK_LENGTH,
    method:"CIRCULAR_MOVING_BLOCK_BOOTSTRAP_BONFERRONI"};
}

function run(file, outputFile) {
  const candles=loadCandles(file);
  const h4=engine.makeH4(candles);
  const indicators=engine.buildIndicators(candles);
  const daily=buildD1Diagnostics(candles);
  indicators.d1Diagnostics=daily.byH1;
  const results=CANDIDATES.map((candidate,index)=>{
    const yearly=DEVELOPMENT.map(period=>{
      const r=runOne(candles,h4,indicators,candidate,period,SPREAD_USD,SLIPPAGE_USD);
      return {year:period.name,status:r.status,metrics:r.metrics,trades:r.trades||[]};
    });
    const trades=yearly.flatMap(y=>y.trades);
    const aggregate=metrics(trades);
    const familywiseConfidence=familywiseLowerBound(trades,index);
    const yearlyConsistency=yearly.every(y=>y.status==="COMPLETE"&&y.metrics&&y.metrics.profitFactor>0.90);
    const passes=trades.length>=100&&typeof aggregate.profitFactor==="number"&&aggregate.profitFactor>1&&
      familywiseConfidence&&familywiseConfidence.lowerFamilywise95>0&&yearlyConsistency;
    return {candidate,yearly:yearly.map(({trades:_trades,...row})=>row),aggregate,
      familywiseConfidence,yearlyConsistency,passesPredeclaredGate:Boolean(passes)};
  });
  const report={
    report:"XAUUSD_COMPLETED_D1_CONFIRMATION_DEVELOPMENT_SCREEN",
    dataSource:"Sepaul Research public XAUUSD H1 BID OHLC; not XM execution data",
    dailyCandles:daily.daily.length,developmentYears:DEVELOPMENT.map(p=>p.name),
    holdoutAccessed:false,
    dailyConstruction:"UTC 24h bars; at least 20 H1 candles; last H1 candle must complete the UTC day; no internal H1 gap >2h",
    candidates:CANDIDATES,
    fixedRules:{baseSignal:"H1 EMA20/50 + MACD; completed H4 EMA8/20",d1:"completed D1 EMA20/50",spreadUSD:SPREAD_USD,
      slippagePerSideUSD:SLIPPAGE_USD,stop:"ATR14 x 1.5",target:"2R",maxHoldingHours:72},
    selectionGate:">=100 trades; PF>1; Bonferroni-adjusted one-sided 95% block-bootstrap lower expectancy bound >0; PF>0.90 in each development year",
    results,
    decision:results.some(r=>r.passesPredeclaredGate)?"DEVELOPMENT_CANDIDATE_REQUIRES_FROZEN_HOLDOUT":"NO_D1_CONFIRMATION_PASSES_DEVELOPMENT_GATE",
    generatedAt:new Date().toISOString()
  };
  const json=JSON.stringify(report,null,2)+"\n";
  process.stdout.write(json);
  if(outputFile){fs.mkdirSync(require("node:path").dirname(require("node:path").resolve(outputFile)),{recursive:true});fs.writeFileSync(outputFile,json);}
  return report;
}
if(require.main===module)run(process.argv[2]||"/tmp/XAUUSD_secondary_h1.csv",process.argv[3]||"reports/xauusd-d1-confirmation-screen.json");
module.exports={DEVELOPMENT,CANDIDATES,buildD1Diagnostics,familywiseLowerBound,run};
