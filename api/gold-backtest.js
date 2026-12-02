const { __test } = require("./gold-momentum");
const { utc, closed, analyse } = __test;

async function fetchCandles(key, interval, outputsize) {
  const url = new URL("https://api.twelvedata.com/time_series");
  url.searchParams.set("symbol", "XAU/USD");
  url.searchParams.set("interval", interval);
  url.searchParams.set("timezone", "UTC");
  url.searchParams.set("outputsize", String(outputsize));
  const response = await fetch(url, { headers: { Authorization: "apikey " + key } });
  const json = await response.json();
  if (!response.ok || json.status === "error" || !Array.isArray(json.values)) {
    throw new Error(json.message || "TWELVE_DATA_" + interval + "_UNAVAILABLE");
  }
  return json.values.map(v => ({
    datetime: v.datetime, open: Number(v.open), high: Number(v.high),
    low: Number(v.low), close: Number(v.close)
  })).filter(c => [c.open,c.high,c.low,c.close].every(Number.isFinite))
    .sort((a,b) => utc(a.datetime)-utc(b.datetime));
}

module.exports = async function handler(req,res) {
  res.setHeader("Cache-Control","no-store, no-cache, must-revalidate");
  res.setHeader("Content-Type","application/json; charset=utf-8");
  if (req.method !== "GET") return res.status(405).json({ok:false,error:"METHOD_NOT_ALLOWED"});
  const key = process.env.TWELVE_DATA_API_KEY;
  if (!key) return res.status(503).json({ok:false,error:"TWELVE_DATA_API_KEY_MISSING"});
  try {
    const now = Date.now(), start = now - 7*24*60*60*1000;
    const [raw15,raw60] = await Promise.all([
      fetchCandles(key,"15min",1000), fetchCandles(key,"1h",300)
    ]);
    const m15 = closed(raw15,15,now), h1 = closed(raw60,60,now);
    if (m15.length < 55 || h1.length < 55) {
      return res.status(422).json({ok:false,error:"INSUFFICIENT_HISTORY",m15:m15.length,h1:h1.length});
    }
    const first = m15.findIndex(c => utc(c.datetime) >= start);
    if (first < 0) return res.status(422).json({ok:false,error:"NO_M15_BARS_IN_TEST_WINDOW"});
    let history = [];
    for (let i=Math.max(54,first); i<m15.length; i++) {
      const candleClose = utc(m15[i].datetime) + 15*60000;
      const completedH1 = h1.filter(c => utc(c.datetime)+60*60000 <= candleClose);
      if (completedH1.length < 55) continue;
      const result = analyse(m15.slice(0,i+1),completedH1,history);
      history = result.history || history;
    }
    const trades = history.filter(t => utc(t.candleUtc) >= start && (t.status==="TP" || t.status==="SL"))
      .sort((a,b)=>utc(a.closedAt)-utc(b.closedAt));
    const wins=trades.filter(t=>t.status==="TP").length;
    const losses=trades.filter(t=>t.status==="SL").length;
    const netR=wins*1.6-losses;
    let equity=0,peak=0,maxDrawdown=0;
    for(const t of trades){equity += t.status==="TP"?1.6:-1;peak=Math.max(peak,equity);maxDrawdown=Math.max(maxDrawdown,peak-equity);}
    const grossWin=wins*1.6,grossLoss=losses;
    const sideStats=side=>{const a=trades.filter(t=>t.side===side);const w=a.filter(t=>t.status==="TP").length;return{trades:a.length,wins:w,losses:a.length-w,winRate:a.length?+(w/a.length*100).toFixed(1):null};};
    const open=history.filter(t=>utc(t.candleUtc)>=start&&t.status==="OPEN").length;
    return res.status(200).json({
      ok:true,engine:"GOLD MOMENTUM V2",symbol:"XAU/USD",timeframe:"M15 + H1",
      dataSource:"Twelve Data",windowStart:new Date(start).toISOString(),windowEnd:new Date(now).toISOString(),
      bars:{m15:m15.length,h1:h1.length},closedTrades:trades.length,openTrades:open,
      wins,losses,winRate:trades.length?+(wins/trades.length*100).toFixed(1):null,
      netR:+netR.toFixed(2),profitFactor:grossLoss?+(grossWin/grossLoss).toFixed(2):(grossWin? "Infinity":null),
      maxDrawdownR:+maxDrawdown.toFixed(2),buy:sideStats("BUY"),sell:sideStats("SELL"),
      assumptions:{entry:"signal candle close",stop:"1.8 ATR",target:"1.6R",sameCandle:"SL first (conservative)",lookahead:false,spreadAndSlippage:"not included"},
      trades
    });
  } catch(error) {
    return res.status(502).json({ok:false,error:"GOLD_BACKTEST_FAILED",message:error.message});
  }
};
