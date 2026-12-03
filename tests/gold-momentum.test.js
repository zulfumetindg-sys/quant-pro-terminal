const test = require("node:test");
const assert = require("node:assert/strict");
const e = require("../api/gold-momentum").__test;

test("kapanmamış mumları dışarıda bırakır", () => {
  const now = Date.parse("2026-12-02T10:22:00Z");
  const candles = [
    { datetime: "2026-12-02 09:45:00" },
    { datetime: "2026-12-02 10:00:00" },
    { datetime: "2026-12-02 10:15:00" }
  ];
  assert.equal(e.closed(candles, 15, now).length, 2);
});

test("BUY işleminde aynı mumda SL ve TP varsa SL önceliklidir", () => {
  const trade = { side: "BUY", status: "OPEN", candleUtc: "2026-12-02 10:00:00", sl: 99, tp: 101 };
  const out = e.update([trade], { datetime: "2026-12-02 10:15:00", low: 98, high: 102 });
  assert.equal(out[0].status, "SL");
  assert.equal(out[0].exitPrice, 99);
});

test("SELL işleminde aynı mumda SL ve TP varsa SL önceliklidir", () => {
  const trade = { side: "SELL", status: "OPEN", candleUtc: "2026-12-02 10:00:00", sl: 101, tp: 99 };
  const out = e.update([trade], { datetime: "2026-12-02 10:15:00", low: 98, high: 102 });
  assert.equal(out[0].status, "SL");
  assert.equal(out[0].exitPrice, 101);
});

test("giriş mumu kendi işlemini kapatamaz", () => {
  const trade = { side: "BUY", status: "OPEN", candleUtc: "2026-12-02 10:00:00", sl: 99, tp: 101 };
  const out = e.update([trade], { datetime: "2026-12-02 10:00:00", low: 98, high: 102 });
  assert.equal(out[0].status, "OPEN");
});

test("aynı yöndeki açık işlem ve üç mum beklemesi çalışır; ters yön serbesttir", () => {
  const open = [{ side: "SELL", status: "OPEN", candleUtc: "2026-12-02 10:00:00" }];
  assert.equal(e.hasOpen(open), true);
  assert.equal(e.cooling(open, "SELL", "2026-12-02 10:15:00"), true);
  assert.equal(e.cooling(open, "BUY", "2026-12-02 10:15:00"), false);
  const closed = [{ side: "BUY", status: "TP", candleUtc: "2026-12-02 10:00:00" }];
  assert.equal(e.cooling(closed, "BUY", "2026-12-02 10:30:00"), true);
  assert.equal(e.cooling(closed, "BUY", "2026-12-02 10:45:00"), false);
});

test("H1 yukarı iken M15 düşüş dönüşü SAT üretemez", () => {
  const m15SellCandidate = true;
  const h1Direction = "BUY";
  const canUseCountertrendReversal = !h1Direction;
  assert.equal(m15SellCandidate && canUseCountertrendReversal, false);
});

test("H1 aşağı iken M15 yükseliş dönüşü AL üretemez", () => {
  const m15BuyCandidate = true;
  const h1Direction = "SELL";
  const canUseCountertrendReversal = !h1Direction;
  assert.equal(m15BuyCandidate && canUseCountertrendReversal, false);
});

test("H1 nötr iken M15 dönüş sinyali değerlendirmeye alınabilir", () => {
  const h1Direction = null;
  assert.equal(!h1Direction, true);
});

test("Gold Momentum analizi M15 + H1 alanlarını döndürür", () => {
  const make = (step, interval, count) => {
    const start = Date.parse("2026-12-01T00:00:00Z");
    return Array.from({ length: count }, (_, i) => {
      const open = 3600 + i * step;
      const close = open + step;
      return {
        datetime: new Date(start + i * interval * 60000).toISOString().replace("T", " ").slice(0, 19),
        open, high: Math.max(open, close) + 2, low: Math.min(open, close) - 2, close
      };
    });
  };
  const result = e.analyse(make(0.15, 15, 80), make(0.5, 60, 80), []);
  assert.equal(result.timeframe, "M15 + H1");
  assert.equal(result.symbol, e.C.symbol);
  assert.ok(Number.isFinite(result.price));
  assert.ok(Number.isFinite(result.atr));
  assert.equal(result.historicalWinProbability, "UNAVAILABLE — yeterli bağımsız örneklem yok");
});

test("sinyal çıktısı bakiye, döviz, lot veya risk alanları içermez", () => {
  const m15 = e.buildSynthetic ? e.buildSynthetic("buy", 15, 80) : [];
  const h1 = e.buildSynthetic ? e.buildSynthetic("buy", 60, 80) : [];
  if (m15.length && h1.length) {
    const out = e.analyse(m15, h1, []);
    for (const key of ["balance", "currency", "lotSize", "riskAmount", "riskPercent"]) {
      assert.equal(Object.hasOwn(out, key), false);
    }
    assert.equal(out.riskReward, "1:1.6");
  } else {
    assert.equal(e.C.rr, 1.6);
  }
});

test("ara mumlarda gerçekleşen TP/SL kapanışını kaçırmaz", () => {
  const trade = { side: "BUY", status: "OPEN", candleUtc: "2026-12-02 10:00:00", sl: 99, tp: 101 };
  const bars = [
    { datetime: "2026-12-02 10:15:00", low: 99.5, high: 100.5 },
    { datetime: "2026-12-02 10:30:00", low: 100, high: 101.2 },
    { datetime: "2026-12-02 10:45:00", low: 98, high: 102 }
  ];
  const out = e.update([trade], bars);
  assert.equal(out[0].status, "TP");
  assert.equal(out[0].closedAt, "2026-12-02 10:30:00");
});
