"use strict";

// Convert the independently published Sepaul Research XAUUSD H1 bid-price CSV.
// The source describes spread in points but does not define the XAUUSD point
// size clearly enough for a broker-cost conversion. Keep raw values diagnostic
// only and model a fixed $0.50 total spread on every bar, stress-tested upward.

const fs = require("node:fs");
const path = require("node:path");

function convert(inputFile, outputFile, reportFile = null) {
  const raw = fs.readFileSync(inputFile, "utf8").replace(/^\uFEFF/, "");
  const lines = raw.trim().split(/\r?\n/);
  if (lines.length < 2001) throw new Error("SECONDARY_H1_DATA_TOO_SMALL");
  const headers = lines[0].split(",").map(x => x.trim().toLowerCase());
  const required = ["time", "open", "high", "low", "close", "spread"];
  for (const name of required) if (!headers.includes(name)) throw new Error("MISSING_COLUMN_" + name);
  const index = Object.fromEntries(headers.map((h, i) => [h, i]));
  const rows = [];
  let zeroSpread = 0, positiveSpread = 0, invalid = 0;
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    const timeRaw = cells[index.time]?.trim();
    const timestamp = Date.parse(/Z$|[+-]\d\d:\d\d$/.test(timeRaw) ? timeRaw : timeRaw.replace(" ", "T") + "Z");
    const prices = ["open", "high", "low", "close"].map(k => Number(cells[index[k]]));
    const spreadPoints = Number(cells[index.spread]);
    if (!Number.isFinite(timestamp) || prices.some(x => !Number.isFinite(x)) ||
        prices[1] < Math.max(prices[0], prices[3], prices[2]) ||
        prices[2] > Math.min(prices[0], prices[3], prices[1])) {
      invalid++;
      continue;
    }
    const validSpread = Number.isFinite(spreadPoints) && spreadPoints > 0;
    if (validSpread) positiveSpread++; else zeroSpread++;
    rows.push({
      timestamp, datetime: new Date(timestamp).toISOString().replace(".000Z", "Z"),
      open: prices[0], high: prices[1], low: prices[2], close: prices[3],
      spreadUSD: 0.50
    });
  }
  rows.sort((a, b) => a.timestamp - b.timestamp);
  const unique = rows.filter((r, i) => !i || r.timestamp !== rows[i - 1].timestamp);
  if (unique.length < 2000) throw new Error("INSUFFICIENT_VALID_SECONDARY_CANDLES");
  const linesOut = ["datetime,open,high,low,close,spreadUSD"];
  for (const r of unique) linesOut.push([
    r.datetime, r.open, r.high, r.low, r.close, r.spreadUSD ?? ""
  ].join(","));
  fs.mkdirSync(path.dirname(path.resolve(outputFile)), { recursive: true });
  fs.writeFileSync(outputFile, linesOut.join("\n") + "\n");
  const report = {
    source: "Sepaul Research public raw-spread OTC/CFD XAUUSD H1 dataset",
    sourceUrl: "https://github.com/sepaulresearch/market-datasets",
    license: "CC BY 4.0; attribution required",
    priceBasis: "BID OHLC; not XM quotes",
    executionSpreadAssumptionUSD: "0.50 total spread applied to every bar; raw source spread-point magnitudes not converted because point size is not sufficiently specified",
    candleCount: unique.length,
    firstCandle: unique[0].datetime,
    lastCandle: unique[unique.length - 1].datetime,
    positiveSpreadRows: positiveSpread,
    zeroOrMissingSpreadRows: zeroSpread,
    invalidRows: invalid,
    zeroSpreadHandling: "Raw zero/nonzero values retained only in counts; all bars receive the same 0.50 USD modeled spread",
    outputFile
  };
  const reportJson = JSON.stringify(report, null, 2) + "\n";
  process.stdout.write(reportJson);
  if (reportFile) {
    fs.mkdirSync(path.dirname(path.resolve(reportFile)), { recursive: true });
    fs.writeFileSync(reportFile, reportJson, "utf8");
  }
  return report;
}

if (require.main === module) {
  convert(process.argv[2] || "data/secondary/xauusd_raw_spread_h1.csv",
    process.argv[3] || "/tmp/XAUUSD_secondary_h1.csv", process.argv[4] || null);
}
module.exports = { convert };
