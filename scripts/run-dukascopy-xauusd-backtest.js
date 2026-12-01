"use strict";

// Research-only Dukascopy XAUUSD H1 bid/ask backtest.
// Signals are calculated from bid candles; execution uses ask for BUY entry / SELL exit
// and bid for SELL entry / BUY exit. This is not XM data and excludes commission/swap.

const fs = require("node:fs");
const path = require("node:path");
const base = require("../api/backtest").__test;

function parseCsv(file) {
  const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").trim();
  if (!raw) throw new Error("EMPTY_CSV:" + file);
  const lines = raw.split(/\r?\n/);
  const headers = lines.shift().split(",").map(x => x.trim().toLowerCase());
  const required = ["timestamp", "open", "high", "low", "close"];
  for (const key of required) if (!headers.includes(key)) throw new Error("CSV_MISSING_COLUMN:" + key + ":" + file);
  const rows = [];
  let invalid = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const cells = line.split(",");
    const row = {};
    headers.forEach((key, i) => { row[key] = (cells[i] || "").trim(); });
    const timeRaw = row.timestamp;
    const time = /^\d{10,13}$/.test(timeRaw)
      ? Number(timeRaw) * (timeRaw.length === 10 ? 1000 : 1)
      : Date.parse(timeRaw);
    const candle = {
      time,
      open: Number(row.open), high: Number(row.high),
      low: Number(row.low), close: Number(row.close)
    };
    if (!Number.isFinite(time) || ![candle.open,candle.high,candle.low,candle.close].every(Number.isFinite) ||
        candle.open <= 0 || candle.high <= 0 || candle.low <= 0 || candle.close <= 0 ||
        candle.high < Math.max(candle.open,candle.close,candle.low) ||
        candle.low > Math.min(candle.open,candle.close,candle.high) ||
        time % 3600000 !== 0) { invalid++; continue; }
    rows.push(candle);
  }
  rows.sort((a,b)=>a.time-b.time);
  const deduped = [];
  for (const row of rows) {
    if (deduped.length && deduped[deduped.length-1].time === row.time) {
      if (JSON.stringify(deduped[deduped.length-1]) !== JSON.stringify(row)) {
        throw new Error("CONFLICTING_DUPLICATE_TIMESTAMP:" + new Date(row.time).toISOString());
      }
      continue;
    }
    deduped.push(row);
  }
  return { rows: deduped, invalidRows: invalid, duplicateRows: rows.length-deduped.length };
}

function pairBidAsk(bidRows, askRows) {
  const askMap = new Map(askRows.map(x=>[x.time,x]));
  const bidMap = new Map(bidRows.map(x=>[x.time,x]));
  const times = [...bidMap.keys()].filter(t=>askMap.has(t)).sort((a,b)=>a-b);
  const paired = times.map(time=>({time,bid:bidMap.get(time),ask:askMap.get(time)}));
  const missingBid = askRows.filter(x=>!bidMap.has(x.time)).length;
  const missingAsk = bidRows.filter(x=>!askMap.has(x.time)).length;
  const spreads = [];
  for (const x of paired) {
    const open=x.ask.open-x.bid.open, close=x.ask.close-x.bid.close;
    if (!(open>0) || !(close>0)) throw new Error("CROSSED_OR_ZERO_SPREAD:" + new Date(x.time).toISOString());
    spreads.push((open+close)/2);
  }
  if (paired.length < 500) throw new Error("INSUFFICIENT_PAIRED_H1_BARS:" + paired.length);
  const missingRatio = (missingBid+missingAsk)/(bidRows.length+askRows.length);
  if (missingRatio > 0.001) throw new Error("BID_ASK_TIMESTAMP_MISMATCH:" + missingRatio.toFixed(6));
  const sorted=[...spreads].sort((a,b)=>a-b);
  const prices=paired.map(x=>x.bid.close).sort((a,b)=>a-b);
  const medianBidPrice=prices[Math.floor((prices.length-1)/2)];
  if(medianBidPrice<1000||medianBidPrice>10000) throw new Error("XAUUSD_PRICE_SCALE_SUSPECTED:"+medianBidPrice);
  const q=p=>sorted[Math.min(sorted.length-1,Math.floor((sorted.length-1)*p))];
  return {
    paired,
    quality:{
      bidBars:bidRows.length,askBars:askRows.length,pairedBars:paired.length,
      missingBid,missingAsk,missingRatio:+missingRatio.toFixed(6),
      medianBidPriceUSD:+medianBidPrice.toFixed(3),
      spreadUSD:{median:+q(.5).toFixed(4),p75:+q(.75).toFixed(4),p90:+q(.9).toFixed(4),p95:+q(.95).toFixed(4),max:+sorted.at(-1).toFixed(4)},
      firstBar:new Date(paired[0].time).toISOString(),
      lastBar:new Date(paired.at(-1).time).toISOString()
    }
  };
}

function summarize(trades) {
  const n=trades.length, wins=trades.filter(x=>x.netR>0), losses=trades.filter(x=>x.netR<0);
  const gw=wins.reduce((s,x)=>s+x.netR,0), gl=Math.abs(losses.reduce((s,x)=>s+x.netR,0));
  let equity=0,peak=0,maxDD=0,streak=0,maxStreak=0;
  for(const t of trades){equity+=t.netR;peak=Math.max(peak,equity);maxDD=Math.max(maxDD,peak-equity);streak=t.netR<0?streak+1:0;maxStreak=Math.max(maxStreak,streak);}
  const p=n?wins.length/n:null,z=1.96,den=n?1+z*z/n:null;
  const center=n?(p+z*z/(2*n))/den:null;
  const margin=n?z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/den:null;
  const durations=trades.map(t=>t.holdingHours).filter(Number.isFinite);
  return {
    trades:n,wins:wins.length,losses:losses.length,
    winRatePercent:n?+(p*100).toFixed(2):null,
    winRateWilson95Percent:n?[+((center-margin)*100).toFixed(2),+((center+margin)*100).toFixed(2)]:null,
    profitFactor:gl?+(gw/gl).toFixed(3):gw?"NO_LOSSES":null,
    expectancyR:n?+(trades.reduce((s,x)=>s+x.netR,0)/n).toFixed(4):null,
    netR:+trades.reduce((s,x)=>s+x.netR,0).toFixed(3),
    maxDrawdownR:+maxDD.toFixed(3),maxConsecutiveLosses:maxStreak,
    averageHoldingHours:durations.length?+(durations.reduce((a,b)=>a+b,0)/durations.length).toFixed(2):null,
    sampleStatus:n>=100?"INITIAL_REVIEW_THRESHOLD_REACHED":"INSUFFICIENT_SAMPLE"
  };
}

function executableBacktest(paired, slippage=0.10) {
  if(!Number.isFinite(slippage)||slippage<0) throw new Error("INVALID_SLIPPAGE");
  const candles=paired.map(x=>({...x.bid}));
  const h4=base.makeH4(candles);
  const indicators=base.buildIndicators(candles);
  const h4ByEnd=new Map(h4.map((x,i)=>[x.end,i]));
  const trades=[], gates={SIGNALS:0,NO_NEXT_HOUR:0,NO_ENTRY_TICK:0,ENTRY_DISTANCE:0,INVALID_STOP:0};
  let h4Index=-1,i=60,openTrade=null;
  while(i<candles.length-1){
    const signalClose=candles[i].time+3600000;
    while(h4Index+1<h4.length&&h4[h4Index+1].end<=signalClose)h4Index++;
    const signal=base.getSignal(candles,h4,indicators,i,h4Index,{includeDiagnostics:false});
    if(!signal){i++;continue;}
    const next=paired[i+1];
    if(!next||next.time!==signalClose){gates.NO_NEXT_HOUR++;i++;continue;}
    const bidOpen=next.bid.open,askOpen=next.ask.open;
    const entry=signal.side==="BUY"?askOpen+slippage:bidOpen-slippage;
    const distance=Math.abs(entry-candles[i].close)/candles[i].close*100;
    if(distance>0.10){gates.ENTRY_DISTANCE++;i++;continue;}
    const risk=Math.max(signal.atr*1.5,entry*0.001);
    if(!(risk>0)){gates.INVALID_STOP++;i++;continue;}
    const stop=signal.side==="BUY"?entry-risk:entry+risk;
    const target=signal.side==="BUY"?entry+2*risk:entry-2*risk;
    gates.SIGNALS++;
    let closed=null;
    for(let j=i+1;j<paired.length;j++){
      const bar=paired[j], q=signal.side==="BUY"?bar.bid:bar.ask;
      const hitStop=signal.side==="BUY"?q.low<=stop:q.high>=stop;
      const hitTarget=signal.side==="BUY"?q.high>=target:q.low<=target;
      let exit=null,reason=null;
      if(hitStop){
        const gap=signal.side==="BUY"?q.open<=stop:q.open>=stop;
        exit=signal.side==="BUY"?(gap?q.open-slippage:stop-slippage):(gap?q.open+slippage:stop+slippage);
        reason="STOP_LOSS";
      } else if(hitTarget){
        const gap=signal.side==="BUY"?q.open>=target:q.open<=target;
        exit=signal.side==="BUY"?(gap?q.open-slippage:target-slippage):(gap?q.open+slippage:target+slippage);
        reason="TAKE_PROFIT";
      } else if(bar.time+3600000>=signalClose+72*3600000){
        exit=signal.side==="BUY"?q.close-slippage:q.close+slippage;
        reason="TIME_EXIT";
      }
      if(exit!==null){
        const pnl=signal.side==="BUY"?exit-entry:entry-exit;
        closed={side:signal.side,signalTime:new Date(signalClose).toISOString(),
          entryTime:new Date(next.time).toISOString(),entry,stopLoss:stop,takeProfit:target,
          exit,exitTime:new Date(bar.time+3600000).toISOString(),exitReason:reason,
          netR:+(pnl/risk).toFixed(4),
          holdingHours:+((bar.time+3600000-next.time)/3600000).toFixed(2)};
        closed.exitIndex=j;break;
      }
    }
    if(!closed){
      openTrade={side:signal.side,signalTime:new Date(signalClose).toISOString(),status:"OPEN_NOT_COUNTED"};
      break;
    }
    const exitIndex=closed.exitIndex;delete closed.exitIndex;trades.push(closed);
    i=Math.max(i+1,exitIndex+1);
  }
  const byYear={};
  for(const trade of trades){const year=trade.signalTime.slice(0,4);(byYear[year]||=[]).push(trade);}
  return {
    strategy:"LIVE_H1_H4_EMA_MACD_CONTROL_EXECUTED_ON_BID_ASK_OHLC",
    execution:"BUY entry ASK / exit BID; SELL entry BID / exit ASK; actual paired-side OHLC; stop-first on same-bar collision",
    slippagePerSideUSD:slippage,
    metrics:summarize(trades),
    byYear:Object.fromEntries(Object.entries(byYear).map(([year,list])=>[year,summarize(list)])),
    gates,openTrade,closedTrades:trades
  };
}

function run({bidFile,askFile,slippage=[0.10,0.20],provider="Dukascopy public tick feed"}){
  const bid=parseCsv(bidFile),ask=parseCsv(askFile);
  const paired=pairBidAsk(bid.rows,ask.rows);
  const gaps=[];
  for(let i=1;i<paired.paired.length;i++){
    const hours=(paired.paired[i].time-paired.paired[i-1].time)/3600000;
    if(hours>72)gaps.push({from:new Date(paired.paired[i-1].time).toISOString(),to:new Date(paired.paired[i].time).toISOString(),hours});
  }
  const scenarios=slippage.map(x=>executableBacktest(paired.paired,x));
  return {
    engine:"QUANT_PRO_BID_ASK_RESEARCH_V1",
    status:"RESEARCH_ONLY_NOT_TRADE_READY",
    provider:provider+"; not XM broker feed",
    symbol:"XAUUSD",timeframe:"H1 signals + completed H4 confirmation",
    sourceFiles:{bid:path.basename(bidFile),ask:path.basename(askFile)},
    dataQuality:{...paired.quality,bidInvalidRows:bid.invalidRows,askInvalidRows:ask.invalidRows,
      bidDuplicateRows:bid.duplicateRows,askDuplicateRows:ask.duplicateRows,
      gapsOver72Hours:gaps.length,largeGaps:gaps,
      gapPolicy:"No synthetic candles are inserted; new entries require the immediately following H1 bar. Open positions are marked against the first available post-gap bid/ask bar with opening-gap stop handling."},
    costModel:{spread:"Observed paired bid/ask OHLC; no fixed spread assumption",
      slippage:"Explicit per-side stress scenarios",commission:"NOT_INCLUDED_UNVERIFIED",
      swap:"NOT_INCLUDED_UNVERIFIED",XMParity:"NOT_VERIFIED"},
    scenarios,
    historicalWinProbability:"UNAVAILABLE_NOT_A_FORWARD_PROBABILITY",
    decision:"No strategy promotion from this report alone. Require >=100 out-of-sample trades, untouched chronological holdout, positive net expectancy with 95% CI lower bound > 0, PF > 1 after 2x costs, regime consistency and XM cost/fill validation."
  };
}

function parseArgs(argv){
  const out={slippage:[0.10,0.20]};
  for(let i=0;i<argv.length;i++){
    if(argv[i]==="--bid")out.bidFile=argv[++i];
    else if(argv[i]==="--ask")out.askFile=argv[++i];
    else if(argv[i]==="--slippage")out.slippage=argv[++i].split(",").map(Number);
    else if(argv[i]==="--out")out.outFile=argv[++i];
    else if(argv[i]==="--provider")out.provider=argv[++i];
    else throw new Error("UNKNOWN_ARGUMENT:"+argv[i]);
  }
  if(!out.bidFile||!out.askFile)throw new Error("USAGE: node scripts/run-dukascopy-xauusd-backtest.js --bid <bid.csv> --ask <ask.csv> [--slippage 0.10,0.20,0.30] [--provider feed-name] [--out report.json]");
  return out;
}

if(require.main===module){
  try{
    const args=parseArgs(process.argv.slice(2));
    const report=run(args),json=JSON.stringify(report,null,2);
    if(args.outFile){fs.mkdirSync(path.dirname(args.outFile),{recursive:true});fs.writeFileSync(args.outFile,json+"\n");}
    process.stdout.write(json+"\n");
  }catch(error){process.stderr.write("DUKASCOPY_BACKTEST_ERROR: "+error.message+"\n");process.exitCode=1;}
}

module.exports={parseCsv,pairBidAsk,summarize,executableBacktest,run,parseArgs};
