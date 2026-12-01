// Thin technical-signal endpoint for the simplified GOLD SIGNAL screen.
// Reuses the validated XAUUSD H1/H4 data engine; this endpoint only formats TP1/TP2.
const engine = require("./signal-engine");
module.exports = async function handler(req, res) {
  const proxy = {
    setHeader: (...args) => res.setHeader(...args),
    status: (code) => ({
      json: (payload) => {
        if (payload && payload.ok && payload.signal) {
          const s = payload.signal;
          if ((s.status === "BUY" || s.status === "SELL") &&
              Number.isFinite(Number(s.entry)) && Number.isFinite(Number(s.sl)) &&
              Number.isFinite(Number(s.tp))) {
            const risk = Math.abs(Number(s.entry) - Number(s.sl));
            s.tp1 = Number((s.status === "BUY" ? Number(s.entry) + risk : Number(s.entry) - risk).toFixed(3));
            s.tp2 = Number(Number(s.tp).toFixed(3));
          }
        }
        return res.status(code).json(payload);
      }
    })
  };
  return engine(req, proxy);
};
