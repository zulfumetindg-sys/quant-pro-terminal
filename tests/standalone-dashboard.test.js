const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "standalone", "index.html"), "utf8");

test("standalone gold dashboard is scoped to XAUUSD H1/H4", () => {
  assert.match(html, /XAUUSD/);
  assert.match(html, /H1 \+ TAMAMLANMIŞ H4/);
  assert.match(html, /api\/signal-engine/);
});

test("dashboard fails closed unless explicit trade-ready evidence exists", () => {
  assert.match(html, /d\.executionStatus==="TRADE_READY"/);
  assert.match(html, /s\.tradeReady===true/);
  assert.match(html, /s\.historicalWinProbability!=null/);
  assert.match(html, /Eski veya doğrulanamayan veride de/);
});

test("dashboard never fabricates historical probability or net R:R", () => {
  assert.match(html, /NET R:R[\s\S]*?UNAVAILABLE/);
  assert.match(html, /GEÇMİŞ KAZANMA ORANI[\s\S]*?UNAVAILABLE/);
  assert.match(html, /Bu kayıtlar gerçek işlem sonucu veya kazanma oranı değildir/);
});

test("dashboard has no order execution integration", () => {
  assert.doesNotMatch(html, /\/api\/order|placeOrder|sendOrder|mt5/i);
});
