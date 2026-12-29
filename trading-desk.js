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
      card("scanner", "BLOKE · VERİ YOK", "XAUUSD piyasa verisi bulunmadı. Sonraki botlara onay verilmedi.");
      card("news", "BEKLE · TARAMA YOK", "Tarayıcıdan geçerli bir hareket gelmediği için Haberci yalnızca haber akışını gösterebilir; nedensellik onayı veremez.");
      card("entry", "İŞLEM YOK", "Tarayıcı ve Haberci onayı olmadan işlem planı üretilemez.");
      card("skeptic", "BEKLE", "Önceki aşamalardan onay gelmedi.");
      card("risk", "RED", "Zincirin önceki aşamaları tamamlanmadı.");
      currentDecision = null;
      set("deskFinalDecision", "RED · İŞLEM YOK");
      set("deskFinalReason", "Tarayıcıdan başlayarak zorunlu teyit zinciri tamamlanmadı.");
      return;
    }

    // 1) TARAYICI: gerçek hacim oranı olmadan zincir ilerlemez.
    const vol = latestPayload.volumeScan || null;
    const scannerPass = !!(vol && vol.available && Number(vol.ratio) >= 2);
    if (scannerPass) {
      card("scanner", "ONAY · 2x+", "Son tamamlanmış H1 hacmi 30 günlük ortalamanın " + Number(vol.ratio).toFixed(2) + " katı. Haberciye inceleme isteği gönderildi.");
    } else if (vol && vol.available) {
      card("scanner", "RED · EŞİK ALTI", "Hacim " + Number(vol.ratio).toFixed(2) + "x; gerekli eşik 2,00x. Zincir burada durur.");
    } else {
      card("scanner", "RED · HACİM VERİSİ YOK", "XAUUSD sağlayıcısı karşılaştırılabilir hacim sunmuyor. Hacim teyidi üretilemedi; zincir burada durur.");
    }

    // 2) HABERCİ: başlıklar tek başına fiyat hareketinin sebebini kanıtlamaz.
    loadNews();
    const newsNote = ($("deskNewsNote")?.value || "").trim();
    const newsVerified = /^https?:\/\/\S+/i.test(newsNote) && newsNote.length > 30;
    const newsPass = scannerPass && newsVerified;
    if (!scannerPass) {
      card("news", "BEKLE · TARAMA ONAYSIZ", "Tarayıcı 2x hacim teyidi vermedi. Haber başlıkları gösterilir ancak olayın bu harekete sebep olduğu onaylanmaz.");
    } else if (newsPass) {
      card("news", "KULLANICI KAYNAĞI EKLEDİ", "Kaynak bağlantılı not girildi. İçeriğin doğruluğu otomatik teyit edilmedi; fiyatla nedensellik hâlâ kesin değil.");
    } else {
      card("news", "BEKLE · KAYNAK EKSİK", "Son 24 saat haber/X notu ve kaynak bağlantısı girilmedi. Emin değilim.");
    }

    // 3) GİRİŞ-ÇIKIŞ: teknik sinyal yalnızca aday plandır; üst aşamalar onaysızsa bloke edilir.
    const side = latest.status === "BUY" || latest.status === "SELL" ? latest.status : "WAIT";
    const quoteOk = latestPayload.quote && latestPayload.quote.status === "ok";
    const marketOk = latestPayload.marketDataContinuity && latestPayload.marketDataContinuity.continuous;
    const h1h4 = latest.h1Trend && latest.h4Trend && latest.h1Trend === latest.h4Trend;
    const technicalPass = side !== "WAIT" && quoteOk && marketOk && h1h4;
    const entryPass = scannerPass && newsPass && technicalPass;
    if (side === "WAIT") {
      card("entry", "İŞLEM YOK", "Teknik motor AL/SAT koşulu üretmedi.");
    } else if (!entryPass) {
      const reasons = [];
      if (!scannerPass) reasons.push("Tarayıcı onayı yok");
      if (!newsPass) reasons.push("Haberci teyidi yok");
      if (!technicalPass) reasons.push("teknik veri/yön teyidi eksik");
      card("entry", "BLOKE · ADAY " + label(side), "Teknik aday: giriş " + price(latest.entry) + " · TP " + price(latest.tp) + " · SL " + price(latest.sl) + ". Onay eksikleri: " + reasons.join("; ") + ".");
    } else {
      card("entry", "ÖN PLAN · " + label(side), "Giriş " + price(latest.entry) + " · TP " + price(latest.tp) + " · SL " + price(latest.sl) + " · brüt R:R " + (latest.riskReward || "—") + ". Şüpheci kontrolüne gönderildi.");
    }

    // 4) ŞÜPHECİ: her aşamayı bağımsız sorgular; bir eksik bile varsa BEKLE.
    const objections = [];
    if (!scannerPass) objections.push("Tarayıcı 2x hacim teyidi vermedi");
    if (!newsPass) objections.push("Haberci kaynaklı teyit eksik; başlıklar neden-sonuç kanıtı değil");
    if (!quoteOk) objections.push("fiyat zaman damgası doğrulanmadı");
    if (!marketOk) objections.push("mum veri sürekliliği doğrulanmadı");
    if (!h1h4) objections.push("H1/H4 yön uyumu yok");
    if (latest.executionStatus === "RESEARCH_ONLY_NOT_TRADE_READY") objections.push("bağımsız ileri test ve işlem maliyeti doğrulaması tamamlanmadı");
    const skepticPass = entryPass && objections.length === 0;
    const skeptic = side === "WAIT" ? "BEKLE" : skepticPass ? "GEÇ" : "BEKLE";
    card("skeptic", skeptic, objections.length ? "Karşı tez: " + objections.join("; ") + "." : "Önceki dört aşama geçti. Yine de gerçek emir öncesi manuel kontrol gerekir.");

    // 5) RİSK: kayıp limiti ve doğrulanmamış yürütme koşulları son kapıdır.
    const dailyLoss = Math.max(0, Number($("deskDailyLoss")?.value || 0));
    const dailyHalt = dailyLoss >= 3;
    const tradeReady = latest.executionStatus !== "RESEARCH_ONLY_NOT_TRADE_READY";
    const riskPass = skepticPass && !dailyHalt && tradeReady;
    const riskStatus = riskPass ? "KONTROL GEÇTİ" : "RED";
    let riskReason = dailyHalt
      ? "Günlük zarar " + dailyLoss.toFixed(2) + "%; %3 sınırına ulaşıldı/aşıldı. Masa durur."
      : !skepticPass
        ? "Şüpheci onayı yok veya önceki botlardan biri teyit vermedi. İşlem reddedildi."
        : !tradeReady
          ? "Sistem RESEARCH_ONLY_NOT_TRADE_READY. Bağımsız ileri test ve maliyet doğrulaması yok."
          : "Risk sınırı kontrol edildi; emir yine de bu uygulamadan gönderilmez.";
    card("risk", riskStatus, riskReason);

    // 6) GÜNLÜKÇÜ: yalnızca zincirin tamamı ve nihai karar kayda alınır.
    currentDecision = {
      date: new Date().toISOString(), asset: "XAUUSD",
      proposal: label(side), skeptic, outcome: "BEKLİYOR",
      signalId: latest.signalId || null,
      entry: latest.entry ?? null, tp: latest.tp ?? null, sl: latest.sl ?? null,
      scanner: scannerPass ? "ONAY" : "RED",
      news: newsPass ? "KAYNAK NOTU VAR" : "BEKLE",
      entryGate: entryPass ? "ONAY" : "BLOKE",
      risk: riskStatus, dailyLoss
    };
    set("deskFinalDecision", riskPass ? skeptic + " · EMİR YOK" : "RED · İŞLEM YOK");
    set("deskFinalReason", riskReason + " Günlükçü kararı kayda hazır.");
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