"use strict";
const fs = require("node:fs");
const path = require("node:path");
const engine = require("../api/backtest").__test;

const SYMBOLS = ["EURUSD", "USDJPY", "NAS100", "GER40", "XAGUSD", "WTI"];
const STRATEGIES = ["BASELINE_EMA_MACD", "PULLBACK_RECLAIM_EMA20", "BREAKOUT_20_H1"];
const PERIODS = [
  {name:"2022",start:"2022-01-01T00:00:00Z",end:"2023-01-01T00:00:00Z",partition:"DEVELOPMENT"},
  {name:"2023",start:"2023-01-01T00:00:00Z",end:"2024-01-01T00:00:00Z",partition:"DEVELOPMENT"},
  {name:"2024",start:"2024-01-01T00:00:00Z",end:"2025-01-01T00:00:00Z",partition:"HOLDOUT"},
  {name:"2025",start:"2025-01-01T00:00:00Z",end:"2026-01-01T00:00:00Z",partition:"HOLDOUT"}
];
const STOP_ATR = 1.5, TARGET_R = 2, MAX_HOLD_HOURS = 72;

function csvRows(file) {
  const lines=fs.readFileSync(file,"utf8").replace(/^\uFEFF/,"").trim().split(/\r?\n/);
  const headers=lines.shift().split(",").map(x=>x.trim().toLowerCase());
  return lines.map(line=>{
    const cells=line.split(","), row={};
    headers.forEach((h,i)=>row[h]=(cells[i]||"").trim());
    return {datetime:row.date||row.datetime||row.time,open:row.open,high:row.high,low:row.low,close:row.close};
  });
}
function load(file) {
  const candles=engine.normalizeHistoricalCandles(csvRows(file),Date.now());
  if(candles.length<2500) throw new Error("INSUFFICIENT_HISTORY "+file+" "+candles.length);
  return candles;
}
function signalFor(strategy,candles,h4,ind,i,h4i) {
  if(strategy==="BASELINE_EMA_MACD") return engine.getSignal(candles,h4,ind,i,h4i,{includeDiagnostics:false});
  if(h4i<20||i<21) return null;
  const h4Side=engine.trend(h4,h4i,8,20);
  if(h4Side!=="BUY"&&h4Side!=="SELL") return null;
  const c=candles[i], prev=candles[i-1], fast=ind.e20[i], slow=ind.e50[i], hist=ind.histogram[i], atr=ind.atr[i];
  if(![c.close,prev.close,fast,slow,hist,atr].every(Number.isFinite)||atr<=0) return null;
  let side=null;
  if(strategy==="PULLBACK_RECLAIM_EMA20") {
    if(h4Side==="BUY"&&fast>slow&&prev.close<=ind.e20[i-1]&&c.close>fast&&hist>0) side="BUY";
    if(h4Side==="SELL"&&fast<slow&&prev.close>=ind.e20[i-1]&&c.close<fast&&hist<0) side="SELL";
  } else {
    const prior=candles.slice(i-20,i);
    if(prior.length!==20) return null;
    const hi=Math.max(...prior.map(x=>x.high)), lo=Math.min(...prior.map(x=>x.low));
    if(h4Side==="BUY"&&fast>slow&&c.close>hi&&hist>0) side="BUY";
    if(h4Side==="SELL"&&fast<slow&&c.close<lo&&hist<0) side="SELL";
  }
  if(!side) return null;
  const next=candles[i+1]?.open;
  if(!Number.isFinite(next)||next<=0||Math.abs(next-c.close)/c.close*100>0.10) return null;
  return {side,atr};
}
function stats(trades) {
  const wins=trades.filter(x=>x.netR>0), losses=trades.filter(x=>x.netR<0);
  const gw=wins.reduce((s,x)=>s+x.netR,0), gl=Math.abs(losses.reduce((s,x)=>s+x.netR,0));
  let eq=0,peak=0,dd=0,streak=0,maxStreak=0;
  for(const t of trades){eq+=t.netR;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq);streak=t.netR<0?streak+1:0;maxStreak=Math.max(maxStreak,streak);}
  return {trades:trades.length,wins:wins.length,losses:losses.length,winRatePercent:trades.length?+(wins.length/trades.length*100).toFixed(2):null,profitFactor:gl?+(gw/gl).toFixed(3):gw?"NO_LOSSES":null,grossWinR:+gw.toFixed(3),grossLossR:+gl.toFixed(3),netR:+eq.toFixed(3),expectancyR:trades.length?+(eq/trades.length).toFixed(4):null,maxDrawdownR:+dd.toFixed(3),longestLossStreak:maxStreak,minimumSampleMet:trades.length>=100};
}
function runPeriod(candles,h4,ind,strategy,p) {
  const start=Date.parse(p.start),end=Date.parse(p.end), scored=candles.filter(c=>c.time>=start&&c.time<end);
  if(candles.filter(c=>c.time<start).length<400||h4.filter(c=>c.end<=start).length<100) return {status:"WARMUP_INCOMPLETE",metrics:null};
  if(!scored.length) return {status:"NO_DATA",metrics:null};
  const maxGap=96*3600000;
  if(scored[0].time-start>maxGap||end-(scored.at(-1).time+3600000)>maxGap) return {status:"BOUNDARY_GAP",metrics:null};
  for(let k=1;k<scored.length;k++) if(scored[k].time-scored[k-1].time>maxGap) return {status:"INTERNAL_GAP",metrics:null};
  const lastAtEnd=candles.findIndex(c=>c.time>=end), maxIndex=lastAtEnd>=0?lastAtEnd-1:candles.length-1;
  let h4i=-1,i=Math.max(60,candles.findIndex(c=>c.time>=start)-1);
  const trades=[];
  while(i<maxIndex) {
    const closeTime=candles[i].time+3600000;
    while(h4i+1<h4.length&&h4[h4i+1].end<=closeTime)h4i++;
    if(closeTime<=start||closeTime>=end){i++;continue;}
    const sig=signalFor(strategy,candles,h4,ind,i,h4i);
    if(!sig){i++;continue;}
    const trade=engine.calculateTrade(candles,i,sig,0,maxIndex,true,0);
    if(trade.open){i++;continue;}
    const exitIndex=trade.exitIndex;delete trade.exitIndex;trades.push(trade);i=Math.max(i+1,exitIndex+1);
  }
  return {status:"OK",metrics:stats(trades),trades};
}
function run(inputDir,outputFile) {
  const reports=[];
  for(const symbol of SYMBOLS) {
    const file=path.join(inputDir,symbol+"_h1.csv");
    const candles=load(file),h4=engine.makeH4(candles),ind=engine.buildIndicators(candles);
    const yearly=[];
    for(const strategy of STRATEGIES) for(const period of PERIODS) {
      yearly.push({strategy,year:period.name,partition:period.partition,...runPeriod(candles,h4,ind,strategy,period)});
    }
    for(const strategy of STRATEGIES) for(const partition of ["DEVELOPMENT","HOLDOUT"]) {
      const years=yearly.filter(x=>x.strategy===strategy&&x.partition===partition);
      const aggregate=stats(years.filter(x=>x.status==="OK").flatMap(()=>[]));
      // Aggregate yearly R metrics by summing closed-year results; sample totals are exact.
      const valid=years.filter(x=>x.status==="OK"&&x.metrics);
      const totalTrades=valid.reduce((s,x)=>s+x.metrics.trades,0);
      const totalWins=valid.reduce((s,x)=>s+x.metrics.wins,0);
      const netR=valid.reduce((s,x)=>s+x.metrics.netR,0);
      const grossWin=valid.reduce((s,x)=>s+x.metrics.profitFactor==="NO_LOSSES"?x.metrics.netR:x.metrics.profitFactor===null?0:0,0);
      reports.push({symbol,strategy,partition,years:valid,aggregate:{trades:totalTrades,wins:totalWins,winRatePercent:totalTrades?+(totalWins/totalTrades*100).toFixed(2):null,netR:+netR.toFixed(3),expectancyR:totalTrades?+(netR/totalTrades).toFixed(4):null,minimumSampleMet:totalTrades>=100},statuses:years.map(x=>({year:x.year,status:x.status}))});
    }
    reports.push({symbol,data:{candles:candles.length,first:new Date(candles[0].time).toISOString(),last:new Date(candles.at(-1).time).toISOString(),h4Candles:h4.length,gapsOver96Hours:gaps.length,largestGaps:gaps.sort((a,b)=>b.gapHours-a.gapHours).slice(0,8)}});
  }
  const output={report:"MULTI_ASSET_H1_H4_COMPARISON",symbols:SYMBOLS,strategies:STRATEGIES,protocol:{signal:"completed H1 close + completed H4 EMA8/20 trend",entry:"next H1 open",stop:"1.5 x ATR14 (minimum 0.1% entry)",target:"2R",maxHoldHours:MAX_HOLD_HOURS,spreadAndSlippage:"ZERO; gross technical comparison only, not net profitability",development:["2022","2023"],holdout:["2024","2025"],noParameterTuningOnHoldout:true},results:reports,warning:"Gross historical simulation, no spread/commission/swap/slippage. Development years with insufficient warmup or unexplained data gaps are excluded; inspect data gap diagnostics before selection. Cross-asset R comparison is a strategy screen, not proof of live profitability."};
  const json=JSON.stringify(output,null,2)+"\n";
  fs.mkdirSync(path.dirname(path.resolve(outputFile)),{recursive:true});fs.writeFileSync(outputFile,json);process.stdout.write(json);
}
if(require.main===module)run(process.argv[2]||"data",process.argv[3]||"reports/multi-asset-comparison.json");
