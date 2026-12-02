const test = require("node:test");
const assert = require("node:assert/strict");
const { closed, update, cooling, analyse, C } = require("./gold-momentum").__test;

function candle(datetime, open, high, low, close) {
  return { datetime, open, high, low, close };
}

test("closed filters out an unfinished M15 candle", () => {
  const now = Date.parse("2026-12-02T13:22:00Z");
  const bars = [
    candle("2026-12-02 13:00:00", 3600, 3605, 3598, 3602),
    candle("2026-12-02 13:15:00", 3602, 3608, 3600, 3606)
  ];
  assert.deepEqual(closed(bars, 15, now).map(x => x.datetime), ["2026-12-02 13:00:00"]);
});

test("trade opened on a candle cannot close on its entry candle", () => {
  const history = [{ side:"BUY", status:"OPEN", candleUtc:"2026-12-02 13:00:00", sl:3590, tp:3620 }];
  const bars = [candle("2026-12-02 13:00:00",3600,3630,3580,3610)];
  assert.equal(update(history,bars)[0].status,"OPEN");
});

test("intrabar ambiguity resolves to SL before TP", () => {
  const history = [{ side:"BUY", status:"OPEN", candleUtc:"2026-12-02 13:00:00", sl:3590, tp:3620 }];
  const bars = [candle("2026-12-02 13:15:00",3600,3630,3580,3610)];
  const result = update(history,bars)[0];
  assert.equal(result.status,"SL");
  assert.equal(result.exitPrice,3590);
});

test("same-side cooldown does not block the opposite side", () => {
  const history = [{ side:"BUY", status:"OPEN", candleUtc:"2026-12-02 13:00:00" }];
  assert.equal(cooling(history,"BUY","2026-12-02 13:15:00"),true);
  assert.equal(cooling(history,"SELL","2026-12-02 13:15:00"),false);
});

test("analysis exposes the supplied M15 plus H1 strategy shape", () => {
  const make = (step, interval, count) => {
    const start = Date.parse("2026-12-01T00:00:00Z");
    return Array.from({length:count},(_,i)=>{
      const open=3600+i*step,close=open+step;
      return candle(new Date(start+i*interval*60000).toISOString().replace("T"," ").slice(0,19),
        open,Math.max(open,close)+2,Math.min(open,close)-2,close);
    });
  };
  const m15=make(0.15,15,80),h1=make(0.5,60,80);
  const result=analyse(m15,h1,[]);
  assert.equal(result.timeframe,"M15 + H1");
  assert.equal(result.symbol,C.symbol);
  assert.ok(Number.isFinite(result.price));
  assert.ok(Number.isFinite(result.atr));
  assert.equal(result.historicalWinProbability,"UNAVAILABLE — geçmiş test yapılmadı");
});
