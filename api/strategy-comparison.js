"use strict";

const { runComparison, PERIODS } = require("./strategy-comparison-engine");
const { normalizeHistoricalCandles } = require("./backtest").__test;

module.exports = async function handler(req,res) {
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Content-Type","application/json; charset=utf-8");
  if(req.method!=="GET") return res.status(405).json({ok:false,error:"METHOD_NOT_ALLOWED"});
  const key=process.env.TWELVE_DATA_API_KEY;
  if(!key) return res.status(503).json({ok:false,error:"API_KEY_MISSING"});
  try {
    const map=new Map();
    for(const period of PERIODS) {
      const start=Date.parse(period.start)-30*86400000;
      const end=Date.parse(period.end);
      const fmt=t=>new Date(t).toISOString().slice(0,19).replace("T"," ");
      const url=new URL("https://api.twelvedata.com/time_series");
      url.searchParams.set("symbol","XAU/USD");
      url.searchParams.set("interval","1h");
      url.searchParams.set("timezone","UTC");
      url.searchParams.set("order","ASC");
      url.searchParams.set("start_date",fmt(start));
      url.searchParams.set("end_date",fmt(end));
      const response=await fetch(url,{headers:{Authorization:"apikey "+key}});
      const body=await response.json();
      if(!response.ok||body.status==="error"||!Array.isArray(body.values)) {
        return res.status(502).json({ok:false,error:"HISTORICAL_DATA_ERROR",
          period:period.name,message:body.message||"Twelve Data verisi alınamadı."});
      }
      for(const candle of normalizeHistoricalCandles(body.values)) {
        const time=Date.parse(candle.datetime);
        map.set(time,candle);
      }
    }
    const candles=[...map.values()].sort((a,b)=>Date.parse(a.datetime)-Date.parse(b.datetime));
    if(candles.length<500) return res.status(422).json({ok:false,error:"INSUFFICIENT_HISTORY",candleCount:candles.length});
    const result=runComparison(candles.map(c=>({...c,time:Date.parse(c.datetime)})));
    return res.status(200).json({ok:true,schemaVersion:1,...result,
      walkForwardProtocol:{
        developmentPeriods:["MAYIS_HAZIRAN","TEMMUZ_AGUSTOS"],
        untouchedHoldoutPeriod:"EYLUL_KASIM",
        note:"Bu sürüm parametre optimizasyonu yapmaz. EYLUL_KASIM yalnızca önceden tanımlı kuralları sonradan ölçen holdout dönemidir; sonuçlara bakıp eşik değiştirilirse holdout artık bağımsız değildir."
      },
      generatedAt:new Date().toISOString()});
  } catch(error) {
    return res.status(500).json({ok:false,error:"STRATEGY_COMPARISON_FAILED",message:error.message});
  }
};
