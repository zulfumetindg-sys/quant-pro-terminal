const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("Vercel root HTML and Netlify published HTML stay identical", () => {
  const rootHtml = read("index.html");
  const publicHtml = read("public/index.html");
  assert.equal(rootHtml, publicHtml);

  const ids = new Set([...rootHtml.matchAll(/\\bid=["']([^"']+)["']/g)].map(match => match[1]));
  const app = read("app.js");
  const directListeners = [...app.matchAll(/\\$\\(["']([^"']+)["']\\)\\.addEventListener/g)]
    .map(match => match[1]);

  for (const id of directListeners) {
    assert.ok(ids.has(id), `app.js binds missing HTML element: ${id}`);
  }
  assert.equal(rootHtml.includes("</section>ion>"), false);
});

test("deployable strategy endpoints remain XAUUSD-only", () => {
  const signalEngine = read("api/signal-engine.js");
  const backtest = read("api/backtest.js");
  const forbiddenSymbols = /\\b(EURUSD|GBPUSD|USDJPY|USDTRY|XAGUSD|NAS100|DAX40)\\b/;

  assert.match(signalEngine, /const SYMBOL = "XAU\\/USD";/);
  assert.match(signalEngine, /const MARKET = "XAUUSD";/);
  assert.match(backtest, /const SYMBOL = "XAU\\/USD";/);
  assert.doesNotMatch(signalEngine, forbiddenSymbols);
  assert.doesNotMatch(backtest, forbiddenSymbols);
  assert.match(signalEngine, /RESEARCH_ONLY_NOT_TRADE_READY/);
  assert.match(backtest, /RESEARCH_ONLY_NOT_TRADE_READY/);
});

test("legacy multi-symbol market-data handlers are absent from deployment paths", () => {
  for (const file of [
    "netlify/functions/market-data.mjs",
    "market-data.mjs",
    "technical-data.js"
  ]) {
    assert.equal(fs.existsSync(path.join(root, file)), false, `legacy multi-symbol file remains: ${file}`);
  }
});
