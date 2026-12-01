"use strict";
const fs = require("node:fs");
const path = require("node:path");
const engine = require("../api/backtest").__test;

const PERIODS = [
  {year:"2022",start:"2022-01-01T00:00:00Z",end:"2023-01-01T00:00:00Z",partition:"DEVELOPMENT"},
  {year:"2023",start:"2023-01-01T00:00:00Z",end:"2024-01-01T00:00:00Z",partition:"DEVELOPMENT"},
  {year:"2024",start:"2024-01-01T00:00:00Z",end:"2025-01-01T00:00:00Z",partition:"HOLDOUT"},
  {year:"2025",start:"2025-01-01T00:00:00Z",end:"2026-01-01T00:00:00Z",partition:"HOLDOUT"},
  {year:"2026_YTD",start:"2026-01-01T00:00:00Z",end:"2026-12-01T00:00:00Z",partition:"HOLDOUT"}
];
const VARIANTS = ["BASE_MACD","MACD_RSI_BOUNDED","MACD_RSI_MIDLINE","RSI_NO_MACD"];
function csvRows(file) {
  const lines=fs.readFileSync(file,"utf8").replace(/^\uFEFF/,"").trim().split(/\r?\n/);
  const headers=lines.shift().split(",").map(x=>x.trim().toLowerCase());
  return lines.map(line=>{const cells=line.split(","),row={};headers.forEach((h,i)=>row[h]=(cells[i]||"").trim());return {datetime:row.date||row.datetime||row.time,open:row.open,high:row.high,low:row.low,close:row.close};});
}
function rsiSeries(candles, period=14) {
  const out=Array(candles.length).fill(null);
  if(candles.length<=period)return out;
  let gain=0,loss=0;
  for(let i=1;i<=period;i++){const d=candles[i].close-candles[i-1].close;gain+=Math.max(d,0);loss+=Math.max(-d,0);}
  let avgGain=gain/period,avgLoss=loss/period;
  const value=()=>avgLoss===0?100:100-(100/(1+avgGain/avgLoss));
  out[period]=value();
  for(let i=period+1;i<candles.length;i++){const d=candles[i].close-candles[i-1].close;avgGain=(avgGain*(period-1)+Math.max(d,0))/period;avgLoss=(avgLoss*(period-1)+Math.max(-d,0))/period;out[i]=value();}
  return out;
}
function stats(trades) {
  const wins=trades.filter(t=>t.netR>0),losses=trades.filter(t=>t.netR<0);
  const gw=wins.reduce((s,t)=>s+t.netR,0),gl=Math.abs(losses.reduce((s,t)=>s+t.netR,0));
  let eq=0,peak=0,dd=0,streak=0,maxStreak=0;
  for(const t of trades){eq+=t.netR;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq);streak=t.netR<0?streak+1:0;maxStreak=Math.max(maxStreak,streak);}
  return {trades:trades.length,winRatePercent:trades.length?+(wins.length/trades.length*100).toFixed(2):null,profitFactor:gl?+(gw/gl).toFixed(3):gw?"NO_LOSSES":null,netR:+eq.toFixed(3),expectancyR:trades.length?+(eq/trades.length).toFixed(4):null,maxDrawdownR:+dd.toFixed(3),longestLossStreak:maxStreak,minimumSampleMet:trades.length>=100};
}
function signalFor(variant,candles,h4,ind,i,h4i,rsi) {
  const base=engine.getSignal(candles,h4,ind,i,h4i,{includeDiagnostics:false});
  if(variant==="BASE_MACD")return base;
  const value=rsi[i];
  if(!Number.isFinite(value))return null;
  if(variant==="MACD_RSI_BOUNDED") {
    if(!base)return null;
    return base.side==="BUY"?(value>=50&&value<70?base:null):(value>30&&value<=50?base:null);
  }
  if(variant==="MACD_RSI_MIDLINE") {
    if(!base)return null;
    return base.side==="BUY"?(value>50?base:null):(value<50?base:null);
  }
  if(variant==="RSI_NO_MACD") {
    if(h4i<20||i<50)return null;
    const c=candles[i],side=ind.e20[i]>ind.e50[i]&&c.close>ind.e20[i]&&c.close>ind.e50[i]?"BUY":ind.e20[i]<ind.e50[i]&&c.close<ind.e20[i]&&c.close<ind.e50[i]?"SELL":null;
    const h4Side=engine.trend(h4,h4i,8,20);
    if(!side||side!==h4Side)return null;
    if(side==="BUY"&&value<=50||side==="SELL"&&value>=50)return null;
    const atr=ind.atr[i],next=candles[i+1]?.open;
    if(!Number.isFinite(atr)||atr<=0||!Number.isFinite(next)||next<=0||Math.abs(next-c.close)/c.close*100>0.10)return null;
    return {side,atr};
  }
  return null;
}
function runPeriod(candles,h4,ind,rsi,variant,p) {
  const start=Date.parse(p.start),end=Date.parse(p.end),scored=candles.filter(c=>c.time>=start&&c.time<end);
  if(candles.filter(c=>c.time<start).length<400||h4.filter(c=>c.end<=start).length<100)return {status:"WARMUP_INCOMPLETE",metrics:null};
  if(!scored.length)return {status:"NO_DATA",metrics:null};
  const maxGap=96*3600000;
  if(scored[0].time-start>maxGap||end-(scored.at(-1).time+3600000)>maxGap)return {status:"BOUNDARY_GAP",metrics:null};
  for(let k=1;k<scored.length;k++)if(scored[k].time-scored[k-1].time>maxGap)return {status:"INTERNAL_GAP",metrics:null};
  const first=candles.findIndex(c=>c.time>=start),last=candles.findIndex(c=>c.time>=end),maxIndex=last>=0?last-1:candles.length-1;
  let h4i=-1,i=Math.max(60,first-1);const trades=[];
  while(i<maxIndex){
    const closeTime=candles[i].time+3600000;
    while(h4i+1<h4.length&&h4[h4i+1].end<=closeTime)h4i++;
    if(closeTime<=start||closeTime>=end){i++;continue;}
    const sig=signalFor(variant,candles,h4,ind,i,h4i,rsi);
    if(!sig){i++;continue;}
    const trade=engine.calculateTrade(candles,i,sig,0,maxIndex,true,0);
    if(trade.open){i++;continue;}
    const exit=trade.exitIndex;delete trade.exitIndex;trades.push(trade);i=Math.max(i+1,exit+1);
  }
  return {status:"OK",metrics:stats(trades)};
}
function run(file,out) {
  const rows=csvRows(file),candles=engine.normalizeHistoricalCandles(rows,Date.now());
  if(candles.length<2500)throw new Error("INSUFFICIENT_HISTORY "+candles.length);
  const h4=engine.makeH4(candles),ind=engine.buildIndicators(candles),rsi=rsiSeries(candles);
  const results=[];
  for(const variant of VARIANTS)for(const period of PERIODS)results.push({variant,...period,...runPeriod(candles,h4,ind,rsi,variant,period)});
  const report={report:"NAS100_RSI_MACD_ABLATION_V1",symbol:"USATECHIDXUSD (Dukascopy NAS100 proxy)",data:{h1Candles:candles.length,h4Candles:h4.length,first:new Date(candles[0].time).toISOString(),last:new Date(candles.at(-1).time).toISOString()},rules:{h1:"EMA20/EMA50 and completed H1 close beyond both",h4:"completed H4 EMA8/EMA20 direction",macd:"12/26/9 histogram direction for MACD variants",rsi:"Wilder RSI(14); bounded variant BUY 50-<70 / SELL >30-50; midline variant BUY >50 / SELL <50",stop:"1.5 x ATR14 (minimum 0.1% entry)",target:"2R",entry:"next H1 open",maxHoldHours:72,spreadSlippageCommissionSwap:"ZERO / NOT INCLUDED; gross technical comparison only"},partition:{development:["2022","2023"],holdout:["2024","2025","2026_YTD"],noParameterTuningOnHoldout:true},results,warning:"RSI variants are exploratory. Zero-cost OHLC simulation is not net profitability or live win probability. Keep BASE_MACD as the reference; do not promote RSI unless holdout improvement is consistent and sample size adequate."};
  fs.mkdirSync(path.dirname(path.resolve(out)),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+"\n");process.stdout.write(JSON.stringify(report,null,2)+"\n");
}
if(require.main===module)run(process.argv[2]||"data/NAS100_h1.csv",process.argv[3]||"reports/nas100-rsi-macd-ablation.json");
module.exports={rsiSeries,signalFor,stats,runPeriod,VARIANTS,PERIODS};
