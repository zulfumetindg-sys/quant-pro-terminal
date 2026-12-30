let latestSignal = null;
let lastSignalRequestAt = 0;
let signalRequestInFlight = false;
let signalExpiryTimer = null;
const MIN_REFRESH_MS = 60000;

const $ = id => document.getElementById(id);
const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, ch => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[ch]));
const fmt = value => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))
  ? Number(value).toFixed(2) : "—";

function setNotice(title, message, type = "") {
  const notice = $("connectionNotice");
  notice.className = "notice " + type;
  $("connectionTitle").textContent = title;
  $("connectionText").textContent = message;
}

function updateStats(signal, dataOnline) {
  const active = signal && (signal.status === "BUY" || signal.status === "SELL");
  $("activeCount").textContent = active ? "1" : "0";
  $("activeDetail").textContent = active ? "Altın için sinyal var" : "Şu an AL / SAT sinyali yok";
  $("dataStatus").textContent = dataOnline ? "DOĞRULANDI" : "DOĞRULANMADI";
  $("dataDetail").textContent = dataOnline ? "Son 1 dakikalık mum zaman damgası kontrol edildi" : "Fiyat verisinin güncelliği doğrulanamadı";
}

function renderSignal(signal) {
  const box = $("goldSignal");
  if (!signal) {
    box.innerHTML = '<p class="signal-muted">Altın sinyali henüz alınamadı.</p>';
    return;
  }

  const side = signal.status || "WAIT";
  const label = side === "BUY" ? "AL" : side === "SELL" ? "SAT" : "İŞLEM YOK";
  const trend = value => value === "BUY" ? "YUKARI" : value === "SELL" ? "AŞAĞI" : "—";

  let html = '<div class="signal-top"><span class="signal-side ' +
    (side === "BUY" ? "buy" : side === "SELL" ? "sell" : "wait") +
    '">' + label + '</span><span class="signal-muted">XAUUSD · H1 + tamamlanmış H4 · D1 yardımcı</span></div>';

  html += '<div class="signal-grid">' +
    '<div><small>Güncel fiyat</small><b>' + fmt(signal.currentPrice) + '</b></div>' +
    '<div><small>Giriş</small><b>' + fmt(signal.entry) + '</b></div>' +
    '<div><small>Stop loss</small><b>' + fmt(signal.sl) + '</b></div>' +
    '<div><small>Take profit</small><b>' + fmt(signal.tp) + '</b></div>' +
    '<div><small>Risk / getiri</small><b>' + esc(signal.riskReward || "—") + '</b></div>' +
    '<div><small>Fiyata uzaklık</small><b>' + (signal.entryDistancePercent == null ? "—" : esc(signal.entryDistancePercent) + "%") + '</b></div>' +
    '<div><small>Geçmiş kazanma oranı</small><b>' + esc(signal.historicalWinProbability || "UNAVAILABLE") + '</b></div>' +
    '<div><small>H1 / H4 trendi</small><b>' + trend(signal.h1Trend) + ' / ' + trend(signal.h4Trend) + '</b></div>' +
    '<div><small>D1 yardımcı eğilimi (AL/SAT kararını etkilemez)</small><b>' +
      (signal.d1Status === "AVAILABLE_AUXILIARY_ONLY" ? trend(signal.d1Trend) : "VERİ YOK") + '</b></div>' +
    '<div><small>Son H1 volatilite / önceki 14 H1 ortalaması</small><b>' +
      (signal.volatilityShock && signal.volatilityShock.available ? Number(signal.volatilityShock.ratio).toFixed(2) + 'x' : 'VERİ YOK') +
    '</b></div>' +
    '</div>' +
    '<p class="signal-muted">Volatilite ölçümü yalnızca tanısaldır; doğrulanmış eşik bulunmadığı için tek başına AL/SAT kararını engellemez.</p>';

  html += '<p class="signal-muted">' + esc(signal.reason === "SIGNAL_EXPIRED" ? "Sinyalin süresi doldu. Yeni tamamlanmış H1 mumu bekleniyor." : (signal.reason || signal.entryModelWarning || "Sinyal koşulları kontrol edildi.")) + '</p>' +
    '<p class="risk-note">RESEARCH_ONLY_NOT_TRADE_READY · Bu sistem emir göndermez. Bağımsız ileri test tamamlanmadığı için kazanma olasılığı üretilmez.</p>';
  html += '<p class="risk-note">H4 mumları UTC 00:00 / 04:00 / 08:00 / 12:00 / 16:00 / 20:00 sınırlarında oluşturulur. XM MT5 sunucu saatiyle H4 hizalaması doğrulanmadı; XM grafiğiyle aynı H4 trendi varsayma.</p>' +
    '<p class="risk-note">Geri testte giriş sonraki H1 açılışıyla yaklaşık modellenir; canlı sinyalin sabit varsayımsal girişi sinyal kimliğine bağlı son tamamlanmış H1 kapanışıdır. Canlı ve tarihsel giriş koşulları birebir aynı değildir.</p>';


  if (signal.signalId && signal.signalValidUntil) {
    const validUntil = new Date(signal.signalValidUntil);
    const validText = Number.isFinite(validUntil.getTime())
      ? validUntil.toLocaleString("tr-TR")
      : "DOĞRULANAMADI";
    html += '<p class="signal-muted">Sinyal kimliği: ' + esc(signal.signalId) +
      ' · Geçerlilik bitişi: ' + esc(validText) +
      ' · Aynı H1 mumunda yeni sinyal değildir.</p>';
  }

  box.innerHTML = html;
}

function scheduleSignalExpiry(signal) {
  if (signalExpiryTimer) clearTimeout(signalExpiryTimer);
  signalExpiryTimer = null;
  if (!signal || (signal.status !== "BUY" && signal.status !== "SELL")) return;
  const expiry = Date.parse(signal.signalValidUntil || "");
  if (!Number.isFinite(expiry)) return;
  const expireNow = () => {
    if (!latestSignal || latestSignal.signalId !== signal.signalId ||
        (latestSignal.status !== "BUY" && latestSignal.status !== "SELL")) return;
    latestSignal = {
      ...latestSignal,
      status: "WAIT",
      reason: "SIGNAL_EXPIRED",
      entry: null,
      sl: null,
      tp: null,
      riskReward: null
    };
    renderSignal(latestSignal);
    updateStats(latestSignal, false);
    setNotice("Sinyalin süresi doldu", "Eski AL/SAT sinyali artık aktif değil. Yeni tamamlanmış H1 mumu ve güncel veri bekleniyor.", "bad");
  };
  const remaining = expiry - Date.now();
  if (remaining <= 0) {
    expireNow();
    return;
  }
  signalExpiryTimer = setTimeout(expireNow, remaining);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error && error.name === "AbortError") {
      throw new Error("İstek zaman aşımına uğradı (" + Math.round(timeoutMs / 1000) + " sn). API yanıt vermedi.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

// Keep the timeout active until the response body has been fully read.
async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const payload = await response.json();
    return { response, payload };
  } catch (error) {
    if (error && error.name === "AbortError") {
      throw new Error("İstek zaman aşımına uğradı (" + Math.round(timeoutMs / 1000) + " sn). API yanıt vermedi.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}


const SIGNAL_NOTIFICATION_KEY = "quantProLastNotifiedSignalV1";
let backgroundPushEnabled = false;
function setSignalNotificationStatus(message, bad = false) {
  const status = $("signalNotificationStatus");
  if (!status) return;
  status.textContent = message;
  status.className = "journal-status" + (bad ? " bad" : " ok");
}
function decodeVapidKey(value) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, char => char.charCodeAt(0));
}
async function enableSignalNotifications() {
  if (!("Notification" in window)) {
    setSignalNotificationStatus("Bu tarayıcı bildirimleri desteklemiyor.", true);
    return;
  }
  if (!("serviceWorker" in navigator)) {
    setSignalNotificationStatus("Bildirim için servis çalışanı desteklenmiyor. Android Chrome üzerinden tekrar dene.", true);
    return;
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      setSignalNotificationStatus(permission === "denied"
        ? "Bildirim izni reddedildi. Telefonun site izinlerinden açabilirsin."
        : "Bildirim izni verilmedi.", true);
      return;
    }
    const registration = await navigator.serviceWorker.ready;
    if (latestSignal && (latestSignal.status === "BUY" || latestSignal.status === "SELL") && latestSignal.signalId) {
      localStorage.setItem(SIGNAL_NOTIFICATION_KEY, latestSignal.signalId);
    }

    let config = null;
    try {
      const response = await fetchWithTimeout("/api/push-config", { cache: "no-store" }, 10000);
      config = await response.json();
    } catch (_) {}

    if (config && config.ok && config.enabled && config.publicKey && registration.pushManager) {
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidKey(config.publicKey)
        });
      }
      const saved = await fetchWithTimeout("/api/push-subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription)
      }, 15000);
      const result = await saved.json();
      if (!saved.ok || !result.ok) throw new Error(result.error || "PUSH_SUBSCRIPTION_SAVE_FAILED");
      backgroundPushEnabled = true;
      $("signalNotificationBtn").textContent = "Arka plan bildirimleri açık";
      setSignalNotificationStatus("Arka plan bildirimi etkin. Yeni ve doğrulanmış XAUUSD AL/SAT sinyali, uygulama kapalıyken de gönderilebilir. Bildirim geldiğinde fiyatı yeniden doğrula.");
      return;
    }

    backgroundPushEnabled = false;
    $("signalNotificationBtn").textContent = "Bildirimler açık";
    setSignalNotificationStatus("Tarayıcı bildirimi açık. Arka plan Web Push sunucu ayarları henüz tamamlanmadığı için bildirim yalnızca uygulama açıkken ve veriyi yenilediğinde çalışır.");
  } catch (error) {
    setSignalNotificationStatus("Bildirim kurulamadı: " + error.message, true);
  }
}
async function notifyNewSignal(signal) {
  if (!signal || backgroundPushEnabled || !("Notification" in window) || Notification.permission !== "granted" ||
      !("serviceWorker" in navigator) || !window.QuantSignalNotifications) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    // Do not infer server-side delivery from a local browser subscription alone.
    // If background configuration is unavailable, retain foreground alerts.
    const previousId = localStorage.getItem(SIGNAL_NOTIFICATION_KEY);
    const decision = window.QuantSignalNotifications.evaluate(signal, previousId, Date.now());
    if (!decision.notify) {
      if (decision.nextId) localStorage.setItem(SIGNAL_NOTIFICATION_KEY, decision.nextId);
      return;
    }
    const sideLabel = signal.status === "BUY" ? "AL" : "SAT";
    await registration.showNotification("QUANT PRO · XAUUSD " + sideLabel, {
      body: "Yeni H1 + tamamlanmış H4 sinyali. Giriş: " + (signal.entry ?? "—") +
        " · SL: " + (signal.sl ?? "—") + " · TP: " + (signal.tp ?? "—"),
      tag: "quant-pro-" + signal.signalId,
      renotify: false,
      data: { url: "./" }
    });
    localStorage.setItem(SIGNAL_NOTIFICATION_KEY, decision.nextId);
    setSignalNotificationStatus("Yeni " + sideLabel + " sinyali için bildirim gönderildi. Fiyat ve koşulları panelden yeniden doğrula.");
  } catch (error) {
    setSignalNotificationStatus("Sinyal bildirimi gönderilemedi: " + error.message, true);
  }
}


const SIGNAL_HISTORY_STORAGE_KEY = "quantProSignalHistoryV1";
let signalHistory = [];

function readLocalSignalHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem(SIGNAL_HISTORY_STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter(item => item && typeof item.signalId === "string") : [];
  } catch (_) {
    return [];
  }
}

function saveLocalSignalHistory(record) {
  const existing = readLocalSignalHistory();
  if (!existing.some(item => item.signalId === record.signalId)) existing.unshift(record);
  const limited = existing.slice(0, 100);
  try { localStorage.setItem(SIGNAL_HISTORY_STORAGE_KEY, JSON.stringify(limited)); } catch (_) {}
  signalHistory = limited;
  renderSignalHistory();
}

function telegramStatusLabel(status) {
  if (status === "SENT") return "Telegram gönderildi";
  if (status === "FAILED") return "Telegram gönderilemedi";
  if (status === "SENDING") return "Telegram gönderiliyor";
  if (status === "NOT_CONFIGURED") return "Telegram ayarı bekleniyor";
  if (status === "NOT_CONFIRMED") return "Sunucu sinyali doğrulamadı";
  return "Kayıtlı";
}

function renderSignalHistory() {
  const list = $("signalHistoryList");
  if (!list) return;
  if (!signalHistory.length) {
    list.innerHTML = '<p class="signal-muted">Henüz AL/SAT sinyali kaydedilmedi. İlk geçerli sinyal burada görünecek.</p>';
    return;
  }
  list.innerHTML = signalHistory.slice(0, 20).map(record => {
    const side = record.side === "BUY" ? "AL" : "SAT";
    const dateValue = record.signalCandleClosedAt || record.createdAt;
    const date = new Date(dateValue || "");
    const dateLabel = Number.isFinite(date.getTime()) ? date.toLocaleString("tr-TR") : "Tarih bilinmiyor";
    return '<article class="signal-history-row">' +
      '<div class="signal-history-head"><b class="' + (record.side === "BUY" ? "history-buy" : "history-sell") + '">' + side + ' · XAUUSD</b>' +
      '<small>' + esc(dateLabel) + '</small></div>' +
      '<div class="signal-history-levels"><span>Giriş <b>' + fmt(record.entry) + '</b></span>' +
      '<span>SL <b>' + fmt(record.sl) + '</b></span><span>TP <b>' + fmt(record.tp) + '</b></span></div>' +
      '<div class="signal-history-status">' + esc(telegramStatusLabel(record.telegramStatus)) + '</div>' +
      '</article>';
  }).join("");
}

async function loadSignalHistory() {
  signalHistory = readLocalSignalHistory();
  renderSignalHistory();
  const status = $("telegramStatus");
  try {
    const response = await fetchWithTimeout("/api/signal-events", { cache: "no-store" }, 12000);
    const payload = await response.json();
    if (!response.ok || !payload.ok) throw new Error(payload.error || "HISTORY_UNAVAILABLE");
    if (payload.storageReady && Array.isArray(payload.records)) {
      const combined = new Map();
      for (const record of signalHistory) combined.set(record.signalId, record);
      for (const record of payload.records) combined.set(record.signalId, record);
      signalHistory = [...combined.values()].sort((a, b) =>
        Date.parse(b.signalCandleClosedAt || b.createdAt || 0) -
        Date.parse(a.signalCandleClosedAt || a.createdAt || 0)
      ).slice(0, 100);
      try { localStorage.setItem(SIGNAL_HISTORY_STORAGE_KEY, JSON.stringify(signalHistory)); } catch (_) {}
      renderSignalHistory();
    }
    if (status) {
      status.textContent = payload.telegramConfigured
        ? (payload.storageReady
          ? "Telegram bot ayarları algılandı · Sinyal geçmişi sunucuda saklanıyor."
          : "Telegram bot ayarı algılandı · Bulut arşivi için KV bağlantısı gerekli.")
        : (payload.storageReady
          ? "Sinyal geçmişi sunucuda saklanıyor · Telegram bot ayarı henüz yapılmadı."
          : "Telegram henüz bağlanmadı · Geçmiş şimdilik bu cihazda saklanıyor.");
      status.className = "journal-status " + (payload.telegramConfigured && payload.storageReady ? "ok" : "bad");
    }
  } catch (_) {
    if (status) {
      status.textContent = "Sunucu arşivine ulaşılamadı. Geçmiş bu cihazda saklanıyor; Telegram için Vercel ayarları gerekli.";
      status.className = "journal-status bad";
    }
  }
}

async function recordSignalEvent(signal) {
  if (!signal || (signal.status !== "BUY" && signal.status !== "SELL") || !signal.signalId) return;
  const localRecord = {
    signalId: signal.signalId,
    market: "XAUUSD",
    side: signal.status,
    createdAt: new Date().toISOString(),
    signalCandleClosedAt: signal.signalCandleClosedAt || null,
    signalValidUntil: signal.signalValidUntil || null,
    currentPrice: Number(signal.currentPrice),
    entry: Number(signal.entry),
    sl: Number(signal.sl),
    tp: Number(signal.tp),
    riskReward: signal.riskReward || "—",
    telegramStatus: "PENDING"
  };
  saveLocalSignalHistory(localRecord);

  try {
    const result = await fetchJsonWithTimeout("/api/signal-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      cache: "no-store"
    }, 20000);
    const payload = result.payload;
    if (!result.response.ok || !payload.ok) throw new Error(payload.error || "SIGNAL_EVENT_SAVE_FAILED");
    const localStatus = payload.telegramStatus ||
      (payload.status === "NO_VALID_SIGNAL" ? "NOT_CONFIRMED" : null);
    if (localStatus) {
      const saved = readLocalSignalHistory().map(item => item.signalId === signal.signalId
        ? { ...item, telegramStatus: localStatus } : item);
      try { localStorage.setItem(SIGNAL_HISTORY_STORAGE_KEY, JSON.stringify(saved)); } catch (_) {}
      signalHistory = saved;
      renderSignalHistory();
    }
    await loadSignalHistory();
  } catch (_) {
    const status = $("telegramStatus");
    if (status) {
      status.textContent = "Sinyal bu cihazda saklandı; Telegram/sunucu kaydı için Vercel ayarlarını kontrol et.";
      status.className = "journal-status bad";
    }
  }
}

async function loadSignal(force = false) {
  if (signalRequestInFlight) return;
  const now = Date.now();
  const remaining = MIN_REFRESH_MS - (now - lastSignalRequestAt);
  if (!force && lastSignalRequestAt && remaining > 0) {
    const seconds = Math.ceil(remaining / 1000);
    setNotice("API kotası koruma modu", "Yeni veri isteği için " + seconds + " saniye bekle. Aynı dakika içinde tekrarlanan API çağrıları engelleniyor.", "ok");
    return;
  }

  signalRequestInFlight = true;
  const button = $("refreshBtn");
  button.disabled = true;
  button.textContent = "Altın verisi alınıyor…";
  lastSignalRequestAt = now;

  try {
    const { response, payload } = await fetchJsonWithTimeout("/api/signal-engine", { cache: "no-store" }, 30000);
    if (!response.ok || !payload.ok) {
      throw new Error(payload.message || payload.error || "Altın verisi alınamadı.");
    }

    const quotePrice = Number(payload.quote && payload.quote.price);
    const online = !!(payload.quote && payload.quote.status === "ok" &&
      Number.isFinite(quotePrice) && quotePrice > 0);
    const candidate = payload.signal && typeof payload.signal === "object"
      ? payload.signal : null;
    const activeCandidate = candidate &&
      (candidate.status === "BUY" || candidate.status === "SELL");
    const expiry = candidate ? Date.parse(candidate.signalValidUntil || "") : NaN;
    const pricesValid = candidate &&
      [candidate.currentPrice, candidate.entry, candidate.sl, candidate.tp]
        .every(value => value !== null && value !== "" && Number.isFinite(Number(value)) && Number(value) > 0);
    const quoteMatches = candidate && Number.isFinite(Number(candidate.currentPrice)) &&
      Math.abs(Number(candidate.currentPrice) - quotePrice) < 0.000001;
    const geometryValid = candidate && (candidate.status === "BUY"
      ? Number(candidate.sl) < Number(candidate.entry) && Number(candidate.tp) > Number(candidate.entry)
      : Number(candidate.sl) > Number(candidate.entry) && Number(candidate.tp) < Number(candidate.entry));
    const activeValid = !activeCandidate || (
      online && pricesValid && quoteMatches && geometryValid &&
      typeof candidate.signalId === "string" && candidate.signalId.length > 0 &&
      Number.isFinite(expiry) && expiry > Date.now()
    );
    latestSignal = activeValid ? candidate : (candidate ? {
      ...candidate,
      status: "WAIT",
      reason: !online ? "QUOTE_UNVERIFIED" :
        (!Number.isFinite(expiry) || expiry <= Date.now() ? "SIGNAL_EXPIRED" : "INVALID_SIGNAL_PAYLOAD"),
      entry: null,
      sl: null,
      tp: null,
      riskReward: null
    } : null);
    if (activeValid) {
      notifyNewSignal(latestSignal);
      recordSignalEvent(latestSignal);
    }
    renderSignal(latestSignal);
    scheduleSignalExpiry(latestSignal);
    renderManualJournal();
    updateStats(latestSignal, online);

    $("signalMeta").textContent =
      "Son kontrol: " + (payload.generatedAt || "—") +
      " · " + (payload.candleCount ?? "—") + " tamamlanmış H1 mum" +
      " · " + (payload.completedH4Count ?? "—") + " tamamlanmış H4 mum";

    if (online) {
      setNotice("Son 1 dakikalık veri zaman damgası kontrol edildi", "Twelve Data quote yanıtındaki son 1 dakikalık mumun zaman damgası " + (payload.quote.ageSeconds ?? "—") + " saniye önce. Fiyat alanı mumun close değeridir; gerçek tick veya işlem yapılabilir bid/ask değildir. Spread, kayma ve komisyon doğrulanmamıştır.", "ok");
    } else {
      setNotice("Fiyat güncelliği doğrulanamadı", "Zaman damgası eksik veya 180 saniyeden eski. Güvenlik gereği AL/SAT sinyali üretilmedi.", "bad");
    }
  } catch (error) {
    updateStats(null, false);
    $("goldSignal").innerHTML = '<p class="signal-error">' + esc(error.message) + '</p>';
    $("signalMeta").textContent = "Veri alınamadı";
    setNotice("Veri sağlayıcı yanıt vermedi", error.message + " API kotası açılana kadar tekrar tekrar yenileme yapma.", "bad");
  } finally {
    signalRequestInFlight = false;
    button.disabled = false;
    button.textContent = "Altın verisini yenile";
  }
}

function loadFreeAnalysis() {
  const output = $("aiAnalysisResults");
  if (!latestSignal) {
    output.textContent = "Önce XAUUSD teknik verisinin yüklenmesini bekle.";
    return;
  }

  const s = latestSignal;
  const side = s.status || "WAIT";
  const trend = value => value === "BUY" ? "Yukarı" : value === "SELL" ? "Aşağı" : "Belirsiz";
  const reasonText = {
    LIVE_QUOTE_UNAVAILABLE: "Canlı fiyat doğrulanamadı. Güvenilir fiyat olmadan sinyal üretilemez.",
    INSUFFICIENT_H1_H4_DATA: "Tamamlanmış H1/H4 mum sayısı yetersiz.",
    H1_H4_NOT_ALIGNED: "H1 ve H4 yönleri aynı değil. Zaman dilimleri uyuşmadığı için işlem açılmıyor.",
    MACD_HISTOGRAM_NOT_CONFIRMED: "MACD histogramı seçilen yönü doğrulamıyor.",
    ENTRY_TOO_FAR_FROM_PRICE: "Güncel fiyat, son tamamlanmış H1 kapanışından izin verilen %0,10 sınırından fazla uzaklaştı. Fiyat kovalanmadı; yeni H1 koşulu bekleniyor.",
    ATR_UNAVAILABLE: "ATR verisi hesaplanamadı; zarar durdur ve hedef güvenilir biçimde belirlenemiyor."
  };

  const lines = [];
  lines.push("ÜCRETSİZ KURAL TABANLI TEKNİK AÇIKLAMA");
  lines.push("Karar: " + (side === "BUY" ? "AL" : side === "SELL" ? "SAT" : "İŞLEM YOK"));
  lines.push("H1 trendi: " + trend(s.h1Trend) + " · H4 trendi: " + trend(s.h4Trend));
  const shock = s.volatilityShock;
  lines.push("Son H1 volatilite oranı: " +
    (shock && shock.available ? shock.ratio + "x / önceki " + shock.baselinePeriod + " H1 ortalaması" : "hesaplanamadı") +
    " · tanısal, işlem engeli değil.");

  if (side === "BUY" || side === "SELL") {
    lines.push("Trend uyumu: H1 ve H4 aynı yönde; motorun yön filtresi olumlu.");
    if (Number.isFinite(Number(s.macdHistogram))) {
      lines.push("MACD histogramı: " + s.macdHistogram + " · yön filtresi sinyal tarafını destekliyor.");
    } else {
      lines.push("MACD histogramı: veri yok.");
    }
    lines.push("ATR(14): " + (s.atr == null ? "veri yok" : s.atr) + " · stop mesafesi volatiliteye göre hesaplandı.");
    lines.push("Risk/getiri: " + (s.riskReward || "hesaplanamadı") + " (spread/kayma/komisyon öncesi) · son tamamlanmış H1 kapanışına mesafe: " +
      (s.entryDistancePercent == null ? "bilinmiyor" : s.entryDistancePercent + "%") + ".");
    lines.push("Giriş: " + (s.entry ?? "—") + " · SL: " + (s.sl ?? "—") + " · TP: " + (s.tp ?? "—"));
  } else {
    lines.push("İşlem açılmama nedeni: " + (reasonText[s.reason] || s.reason || "Gerekli koşullar birlikte oluşmadı."));
    if (s.entryDistancePercent != null) lines.push("Güncel fiyatın son tamamlanmış H1 kapanışına mesafesi: " + s.entryDistancePercent + "% (izin verilen üst sınır %0,10).");
    if (s.macdHistogram != null) lines.push("MACD histogramı: " + s.macdHistogram + ".");
  }

  lines.push("Geçmiş kazanma oranı: " + (s.historicalWinProbability || "UNAVAILABLE") + " · doğrulanmamış oran üretilmez.");
  lines.push("Bu açıklama sabit teknik kurallardan oluşturulur; yapay zekâ değildir, harici servise bağlanmaz ve ücretsizdir.");
  lines.push("RESEARCH_ONLY_NOT_TRADE_READY · Emir göndermez ve işlem kararını değiştirmez.");
  output.textContent = lines.join("\n");
}
let lastBacktestRequestAt = 0;
const MIN_BACKTEST_REQUEST_MS = 5 * 60 * 1000;
function allowBacktestRequest(output) {
  const now = Date.now();
  const remaining = MIN_BACKTEST_REQUEST_MS - (now - lastBacktestRequestAt);
  if (lastBacktestRequestAt && remaining > 0) {
    output.textContent = "API kotası koruma modu: yeni tarihsel/ileri test isteği için " +
      Math.ceil(remaining / 60000) + " dakika bekle. Bu testler 5.000 mumluk ek veri isteği yapar.";
    return false;
  }
  lastBacktestRequestAt = now;
  return true;
}

async function loadBacktest() {
  const button = $("backtestBtn");
  const output = $("backtestResults");
  if (!allowBacktestRequest(output)) return;
  button.disabled = true;
  button.textContent = "Geri test çalışıyor…";
  output.textContent = "Tarihsel altın mumları analiz ediliyor…";
  try {
    const response = await fetchWithTimeout("/api/backtest", { cache: "no-store" }, 60000);
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      throw new Error(payload.message || payload.error || "Geri test başarısız.");
    }
    const periods = Array.isArray(payload.results) ? payload.results : [];
    if (!periods.length) throw new Error("API geçerli dönem sonucu döndürmedi.");
    const rows = periods.map(period => {
      const metrics = period && period.metrics && typeof period.metrics === "object"
        ? period.metrics : null;
      const label = esc(period && period.period || "Dönem bilinmiyor");
      const slippage = esc(period && period.slippagePerSideUSD);
      if (!metrics) {
        const warmupMissing = period && period.periodStatus === "PERIOD_WARMUP_INCOMPLETE";
        const detail = warmupMissing
          ? '<span>H1 geçmişi: ' + esc(period.warmupAvailable && period.warmupAvailable.completedH1) + '/400</span>' +
            '<span>H4 geçmişi: ' + esc(period.warmupAvailable && period.warmupAvailable.completedH4) + '/100</span>' +
            '<span>Gösterge ısınma verisi yetersiz</span>'
          : '<span>Veri sürekliliği veya dönem doğrulaması başarısız</span>' +
            '<span>İzin verilen en uzun boşluk: ' + esc(period && period.maximumAllowedGapHours || 72) + ' saat</span>' +
            '<span>' + esc(period && period.warning || "Eksik veri nedeniyle performans hesaplanmadı.") + '</span>';
        return '<div class="backtest-row"><b>' + label + ' · Kayma/yan: ' + slippage + '</b>' +
          '<span>Performans: HESAPLANMADI</span>' + detail + '</div>';
      }
      return '<div class="backtest-row"><b>' + label + ' · Kayma/yan: ' + slippage + '</b>' +
        '<span>İşlem: ' + esc(metrics.tradeCount) + '</span>' +
        '<span>WR: ' + (metrics.winRatePercent == null ? "—" : esc(metrics.winRatePercent) + "%") + '</span>' +
        '<span>PF: ' + esc(metrics.profitFactor) + '</span>' +
        '<span>Net: ' + esc(metrics.netProfitR) + 'R</span>' +
        '<span>DD: ' + esc(metrics.maxDrawdownR) + 'R</span>' +
        '<span>' + (metrics.insufficientSample ? "Örneklem yetersiz" : "30+ işlem") + '</span>' +
        '<span>' + (period.periodComplete ? "Dönem tamamlandı" : "Dönem sürüyor · açık işlem sayılmadı") + '</span></div>';
    });
    output.innerHTML =
      '<p>Motor: ' + esc(payload.engine) + ' · Mum: ' + esc(payload.candleCount) +
      ' · Spread: ' + esc(payload.costModel && payload.costModel.spreadUSD) +
      ' · Kayma: işlem başına yön bazında $0.10 / $0.20 senaryoları</p>' +
      rows.join("") +
      '<p class="risk-note">Tüm altı maliyet/dönem kombinasyonu gösterilir. OHLC simülasyonudur; canlı kazanma olasılığı değildir. Gerçek bid/ask, spread, komisyon ve kayma doğrulanmamıştır. Tamamlanmamış dönemde açık işlemler sonuçlara dahil edilmez.</p>';
  } catch (error) {
    output.textContent = "Geri test alınamadı: " + error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Tarihsel geri testi çalıştır";
  }
}
async function loadForwardTest() {
  const button = $("forwardTestBtn");
  const output = $("forwardTestResults");
  if (!allowBacktestRequest(output)) return;
  button.disabled = true;
  button.textContent = "İleri test kontrol ediliyor…";
  output.textContent = "Sabit başlangıç tarihinden sonraki tamamlanmış H1 mumları analiz ediliyor…";
  try {
    const response = await fetchWithTimeout("/api/backtest?mode=forward", { cache: "no-store" }, 60000);
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      const reasons = {
        FORWARD_TEST_DATA_GAP: "İleri test döneminde 72 saati aşan veri boşluğu veya 72 saatten eski son mum var. Performans hesaplanmadı.",
        FORWARD_TEST_WARMUP_INCOMPLETE: "İleri test başlangıcından önce gereken H1/H4 geçmişi artık mevcut değil. Güvenilir sonuç üretilemedi."
      };
      throw new Error(reasons[payload.error] || payload.message || payload.error || "İleri test başarısız.");
    }
    if (!Array.isArray(payload.results) || !payload.results.length) {
      throw new Error("İleri test API'si geçerli sonuç döndürmedi.");
    }
    const archive = window.QuantForwardArchive
      ? window.QuantForwardArchive.capture(payload, window.localStorage)
      : { ok: false, error: "ARCHIVE_HELPER_UNAVAILABLE" };
    const archiveHtml = archive.ok
      ? '<div class="backtest-row"><b>Cihazda ileri gözlem arşivi</b>' +
        '<span>İzleme başlangıcı: ' + esc(new Date(archive.trackingStartedAt).toLocaleString("tr-TR")) + '</span>' +
        '<span>Yeni kaydedilen kapanmış kayıt: ' + esc(archive.added) + ' · Toplam kayıt: ' + esc(archive.recordCount) + '</span>' +
        archive.summaries.map(x => '<span>Kayma/yan ' + esc(x.slippagePerSideUSD) + ' · İşlem: ' + esc(x.tradeCount) +
          ' · Kazanç/kayıp: ' + esc(x.wins) + '/' + esc(x.losses) +
          ' · PF: ' + esc(x.profitFactor) + ' · Net: ' + esc(x.netR) + 'R · DD: ' + esc(x.maxDrawdownR) + 'R · Ort: ' + esc(x.averageR) + 'R · ' +
          (x.winRatePercent == null ? 'Örneklem yetersiz' : 'Gözlenen WR: ' + esc(x.winRatePercent) + '%') +
          '</span>').join("") +
        '<span>Değişen eski kayıt: ' + esc(archive.conflictCount) + ' · İlk kayıt korunur</span>' +
        (archive.started ? '<span>İlk arşiv oluşturuldu. Bu andan önceki sinyaller arşive alınmadı.</span>' : '') +
        '</div>'
      : '<div class="backtest-row"><b>İleri gözlem arşivi kaydedilemedi</b><span>' + esc(archive.error) + '</span></div>';
    const rows = payload.results.map(item => {
      const m = item && item.closedTradeMetrics && typeof item.closedTradeMetrics === "object"
        ? item.closedTradeMetrics : null;
      if (!m) return '<div class="backtest-row"><b>Kayma/yan: ' + esc(item && item.slippagePerSideUSD) +
        '</b><span>Performans: HESAPLANMADI</span></div>';
      const open = item.openTrade
        ? '<span>Açık pozisyon: ' + esc(item.openTrade.side) + ' · ' +
          esc(item.openTrade.unrealizedR) + 'R (gerçekleşmiş sonuca dahil değil)</span>'
        : '<span>Açık pozisyon yok</span>';
      const closedDetails = Array.isArray(item.lastClosedTrades) && item.lastClosedTrades.length
        ? '<div class="forward-trade-details"><b>Son kapanan işlemler</b>' +
          item.lastClosedTrades.map(trade => {
            const signalAt = new Date(trade.signalTime);
            const exitAt = new Date(trade.exitTime);
            return '<div class="journal-row"><b>' + esc(trade.side) + ' · ' + esc(trade.netR) + 'R</b>' +
              '<span>Sinyal: ' + (Number.isFinite(signalAt.getTime()) ? esc(signalAt.toLocaleString("tr-TR")) : "—") + '</span>' +
              '<span>Giriş: ' + esc(trade.entry) + ' · SL: ' + esc(trade.stopLoss) + ' · TP: ' + esc(trade.takeProfit) + '</span>' +
              '<span>Çıkış: ' + esc(trade.exit) + ' · ' + (Number.isFinite(exitAt.getTime()) ? esc(exitAt.toLocaleString("tr-TR")) : "—") + '</span>' +
              '<span>Çıkış nedeni: ' + esc(trade.exitReason) + '</span></div>';
          }).join("") + '</div>'
        : '<span>Henüz kapanmış işlem detayı yok.</span>';
      return '<div class="backtest-row"><b>İleri test · Kayma/yan: ' + esc(item.slippagePerSideUSD) + '</b>' +
        '<span>Kapanan işlem: ' + esc(m.tradeCount) + '</span>' +
        '<span>WR: ' + (m.winRatePercent == null ? "—" : esc(m.winRatePercent) + "%") + '</span>' +
        '<span>PF: ' + esc(m.profitFactor) + '</span>' +
        '<span>Net: ' + esc(m.netProfitR) + 'R</span>' +
        '<span>DD: ' + esc(m.maxDrawdownR) + 'R</span>' + open +
        '<span>İşlem bütünlüğü: ' + (item.integrity && item.integrity.valid ? 'DOĞRULANDI · ' + esc(item.integrity.uniqueSignalCount) + ' benzersiz sinyal' : 'DOĞRULANMADI') + '</span>' +
        '<span>' + (item.status === "FORWARD_SAMPLE_30_REACHED" ? "30 kapanmış işlem eşiği görüldü; doğrulama sürüyor" : "30 kapanmış işlem için veri toplanıyor") + '</span>' + closedDetails + '</div>';
    });
    output.innerHTML =
      '<p>Motor: ' + esc(payload.engine) + ' · Sabit başlangıç: ' + esc(payload.startTime) +
      ' · İleri dönem H1 mum: ' + esc(payload.forwardCandleCount) + '</p>' +
      rows.join("") +
      archiveHtml +
      '<p class="risk-note">Sabit başlangıçlı simülasyon her istekte yeniden hesaplanır. Ayrı cihaz-içi arşiv yalnızca ilk izleme başlangıcından sonra oluşan ve kapanan sinyalleri ilk gözlem değeriyle saklar; eski geçmiş işlemleri içeri almaz. Arşiv bu tarayıcıda kalır, sunucuya aktarılmaz ve tarayıcı verileri silinirse kaybolabilir. 30 işlem asgari örneklem eşiğidir; canlı kazanma olasılığı değildir. Gerçek XM spread, komisyon ve kayma doğrulanmamıştır.</p>';
  } catch (error) {
    output.textContent = "İleri test alınamadı: " + error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Sabit başlangıçlı ileri testi kontrol et";
  }
}
const JOURNAL_STORAGE_KEY = "quantProManualJournalV1";
let journalState = { trades: [], activeTradeId: "" };
try {
  const saved = JSON.parse(localStorage.getItem(JOURNAL_STORAGE_KEY) || "null");
  if (saved && Array.isArray(saved.trades) && typeof saved.activeTradeId === "string") journalState = saved;
} catch (_) {}
function saveJournal() {
  try {
    localStorage.setItem(JOURNAL_STORAGE_KEY, JSON.stringify(journalState));
    $("journalStatus").textContent = "Bu cihazın tarayıcısına kaydedildi · " + journalState.trades.length + " kayıt.";
    $("journalStatus").className = "journal-status ok";
  } catch (_) {
    $("journalStatus").textContent = "Tarayıcı kaydı başarısız. Depolama alanını kontrol et.";
    $("journalStatus").className = "journal-status bad";
  }
}
function renderManualJournal() {
  const active = journalState.trades.find(x => x.tradeId === journalState.activeTradeId && x.status === "OPEN");
  $("journalOpenBtn").disabled = !!active;
  $("journalCloseBtn").disabled = !active;
  $("journalActive").innerHTML = active
    ? '<h3>Açık manuel işlem</h3><div class="journal-row"><b>' + esc(active.side) + ' · XAUUSD</b><span>Giriş: ' + fmt(active.fillPrice) + '</span><span>SL: ' + fmt(active.stopLoss) + '</span><span>TP: ' + fmt(active.takeProfit) + '</span><span>Açılış: ' + esc(active.openedAt) + '</span></div>'
    : '<h3>Açık manuel işlem yok</h3><p>Gerçek MT5 işlemini elle kaydedebilirsin.</p>';
  const history = [...journalState.trades].reverse();
  $("journalHistory").innerHTML = '<h3>İşlem geçmişi (' + history.length + ')</h3>' +
    (history.length ? history.slice(0, 50).map(t =>
      '<div class="journal-row"><b>' + esc(t.side) + ' · ' + esc(t.status) + '</b>' +
      '<span>Giriş: ' + fmt(t.fillPrice) + '</span><span>SL: ' + fmt(t.stopLoss) + '</span>' +
      '<span>TP: ' + fmt(t.takeProfit) + '</span><span>Çıkış: ' + (t.exitPrice == null ? "—" : fmt(t.exitPrice)) + '</span>' +
      '<span>Sonuç: ' + (t.realizedR == null ? "Açık" : esc(t.realizedR) + "R") + '</span></div>'
    ).join("") : '<p>Henüz kayıt yok.</p>');
}
function recordManualOpen() {
  if (journalState.activeTradeId) return;
  const side = $("journalSide").value;
  const fillPrice = Number($("journalFillPrice").value);
  const stopLoss = Number($("journalStopLoss").value);
  const takeProfit = Number($("journalTakeProfit").value);
  if (![fillPrice, stopLoss, takeProfit].every(Number.isFinite) || [fillPrice, stopLoss, takeProfit].some(x => x <= 0)) {
    $("journalStatus").textContent = "Giriş, SL ve TP fiyatlarını doğru gir.";
    $("journalStatus").className = "journal-status bad"; return;
  }
  if (side !== "BUY" && side !== "SELL") {
    $("journalStatus").textContent = "İşlem yönü AL veya SAT olmalı.";
    $("journalStatus").className = "journal-status bad";
    return;
  }
  const geometry = side === "BUY"
    ? stopLoss < fillPrice && takeProfit > fillPrice
    : stopLoss > fillPrice && takeProfit < fillPrice;
  const rr = Math.abs(takeProfit - fillPrice) / Math.abs(fillPrice - stopLoss);
  if (!geometry || !Number.isFinite(rr) || rr < 1.8) {
    $("journalStatus").textContent = "Fiyat yönü hatalı veya brüt R:R 1:1,8 altında. Kayıt yapılmadı.";
    $("journalStatus").className = "journal-status bad"; return;
  }
  const trade = {
    tradeId: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)),
    symbol: "XAUUSD", side, fillPrice, stopLoss, takeProfit, plannedRR: +rr.toFixed(3),
    openedAt: new Date().toISOString(), status: "OPEN", costs: "NOT_INCLUDED"
  };
  journalState.trades.push(trade);
  journalState.activeTradeId = trade.tradeId;
  $("journalFillPrice").value = $("journalStopLoss").value = $("journalTakeProfit").value = "";
  saveJournal(); renderManualJournal();
}
function recordManualClose() {
  const trade = journalState.trades.find(x => x.tradeId === journalState.activeTradeId && x.status === "OPEN");
  const exitPrice = Number($("journalExitPrice").value);
  if (!trade || !Number.isFinite(exitPrice) || exitPrice <= 0) {
    $("journalStatus").textContent = "Açık işlem ve geçerli çıkış fiyatı gerekli.";
    $("journalStatus").className = "journal-status bad"; return;
  }
  const risk = Math.abs(trade.fillPrice - trade.stopLoss);
  const pnl = trade.side === "BUY" ? exitPrice - trade.fillPrice : trade.fillPrice - exitPrice;
  trade.exitPrice = exitPrice;
  trade.closedAt = new Date().toISOString();
  trade.realizedR = risk > 0 ? +(pnl / risk).toFixed(4) : null;
  trade.status = "CLOSED";
  journalState.activeTradeId = "";
  $("journalExitPrice").value = "";
  saveJournal(); renderManualJournal();
}
function exportJournal() {
  const blob = new Blob([JSON.stringify(journalState, null, 2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = "quant-pro-islem-gunlugu.json"; a.click();
  URL.revokeObjectURL(url);
}
function importJournal(event) {
  const file = event.target.files && event.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result));
      if (!data || !Array.isArray(data.trades) || typeof data.activeTradeId !== "string" ||
          data.trades.length > 500 || (data.activeTradeId && !data.trades.some(t => t.tradeId === data.activeTradeId && t.status === "OPEN"))) throw new Error();
      journalState = data; saveJournal(); renderManualJournal();
    } catch (_) {
      $("journalStatus").textContent = "Yedek dosyası geçersiz; mevcut kayıtlar korunuyor.";
      $("journalStatus").className = "journal-status bad";
    }
    event.target.value = "";
  };
  reader.readAsText(file);
}
$("journalOpenBtn").addEventListener("click", recordManualOpen);
$("journalCloseBtn").addEventListener("click", recordManualClose);
$("journalExportBtn").addEventListener("click", exportJournal);
$("journalImportFile").addEventListener("change", importJournal);
renderManualJournal();
$("journalStatus").textContent = "Veritabanı gerekmiyor · kayıtlar bu cihazın tarayıcısında tutulur.";

$("refreshBtn").addEventListener("click", () => loadSignal());
$("signalNotificationBtn").addEventListener("click", enableSignalNotifications);
$("backtestBtn").addEventListener("click", loadBacktest);
function exportForwardArchive() {
  const data = window.QuantForwardArchive && window.QuantForwardArchive.exportBackup(window.localStorage);
  if (!data) { $("forwardArchiveStatus").textContent = "Henüz ileri test arşivi yok."; return; }
  const blob = new Blob([data], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = "quant-pro-ileri-test-yedegi.json"; a.click();
  URL.revokeObjectURL(url);
  $("forwardArchiveStatus").textContent = "İleri test arşivi yedeği indirildi.";
}
function importForwardArchive(event) {
  const file = event.target.files && event.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const result = window.QuantForwardArchive
      ? window.QuantForwardArchive.restoreBackup(String(reader.result), window.localStorage)
      : { ok: false, error: "ARCHIVE_HELPER_UNAVAILABLE" };
    $("forwardArchiveStatus").textContent = result.ok
      ? "Yedek birleştirildi · yeni kayıt: " + result.added + " · toplam: " + result.recordCount + " · çakışma: " + result.conflictCount
      : "Yedek yüklenemedi: " + result.error + " · mevcut arşiv korundu.";
    event.target.value = "";
  };
  reader.readAsText(file);
}
$("forwardArchiveExportBtn").addEventListener("click", exportForwardArchive);
$("forwardArchiveImportFile").addEventListener("change", importForwardArchive);
$("forwardTestBtn").addEventListener("click", loadForwardTest);
$("aiAnalyzeBtn").addEventListener("click", loadFreeAnalysis);
let installPrompt;
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  $("installBtn").hidden = false;
});
$("installBtn").addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $("installBtn").hidden = true;
});
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
loadSignalHistory();
loadSignal();
