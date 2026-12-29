(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const STORE = "gold-trading-desk:v1";
  let latest = null;
  let latestPayload = null;
  let currentDecision = null;
  let newsLoadedAt = 0;

  const readLog = () => {
    try {
      const value = JSON.parse(localStorage.getItem(STORE) || "[]");
      return Array.isArray(value) ? value : [];
    } catch { return []; }
  };
  const writeLog = rows => localStorage.setItem(STORE, JSON.stringify(rows.slice(-300)));
  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));
  const price = value => Number.isFinite(Number(value)) ? Number(value).toFixed(2) : "—";
  const label = side => side === "BUY" ? "AL" : side === "SELL" ? "SAT" : "İŞLEM YOK";
  const set = (id, value) => { const node = $(id); if (node) node.textContent = value; };

  function card(id, state, detail) {
    set("desk-" + id + "-state", state);
    set("desk-" + id + "-detail", detail);
  }

  function renderJournal() {
    const rows = readLog().slice().reverse().slice(0, 20);
    const target = $("deskJournalRows");
    if (!target) return;
    target.innerHTML = rows.length ? rows.map(row =>
      '<div class="desk-log-row"><span>' + esc(new Date(row.date).toLocaleString("tr-TR")) +
      '</span><b>' + esc(row.asset) + '</b><span>' + esc(row.proposal) +
      '</span><strong>' + esc(row.skeptic) + '</strong><span>' + esc(row.outcome || "BEKLİYOR") + '</span></div>'
    ).join("") : '<p class="desk-muted">Henüz karar kaydı yok.</p>';
  }

  async function loadNews(force = false) {
    if (!force && Date.now() - newsLoadedAt < 5 * 60 * 1000) return;
    const feed = $("deskNewsFeed");
    if (feed) feed.textContent = "Son 24 saat haber başlıkları aranıyor…";
    card("news", "TARANIYOR", "Google News RSS · son 24 saat");
    try {
      const response = await fetch("/api/news", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "NEWS_FEED_UNAVAILABLE");
      newsLoadedAt = Date.now();
      if (!data.items.length) {
        card("news", "HABER BULUNAMADI", "Son 24 saatte eşleşen başlık dönmedi; emin değilim.");
        if (feed) feed.textContent = "Son 24 saatte eşleşen haber başlığı bulunamadı.";
        return;
      }
      card("news", "HABERLER ALINDI", data.items.length + " başlık · fiyatla nedensel bağ doğrulanmadı; emin değilim.");
      if (feed) feed.innerHTML = data.items.slice(0, 5).map(item =>
        '<a class="desk-news-link" href="' + esc(item.link) + '" target="_blank" rel="noopener noreferrer">' +
        esc(item.title) + '</a><small>' + esc(item.source || "Kaynak") + ' · ' +
        esc(new Date(item.publishedAt).toLocaleString("tr-TR")) + '</small>'
      ).join("");
    } catch (error) {
      card("news", "KAYNAK HATASI", "Haber akışı alınamadı: " + error.message);
      if (feed) feed.textContent = "Haber akışı şu anda alınamadı.";
    }
  }

  function runDesk(payload) {
    latestPayload = payload || latestPayload;
    latest = latestPayload && latestPayload.signal;
    if (!latest) {
      card("scanner", "VERİ BEKLENİYOR", "Önce XAUUSD piyasa verisini yenile.");
      card("news", "KAYNAK BEKLENİYOR", "Haber taraması için dış kaynak bağlantısı gerekli.");
      card("entry", "İŞLEM YOK", "Teknik sinyal mevcut değil.");
      card("skeptic", "BEKLE", "Fiyat veya mum verisi doğrulanmadı.");
      card("risk", "RED", "Doğrulanmış işlem planı yok.");
      return;
    }

    const vol = latestPayload.volumeScan || null;
    if (vol && vol.available && Number(vol.ratio) >= 2) {
      card("scanner", "HAREKET BULUNDU", "Son tamamlanmış H1 hacmi 30 günlük ortalamanın " + Number(vol.ratio).toFixed(2) + " katı.");
    } else if (vol && vol.available) {
      card("scanner", "EŞİK ALTINDA", "Hacim oranı " + Number(vol.ratio).toFixed(2) + "x; 2,00x eşiğini geçmedi.");
    } else {
      card("scanner", "HACİM VERİSİ YOK", "Twelve Data XAUUSD mumlarında kullanılabilir hacim yok; sonuç üretilmedi.");
    }

    loadNews();
    const side = latest.status === "BUY" || latest.status === "SELL" ? latest.status : "WAIT";
    if (side === "WAIT") {
      card("entry", "İŞLEM YOK", "Teknik motor: " + (latest.reason || "koşullar tamamlanmadı") + ".");
    } else {
      card("entry", label(side), "Giriş " + price(latest.entry) + " · TP " + price(latest.tp) + " · SL " + price(latest.sl) + " · brüt R:R " + (latest.riskReward || "—") + ".");
    }

    const quoteOk = latestPayload.quote && latestPayload.quote.status === "ok";
    const marketOk = latestPayload.marketDataContinuity && latestPayload.marketDataContinuity.continuous;
    const h1h4 = latest.h1Trend && latest.h4Trend && latest.h1Trend === latest.h4Trend;
    const newsNote = $("deskNewsNote").value.trim();
    const newsVerified = /https?:\/\/\S+/i.test(newsNote);
    const objections = [];
    if (!quoteOk) objections.push("fiyat zaman damgası doğrulanmadı");
    if (!marketOk) objections.push("mum veri sürekliliği doğrulanmadı");
    if (!h1h4) objections.push("H1/H4 yön uyumu yok");
    if (!newsVerified) objections.push("kaynak bağlantısı içeren haber/X notu doğrulanmadı");
    if (latest.executionStatus === "RESEARCH_ONLY_NOT_TRADE_READY") objections.push("sistem henüz bağımsız ileri test ve işlem maliyeti doğrulamasını tamamlamadı");
    const skeptic = side === "WAIT" ? "BEKLE" : objections.length ? "BEKLE" : "AL";
    card("skeptic", skeptic, objections.length ? "Karşı tez: " + objections.join("; ") + "." : "Temel veri kontrolleri geçti; yine de manuel inceleme gerekli.");

    const dailyLoss = Math.max(0, Number($("deskDailyLoss").value || 0));
    const riskStatus = dailyLoss >= 3 ? "RED" : "RED";
    const riskReason = dailyLoss >= 3
      ? "Günlük zarar " + dailyLoss.toFixed(2) + "%; %3 sınırına ulaşıldı veya aşıldı."
      : "Tek işlem riski %1 ile sınırlandırıldı; ancak veri/maliyet/bağımsız doğrulama eksikleri nedeniyle emir planı onaylanmadı.";
    card("risk", riskStatus, riskReason);

    currentDecision = {
      date: new Date().toISOString(),
      asset: "XAUUSD",
      proposal: label(side),
      skeptic,
      outcome: "BEKLİYOR",
      signalId: latest.signalId || null,
      entry: latest.entry ?? null,
      tp: latest.tp ?? null,
      sl: latest.sl ?? null,
      risk: 1,
      dailyLoss
    };
    set("deskFinalDecision", riskStatus === "RED" ? "RED · İŞLEM YOK" : skeptic);
    set("deskFinalReason", "Risk botu son kontrolü yaptı. Bu sürüm emir göndermez; RED durumunda işlem planı onaylanmaz.");
  }

  function logDecision() {
    if (!currentDecision) {
      set("deskLogStatus", "Önce masa analizini çalıştır.");
      return;
    }
    const rows = readLog();
    if (currentDecision.signalId && rows.some(row => row.signalId === currentDecision.signalId)) {
      set("deskLogStatus", "Bu sinyal daha önce kaydedildi.");
      return;
    }
    rows.push(currentDecision);
    writeLog(rows);
    renderJournal();
  loadNews();
    set("deskLogStatus", "Karar cihaz günlüğüne kaydedildi.");
  }

  function markLatestOutcome(outcome) {
    const rows = readLog();
    const row = [...rows].reverse().find(item => item.outcome === "BEKLİYOR");
    if (!row) {
      set("deskLogStatus", "Sonucu bekleyen kayıt bulunamadı.");
      return;
    }
    row.outcome = outcome;
    writeLog(rows);
    renderJournal();
    weeklySummary();
    set("deskLogStatus", "Son öneri sonucu kaydedildi: " + outcome);
  }

  function weeklySummary() {
    const now = Date.now();
    const week = readLog().filter(row => now - Date.parse(row.date) <= 7 * 86400000);
    const correct = week.filter(row => row.outcome === "DOĞRU").length;
    const wrong = week.filter(row => row.outcome === "YANLIŞ").length;
    set("deskWeeklySummary", "Son 7 gün: " + week.length + " öneri · doğru: " + correct + " · yanlış: " + wrong + " · sonucu bekleyen: " + (week.length - correct - wrong) + ". Sonuçlar manuel işaretlenmediği sürece performans iddiası oluşturulmaz.");
  }

  function openSearches() {
    const x = "https://x.com/search?q=" + encodeURIComponent("XAUUSD OR gold since:" + new Date(Date.now() - 86400000).toISOString().slice(0,10));
    const news = "https://www.google.com/search?q=" + encodeURIComponent("XAUUSD gold market news past 24 hours");
    window.open(x, "_blank", "noopener");
    window.open(news, "_blank", "noopener");
  }

  window.addEventListener("quant:signal", event => {
    latestPayload = event.detail || {};
    latest = latestPayload.signal || null;
    runDesk(latestPayload);
  });
  $("deskRunBtn")?.addEventListener("click", () => { runDesk(latestPayload); loadNews(true); });
  $("deskLogBtn")?.addEventListener("click", logDecision);
  $("deskWeeklyBtn")?.addEventListener("click", weeklySummary);
  $("deskOutcomeCorrectBtn")?.addEventListener("click", () => markLatestOutcome("DOĞRU"));
  $("deskOutcomeWrongBtn")?.addEventListener("click", () => markLatestOutcome("YANLIŞ"));
  $("deskSourcesBtn")?.addEventListener("click", openSearches);
  renderJournal();
  set("deskFinalDecision", "VERİ BEKLENİYOR");
  set("deskFinalReason", "Piyasa verisi geldikten sonra altı rol sırayla çalışır.");
  if (window.QUANT_LAST_PAYLOAD) runDesk(window.QUANT_LAST_PAYLOAD);
})();