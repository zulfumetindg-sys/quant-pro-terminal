"use strict";

// Audits paired Dukascopy XAUUSD BID/ASK H1 candles.
// OHLC highs/lows are not paired tick-by-tick; only OPEN/CLOSE spreads are measured.
// This is an external-feed cost diagnostic, not XM execution parity.
const fs = require("node:fs");
const path = require("node:path");

function readCsv(file) {
  const lines=fs.readFileSync(file,"utf8").replace(/^\uFEFF/,"").trim().split(/\r?\n/);
  const headers=lines.shift().split(",").map(x=>x.trim().toLowerCase());
  return lines.map(line=>{
    const cells=line.split(","), row={};
    headers.forEach((h,i)=>row[h]=Number(cells[i]));
    return row;
  });
}
function quantile(values,p) {
  if(!values.length)return null;
  const a=[...values].sort((x,y)=>x-y), at=(a.length-1)*p, lo=Math.floor(at), hi=Math.ceil(at);
  return +(a[lo]+(a[hi]-a[lo])*(at-lo)).toFixed(4);
}
function audit(bidFile,askFile,outFile) {
  const bid=readCsv(bidFile), ask=readCsv(askFile);
  const askByTime=new Map(ask.map(r=>[r.timestamp,r]));
  const matched=[], missing=[], invalid=[];
  for(const b of bid) {
    const a=askByTime.get(b.timestamp);
    if(!a){missing.push(b.timestamp);continue;}
    const validBid=["open","high","low","close"].every(k=>Number.isFinite(b[k])&&b[k]>0) &&
      b.high>=Math.max(b.open,b.close,b.low) && b.low<=Math.min(b.open,b.close,b.high);
    const validAsk=["open","high","low","close"].every(k=>Number.isFinite(a[k])&&a[k]>0) &&
      a.high>=Math.max(a.open,a.close,a.low) && a.low<=Math.min(a.open,a.close,a.high);
    const openSpread=a.open-b.open, closeSpread=a.close-b.close;
    if(!validBid||!validAsk||openSpread<0||closeSpread<0) {
      invalid.push({timestamp:b.timestamp,openSpread,closeSpread,validBid,validAsk});
      continue;
    }
    matched.push({timestamp:b.timestamp,openSpread,closeSpread});
  }
  const bidTimes=new Set(bid.map(r=>r.timestamp));
  const askOnly=ask.filter(r=>!bidTimes.has(r.timestamp)).length;
  const opens=matched.map(r=>r.openSpread), closes=matched.map(r=>r.closeSpread);
  const report={
    report:"DUKASCOPY_XAUUSD_PAIRED_BID_ASK_H1_AUDIT",
    source:"Dukascopy public data via dukascopy-node v1.51.1; external feed, not XM",
    timeframe:"H1",period:{from:matched.length?new Date(matched[0].timestamp).toISOString():null,to:matched.length?new Date(matched[matched.length-1].timestamp).toISOString():null},
    counts:{bidRows:bid.length,askRows:ask.length,matchedRows:matched.length,missingAskRows:missing.length,askOnlyRows:askOnly,invalidMatchedRows:invalid.length},
    spreadUsd:{open:{min:quantile(opens,0),p10:quantile(opens,.1),median:quantile(opens,.5),p90:quantile(opens,.9),max:quantile(opens,1)},close:{min:quantile(closes,0),p10:quantile(closes,.1),median:quantile(closes,.5),p90:quantile(closes,.9),max:quantile(closes,1)}},
    limitations:["H1 OHLC bid/ask highs and lows are not tick-synchronous; no intrabar spread path is inferred.","This audit measures open/close quote spread only; it does not reconstruct commissions, swaps, slippage or XM execution.","No win probability or strategy edge is inferred from this data-quality audit."],
    decision:matched.length>=20000&&missing.length===0&&invalid.length===0?"PAIRED_FEED_VALID_FOR_FURTHER_RESEARCH":"FEED_AUDIT_FAILED"
  };
  const json=JSON.stringify(report,null,2)+"\n";
  process.stdout.write(json);
  if(outFile){fs.mkdirSync(path.dirname(path.resolve(outFile)),{recursive:true});fs.writeFileSync(outFile,json);}
  if(report.decision!=="PAIRED_FEED_VALID_FOR_FURTHER_RESEARCH")process.exitCode=1;
  return report;
}
if(require.main===module)audit(process.argv[2],process.argv[3],process.argv[4]);
module.exports={readCsv,quantile,audit};
