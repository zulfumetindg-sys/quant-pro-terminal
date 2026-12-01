#!/usr/bin/env node
"use strict";

// Research-only supervised ML screen for XAUUSD.
// Logistic regression is trained chronologically on prior candidate trades only.
// It is NOT connected to the live signal engine and cannot place orders.
const fs = require("node:fs");
const path = require("node:path");
const comparison = require("./run-entry-strategy-comparison");
const engine = require("../api/backtest").__test;

const PERIODS = [
  { name: "2022", start: "2022-01-01T00:00:00Z", end: "2023-01-01T00:00:00Z" },
  { name: "2023", start: "2023-01-01T00:00:00Z", end: "2024-01-01T00:00:00Z" },
  { name: "2024", start: "2024-01-01T00:00:00Z", end: "2025-01-01T00:00:00Z" },
  { name: "2025", start: "2025-01-01T00:00:00Z", end: "2026-01-01T00:00:00Z" },
  { name: "2026_YTD", start: "2026-01-01T00:00:00Z", end: "2026-10-01T15:00:00Z" }
];
const FEATURE_NAMES = [
  "emaSeparationAtr", "macdHistogramAtr", "rsi14Centered",
  "atrPercent", "h4EmaSeparationAtr", "return3Atr",
  "return12Atr", "rangeCompression"
];
const SPREAD_USD = 0.50;
const SLIPPAGE_USD = 0.20;
const MIN_TRAIN_TRADES = 120;
const MIN_SELECTED_TRADES = 40;

function mean(a) { return a.length ? a.reduce((s,x)=>s+x,0)/a.length : 0; }
function std(a) {
  if (a.length < 2) return 1;
  const m=mean(a); return Math.sqrt(mean(a.map(x=>(x-m)**2))) || 1;
}
function sigmoid(z) { z=Math.max(-30,Math.min(30,z)); return 1/(1+Math.exp(-z)); }
function dot(a,b) { let s=0; for(let i=0;i<a.length;i++) s+=a[i]*b[i]; return s; }

function rsi(values, period=14) {
  const out=Array(values.length).fill(null);
  let gain=0,loss=0;
  if(values.length<=period) return out;
  for(let i=1;i<=period;i++){const d=values[i]-values[i-1];gain+=Math.max(0,d);loss+=Math.max(0,-d);}
  let ag=gain/period, al=loss/period;
  out[period]=al===0?100:100-100/(1+ag/al);
  for(let i=period+1;i<values.length;i++){
    const d=values[i]-values[i-1];ag=(ag*(period-1)+Math.max(0,d))/period;al=(al*(period-1)+Math.max(0,-d))/period;
    out[i]=al===0?100:100-100/(1+ag/al);
  }
  return out;
}
function buildFeatureRows(candles,h4,indicators) {
  const close=candles.map(c=>c.close), rsi14=rsi(close);
  const h4Close=h4.map(c=>c.close), h4Fast=engine.emaSeries(h4Close,8), h4Slow=engine.emaSeries(h4Close,20);
  const h4ByEnd=new Map(h4.map((c,i)=>[c.time+4*3600000,i]));
  let h4Index=-1;
  const rows=[];
  for(let i=60;i<candles.length-1;i++){
    const c=candles[i], closeTime=c.time+3600000;
    while(h4Index+1<h4.length && h4[h4Index+1].time+4*3600000<=closeTime) h4Index++;
    if(h4Index<20) continue;
    const atr=indicators.atr[i], e20=indicators.e20[i], e50=indicators.e50[i], macd=indicators.histogram[i], r=rsi14[i];
    const h4a=h4Fast[h4Index],h4b=h4Slow[h4Index];
    if(![atr,e20,e50,macd,r,h4a,h4b].every(Number.isFinite)||atr<=0) continue;
    const priorRange=candles.slice(i-20,i).reduce((s,x)=>s+x.high-x.low,0)/20;
    const features=[
      (e20-e50)/atr,
      macd/atr,
      (r-50)/50,
      atr/c.close*100,
      (h4a-h4b)/atr,
      (c.close-candles[i-3].close)/atr,
      (c.close-candles[i-12].close)/atr,
      priorRange>0?(c.high-c.low)/priorRange:1
    ];
    if(features.every(Number.isFinite)) rows.push({index:i,time:c.time,features});
  }
  return rows;
}
function standardizeFit(rows) {
  const means=FEATURE_NAMES.map((_,j)=>mean(rows.map(r=>r.features[j])));
  const scales=FEATURE_NAMES.map((_,j)=>std(rows.map(r=>r.features[j])));
  return {means,scales};
}
function transform(x,norm) { return [1,...x.map((v,j)=>(v-norm.means[j])/norm.scales[j])]; }
function trainLogistic(rows,norm) {
  const weights=Array(FEATURE_NAMES.length+1).fill(0);
  const lr=0.035, lambda=0.02, epochs=1800;
  for(let epoch=0;epoch<epochs;epoch++){
    const grad=Array(weights.length).fill(0);
    for(const row of rows){
      const x=transform(row.features,norm), error=sigmoid(dot(weights,x))-row.label;
      for(let j=0;j<weights.length;j++) grad[j]+=error*x[j];
    }
    for(let j=0;j<weights.length;j++){
      const g=grad[j]/rows.length+(j===0?0:lambda*weights[j]);
      weights[j]-=lr*g;
    }
  }
  return weights;
}
function quantile(values, q) { const a=[...values].sort((x,y)=>x-y); if(!a.length)return null; const p=(a.length-1)*q,lo=Math.floor(p),hi=Math.ceil(p); return +(a[lo]+(a[hi]-a[lo])*(p-lo)).toFixed(4); }
function metrics(rows) {
  const wins=rows.filter(r=>r.netR>0), losses=rows.filter(r=>r.netR<=0);
  const gp=wins.reduce((s,r)=>s+r.netR,0), gl=-losses.reduce((s,r)=>s+r.netR,0);
  const net=gp-gl;
  return {trades:rows.length,winRate:rows.length?+(wins.length/rows.length*100).toFixed(2):null,
    profitFactor:gl?+(gp/gl).toFixed(3):null,netR:+net.toFixed(3),
    expectancyR:rows.length?+(net/rows.length).toFixed(4):null};
}
function run(file,outputFile) {
  const candles=comparison.loadCandles(file);
  
  const h4=engine.makeH4(candles), indicators=engine.buildIndicators(candles);
  const rows=buildFeatureRows(candles,h4,indicators);
  const labels=[];
  // Label only the fixed, predeclared baseline EMA/MACD candidates.
  for(const period of PERIODS){
    const start=Date.parse(period.start),end=Date.parse(period.end);
    const warm=candles.filter(c=>c.time+3600000<=start);
    if(warm.length<400||engine.makeH4(warm).length<100) continue;
    const scored=candles.filter(c=>c.time>=start&&c.time<end);
    if(!scored.length) continue;
    const first=candles.findIndex(c=>c.time>=start), last=candles.findIndex(c=>c.time>=end);
    const lastIndex=last>=0?last-1:candles.length-1;
    let hi=-1,i=Math.max(60,first-1);
    while(i<lastIndex){
      const closeTime=candles[i].time+3600000;
      while(hi+1<h4.length&&h4[hi+1].time+4*3600000<=closeTime)hi++;
      const sig=comparison.strategySignal(candles,h4,indicators,i,hi,"BASELINE_EMA_MACD");
      if(!sig){i++;continue;}
      const t=comparison.calculateTradeBid(candles,i,sig,SLIPPAGE_USD,lastIndex,true,SPREAD_USD);
      if(t.open){i++;continue;}
      labels.push({index:i,time:candles[i].time,netR:t.netR,label:t.netR>0?1:0,period:period.name});
      i=Math.max(i+1,t.exitIndex+1);
    }
  }
  const featureByIndex=new Map(rows.map(r=>[r.index,r]));
  const samples=labels.map(l=>({...featureByIndex.get(l.index),...l})).filter(r=>r.features);
  const output=[];
  for(let p=2;p<PERIODS.length;p++){
    const testPeriod=PERIODS[p].name;
    const train=samples.filter(s=>s.time<Date.parse(PERIODS[p].start));
    const test=samples.filter(s=>s.period===testPeriod);
    if(train.length<MIN_TRAIN_TRADES||!test.length){
      output.push({period:testPeriod,status:"INSUFFICIENT_TRAIN_OR_TEST",trainingTrades:train.length,testTrades:test.length});
      continue;
    }
    const norm=standardizeFit(train), weights=trainLogistic(train,norm);
    const scored=test.map(r=>({...r,probability:sigmoid(dot(weights,transform(r.features,norm)))}));
    const threshold=0.60;
    const selected=scored.filter(r=>r.probability>=threshold);
    const scoreValues=scored.map(r=>r.probability);
    const trainPositiveRate=+(train.filter(r=>r.label===1).length/train.length*100).toFixed(2);
    output.push({period:testPeriod,status:"OUT_OF_TIME_EVALUATION",trainingTrades:train.length,
      trainingPositiveLabelRatePercent:trainPositiveRate,
      scoreDistribution:{min:quantile(scoreValues,0),p25:quantile(scoreValues,0.25),median:quantile(scoreValues,0.5),p75:quantile(scoreValues,0.75),p90:quantile(scoreValues,0.9),max:quantile(scoreValues,1),countAtOrAboveThreshold:selected.length},
      testBaseline:metrics(test),threshold,selected:metrics(selected),
      selectedSampleMet:selected.length>=MIN_SELECTED_TRADES,
      model:"L2_REGULARIZED_LOGISTIC_REGRESSION",features:FEATURE_NAMES,
      weights:weights.map(x=>+x.toFixed(6)),
      calibration:"UNVERIFIED; probabilities are model scores, not proven win probabilities",
      decision:selected.length>=MIN_SELECTED_TRADES&&
        comparison.blockBootstrapExpectancyCI(selected,2000,10,20261201).lower95>0
        ?"CANDIDATE_FOR_FURTHER_INDEPENDENT_VALIDATION":"NO_AI_EDGE_EVIDENCE"});
  }
  const report={report:"XAUUSD_SUPERVISED_AI_WALK_FORWARD_SCREEN",dataSource:"Sepaul Research H1 BID OHLC; not XM execution prices",
    protocol:{candidate:"fixed baseline EMA/MACD events only",label:"netR>0 after modeled $0.50 spread and $0.20 per-side slippage",
      training:"expanding chronological window; only observations strictly before each test year",
      testYears:["2024","2025","2026_YTD"],threshold:0.60,commissionIncluded:false,swapIncluded:false,
      noHyperparameterSearch:true,minimumTrainingTrades:MIN_TRAIN_TRADES,minimumSelectedTrades:MIN_SELECTED_TRADES},
    results:output,liveIntegration:false,tradeReadiness:"RESEARCH_ONLY_NOT_TRADE_READY",
    warning:"A probability score is not a calibrated win probability. No model is deployed to live signals by this script.",
    generatedAt:new Date().toISOString()};
  const json=JSON.stringify(report,null,2)+"\n";
  process.stdout.write(json);
  if(outputFile){fs.mkdirSync(path.dirname(path.resolve(outputFile)),{recursive:true});fs.writeFileSync(outputFile,json);}
  return report;
}
if(require.main===module)run(process.argv[2]||"/tmp/XAUUSD_secondary_h1.csv",process.argv[3]||"reports/xauusd-supervised-ai-walkforward.json");
module.exports={FEATURE_NAMES,buildFeatureRows,standardizeFit,trainLogistic,metrics,run};
