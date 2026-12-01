"use strict";

// Convert EV Trading Labs yearly XAUUSD JSON.GZ archives into the CSV schema
// consumed by the existing QUANT PRO historical engine.
// OHLC is mid-price when both bid and ask fields are present; bid-only fallback
// is explicitly reported and must not be mistaken for executable XM prices.

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

function finite(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function readArchive(file) {
  const buffer = fs.readFileSync(file);
  const bytes = file.toLowerCase().endsWith(".gz") ? zlib.gunzipSync(buffer) : buffer;
  const parsed = JSON.parse(bytes.toString("utf8"));
  if (!Array.isArray(parsed)) throw new Error("ARCHIVE_ROOT_MUST_BE_ARRAY: " + file);
  return parsed;
}

function convertRows(rows) {
  const output = [];
  let bidAskRows = 0;
  let bidOnlyRows = 0;
  let invalidRows = 0;
  const observedOpenSpreads = [];

  for (const row of rows) {
    const ts = finite(row.ts);
    const bid = ["o", "h", "l", "c"].map(k => finite(row[k]));
    if (ts === null || bid.some(x => x === null)) { invalidRows++; continue; }

    const ask = ["ao", "ah", "al", "ac"].map(k => finite(row[k]));
    let prices = bid;
    if (ask.every(x => x !== null) && ask[0] >= bid[0] && ask[1] >= bid[1] &&
        ask[2] >= bid[2] && ask[3] >= bid[3]) {
      prices = bid.map((x, i) => (x + ask[i]) / 2);
      bidAskRows++;
      observedOpenSpreads.push(ask[0] - bid[0]);
    } else {
      bidOnlyRows++;
    }

    const [open, high, low, close] = prices;
    if (high < Math.max(open, close, low) || low > Math.min(open, close, high)) {
      invalidRows++;
      continue;
    }
    output.push({
      time: Math.trunc(ts),
      spreadUSD: ask.every(x => x !== null) && ask[0] >= bid[0] ? Number((ask[0] - bid[0]).toFixed(5)) : null,
      datetime: new Date(Math.trunc(ts) * 1000).toISOString().replace(".000Z", "Z"),
      open, high, low, close
    });
  }

  output.sort((a, b) => a.time - b.time);
  const deduped = [];
  for (const candle of output) {
    if (deduped.length && deduped[deduped.length - 1].time === candle.time) {
      deduped[deduped.length - 1] = candle;
    } else deduped.push(candle);
  }
  const percentile = p => {
    if (!observedOpenSpreads.length) return null;
    const sorted = [...observedOpenSpreads].sort((a, b) => a - b);
    return Number(sorted[Math.floor((sorted.length - 1) * p)].toFixed(5));
  };
  return {
    candles: deduped, bidAskRows, bidOnlyRows, invalidRows,
    duplicateRows: output.length - deduped.length,
    observedOpenSpreadUSD: {
      sampleCount: observedOpenSpreads.length,
      median: percentile(0.50),
      p90: percentile(0.90),
      p95: percentile(0.95),
      note: "Source-feed spread observations, not XM spread or guaranteed execution cost."
    }
  };
}

function csvEscape(value) {
  const s = String(value);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function run(inputDir, outputFile) {
  if (!fs.existsSync(inputDir)) throw new Error("INPUT_DIRECTORY_NOT_FOUND: " + inputDir);
  const files = fs.readdirSync(inputDir)
    .filter(name => /^\d{4}\.json(?:\.gz)?$/i.test(name))
    .sort();
  if (!files.length) throw new Error("NO_YEARLY_JSON_ARCHIVES_FOUND");

  const allRows = [];
  for (const name of files) allRows.push(...readArchive(path.join(inputDir, name)));
  const converted = convertRows(allRows);
  if (converted.candles.length < 500) throw new Error("INSUFFICIENT_VALID_H1_CANDLES");

  const lines = ["datetime,open,high,low,close,spreadUSD"];
  for (const c of converted.candles) {
    lines.push([c.datetime, c.open, c.high, c.low, c.close, c.spreadUSD ?? ""].map(csvEscape).join(","));
  }
  fs.mkdirSync(path.dirname(path.resolve(outputFile)), { recursive: true });
  fs.writeFileSync(outputFile, lines.join("\n") + "\n", "utf8");

  const report = {
    source: "EV Trading Labs historical OHLCV; aggregated from Dukascopy ticks",
    attribution: "EV Trading Labs",
    timeframe: "H1 expected; input archive timeframe must be H1",
    files: files,
    candleCount: converted.candles.length,
    firstCandle: converted.candles[0].datetime,
    lastCandle: converted.candles[converted.candles.length - 1].datetime,
    bidAskMidRows: converted.bidAskRows,
    spreadColumn: "OPEN_BID_ASK_SPREAD_USD; NULL_WHEN_ASK_UNAVAILABLE",
    bidOnlyRows: converted.bidOnlyRows,
    invalidRows: converted.invalidRows,
    duplicateRows: converted.duplicateRows,
    observedOpenSpreadUSD: converted.observedOpenSpreadUSD,
    outputFile,
    executionPriceWarning: "Mid/bid historical bars are not XM executable quotes. Existing engine spread/slippage assumptions remain model assumptions, not broker-verified costs."
  };
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  return report;
}

if (require.main === module) {
  const inputDir = process.argv[2] || "data/evtradelabs/XAUUSD_H1";
  const outputFile = process.argv[3] || "/tmp/XAUUSD_1h_evtradelabs.csv";
  run(inputDir, outputFile);
}

module.exports = { convertRows, readArchive, run };
