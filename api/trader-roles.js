"use strict";

const MAX_SIGNAL_AGE_MS = 60 * 60 * 1000;
const MAX_NEWS_AGE_MS = 24 * 60 * 60 * 1000;

function checkScanner(input, now) {
  if (!input || input.completed !== true || !Number.isFinite(input.timestamp)) {
    return { role: "Tarayici", approved: false, reason: "TAMAMLANMIS_H1_VERISI_YOK" };
  }
  if (now - input.timestamp < 0 || now - input.timestamp > MAX_SIGNAL_AGE_MS) {
    return { role: "Tarayici", approved: false, reason: "VERI_GUNCEL_DEGIL" };
  }
  if (!Number.isFinite(input.volume) || !Number.isFinite(input.averageVolume) || input.averageVolume <= 0) {
    return { role: "Tarayici", approved: false, reason: "HACIM_VERISI_YOK" };
  }
  if (input.volume / input.averageVolume < 2) {
    return { role: "Tarayici", approved: false, reason: "HACIM_ONAYI_YETERSIZ" };
  }
  return { role: "Tarayici", approved: true, reason: "HACIM_ONAYLANDI" };
}

function checkNews(input, side, now) {
  if (!input || input.verified !== true || !Number.isFinite(input.timestamp)) {
    return { role: "Haberci", approved: false, reason: "DOGRULANMIS_HABER_KAYNAGI_YOK" };
  }
  if (now - input.timestamp < 0 || now - input.timestamp > MAX_NEWS_AGE_MS) {
    return { role: "Haberci", approved: false, reason: "HABER_GUNCEL_DEGIL" };
  }
  if (!["neutral", "supportive"].includes(input.sentiment)) {
    return { role: "Haberci", approved: false, reason: "HABER_SINYALLE_CELISIYOR" };
  }
  if (input.sentiment === "supportive" && input.direction && input.direction !== side) {
    return { role: "Haberci", approved: false, reason: "HABER_YONU_SINYALLE_CELISIYOR" };
  }
  return { role: "Haberci", approved: true, reason: "HABER_KONTROLU_GECTI" };
}

function checkEntryExit(input) {
  if (!input || !["BUY", "SELL"].includes(input.side) ||
      ![input.entry, input.stopLoss, input.takeProfit].every(Number.isFinite)) {
    return { role: "Giris-Cikis", approved: false, reason: "GECERSIZ_ISLEM_SEVIYELERI" };
  }
  const risk = Math.abs(input.entry - input.stopLoss);
  const reward = Math.abs(input.takeProfit - input.entry);
  const directionValid = input.side === "BUY"
    ? input.stopLoss < input.entry && input.takeProfit > input.entry
    : input.stopLoss > input.entry && input.takeProfit < input.entry;
  if (!directionValid || risk <= 0 || reward / risk < 1.8) {
    return { role: "Giris-Cikis", approved: false, reason: "RISK_ODUL_ORANI_YETERSIZ" };
  }
  return { role: "Giris-Cikis", approved: true, reason: "SEVIYELER_UYGUN", rr: +(reward / risk).toFixed(2) };
}

function checkSkeptic(input) {
  if (!input || !["BUY", "SELL"].includes(input.side) ||
      input.h1 !== input.side || input.h4 !== input.side ||
      input.d1 === (input.side === "BUY" ? "SELL" : "BUY") ||
      input.macd !== input.side || !Number.isFinite(input.volatilityShock)) {
    return { role: "Supheci", approved: false, reason: "ZAMAN_DILIMI_VEYA_MOMENTUM_ONAYI_YOK" };
  }
  if (input.volatilityShock > 2) {
    return { role: "Supheci", approved: false, reason: "ASIRI_OYNAKLIK" };
  }
  return { role: "Supheci", approved: true, reason: "TEKNIK_KONTROLLER_GECTI" };
}

function checkRisk(input) {
  if (!input || input.verified !== true ||
      ![input.tradeRiskPercent, input.dailyLossPercent, input.consecutiveLosses].every(Number.isFinite)) {
    return { role: "Risk", approved: false, reason: "RISK_VERISI_DOGRULANAMADI" };
  }
  if (input.tradeRiskPercent > 1 || input.dailyLossPercent >= 3 || input.consecutiveLosses >= 3) {
    return { role: "Risk", approved: false, reason: "RISK_LIMITI_ASILDI" };
  }
  return { role: "Risk", approved: true, reason: "RISK_LIMITLERI_ICINDE" };
}

function validateTrade(input = {}, now = Date.now()) {
  const scanner = checkScanner(input.scanner, now);
  const news = checkNews(input.news, input.side, now);
  const entryExit = checkEntryExit(input);
  const skeptic = checkSkeptic({
    ...(input.technical || {}),
    side: input.side
  });
  const risk = checkRisk(input.risk);
  const roles = [scanner, news, entryExit, skeptic, risk];
  const approved = roles.every(role => role.approved);
  return {
    approved,
    status: approved ? "APPROVED_FOR_MANUAL_REVIEW" : "BLOCKED",
    roles,
    diary: {
      timestamp: new Date(now).toISOString(),
      side: input.side || null,
      approved,
      blockedBy: roles.filter(role => !role.approved).map(role => role.role)
    },
    execution: "MANUAL_ONLY"
  };
}

module.exports = { validateTrade };
