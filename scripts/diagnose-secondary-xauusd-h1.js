"use strict";
const fs = require("node:fs");
const engine = require("../api/backtest").__test;

function maxGap(items, timeOf = x => x.time) {
  let max = { hours: 0, from: null, to: null };
  for (let i = 1; i < items.length; i++) {
    const gap = timeOf(items[i]) - timeOf(items[i - 1]);
    if (gap > max.hours * 3600000) max = {
      hours: Number((gap / 3600000).toFixed(2)),
      from: new Date(timeOf(items[i - 1])).toISOString(),
      to: new Date(timeOf(items[i])).toISOString()
    };
  }
  return max;
}

function diagnose(file) {
  let raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  const lines = raw.trim().split(/\r?\n/);
  const headers = lines[0].split(",").map(x => x.trim().toLowerCase());
  const rows = lines.slice(1).map(line => {
    const cells = line.split(",");
    const row = {};
    headers.forEach((h, i) => row[h] = (cells[i] || "").trim());
    return row;
  });
  const candles = engine.normalizeHistoricalCandles(rows, Date.now());
  const h4 = engine.makeH4(candles);
  const firstYear = new Date(candles[0].time).getUTCFullYear();
  const lastYear = new Date(candles[candles.length - 1].time).getUTCFullYear();
  const years = [];
  for (let year = firstYear + 1; year <= lastYear; year++) {
    const start = Date.UTC(year, 0, 1), end = Date.UTC(year + 1, 0, 1);
    if (!candles.some(c => c.time < start) || !candles.some(c => c.time >= end)) continue;
    const history = candles.filter(c => c.time + 3600000 <= start);
    const h1Warmup = history.slice(-400);
    const h4Warmup = engine.makeH4(history).slice(-100);
    const period = candles.filter(c => c.time >= start && c.time < end);
    const gaps72 = [];
    for (let i = 1; i < period.length; i++) {
      const hours = (period[i].time - period[i - 1].time) / 3600000;
      if (hours > 72) gaps72.push({
        hours: Number(hours.toFixed(2)),
        from: new Date(period[i - 1].time).toISOString(),
        to: new Date(period[i].time).toISOString()
      });
    }
    years.push({
      year,
      warmupH1Bars: h1Warmup.length,
      warmupH1MaxGap: maxGap(h1Warmup),
      warmupH1LastCloseAgeHours: h1Warmup.length ? Number(((start - (h1Warmup.at(-1).time + 3600000)) / 3600000).toFixed(2)) : null,
      warmupH4Bars: h4Warmup.length,
      warmupH4MaxGap: maxGap(h4Warmup, x => x.time),
      warmupH4LastEndAgeHours: h4Warmup.length ? Number(((start - h4Warmup.at(-1).end) / 3600000).toFixed(2)) : null,
      periodBars: period.length,
      periodMaxGap: maxGap(period),
      gapsOver72Hours: gaps72.slice(0, 10),
      gapCountOver72Hours: gaps72.length,
      firstBar: period[0] ? new Date(period[0].time).toISOString() : null,
      lastBarClose: period.length ? new Date(period.at(-1).time + 3600000).toISOString() : null
    });
  }
  return {
    candleCount: candles.length,
    h4Count: h4.length,
    first: new Date(candles[0].time).toISOString(),
    last: new Date(candles.at(-1).time).toISOString(),
    overallH1MaxGap: maxGap(candles),
    years
  };
}
if (require.main === module) {
  const result = diagnose(process.argv[2] || "/tmp/XAUUSD_secondary_h1.csv");
  const out = process.argv[3];
  const json = JSON.stringify(result, null, 2) + "\n";
  process.stdout.write(json);
  if (out) { fs.mkdirSync(require("node:path").dirname(require("node:path").resolve(out)), {recursive:true}); fs.writeFileSync(out,json); }
}
module.exports = { diagnose };
