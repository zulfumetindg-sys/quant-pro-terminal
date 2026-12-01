"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const engine = require("../scripts/run-dukascopy-xauusd-backtest");

function writeCsv(rows) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"quant-dukascopy-"));
  const file=path.join(dir,"bars.csv");
  fs.writeFileSync(file,"timestamp,open,high,low,close,volume\n"+rows.map(x=>[x.time,x.open,x.high,x.low,x.close,1].join(",")).join("\n")+"\n");
  return {dir,file};
}
function sampleRows(offset=0,count=500) {
  const start=Date.UTC(2025,0,1);
  return Array.from({length:count},(_,i)=>{
    const p=2600+i*0.05+offset;
    return {time:start+i*3600000,open:p,high:p+0.4,low:p-0.3,close:p+0.1};
  });
}

test("Dukascopy CSV parser reads millisecond UTC timestamps and sorts bars",()=>{
  const rows=sampleRows(0,3).reverse(),f=writeCsv(rows);
  try {
    const parsed=engine.parseCsv(f.file);
    assert.equal(parsed.rows.length,3);
    assert.ok(parsed.rows[0].time<parsed.rows[2].time);
    assert.equal(parsed.invalidRows,0);
  } finally { fs.rmSync(f.dir,{recursive:true,force:true}); }
});

test("bid/ask pairing rejects unpaired data and reports observed spread",()=>{
  const bid=sampleRows(0,502);
  const ask=sampleRows(0.25,502);
  const paired=engine.pairBidAsk(bid,ask);
  assert.equal(paired.quality.pairedBars,502);
  assert.equal(paired.quality.spreadUSD.median,0.25);
  assert.equal(paired.quality.missingRatio,0);
  assert.ok(paired.quality.medianBidPriceUSD>1000);
  assert.throws(()=>engine.pairBidAsk(bid,ask.slice(2)),/BID_ASK_TIMESTAMP_MISMATCH/);
  const misScaled=sampleRows(50000,502);
  const misScaledAsk=sampleRows(50000.25,502);
  assert.throws(()=>engine.pairBidAsk(misScaled,misScaledAsk),/XAUUSD_PRICE_SCALE_SUSPECTED/);
});

test("paired execution engine returns an explicit research-only result without inventing a win rate",()=>{
  const bid=sampleRows(0,600);
  const ask=sampleRows(0.3,600);
  const paired=bid.map((b,i)=>({time:b.time,bid:b,ask:ask[i]}));
  const result=engine.executableBacktest(paired,0.1);
  assert.equal(result.strategy,"LIVE_H1_H4_EMA_MACD_CONTROL_EXECUTED_ON_BID_ASK_OHLC");
  assert.equal(result.slippagePerSideUSD,0.1);
  assert.ok(result.metrics.trades>=0);
  assert.equal(result.metrics.sampleStatus,result.metrics.trades>=100?"INITIAL_REVIEW_THRESHOLD_REACHED":"INSUFFICIENT_SAMPLE");
});

test("CLI requires both bid and ask files",()=>{
  assert.throws(()=>engine.parseArgs(["--bid","bid.csv"]),/USAGE:/);
  assert.equal(engine.parseArgs(["--bid","b.csv","--ask","a.csv","--provider","HistData"]).provider,"HistData");
});
