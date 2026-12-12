// FOSECO Teknik Bakım Portalı — iOS kabuğu
// Yan menü (iPad), alt sekme çubuğu (iPhone), #adres yönlendirme, görünüm/tema tercihleri (dt-prefs),
// Lucide ikonları ve iOS tarzı uyarı penceresi. İş mantığı js/portal.js içindedir.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ""}</svg>`;

  // ---------- Bölümler ----------
  // more: true → iPhone'da "Daha Fazla" altında; hidden → yan menüde gösterilmez
  const ROUTES = [
    { id: "anasayfa", title: "Ana Sayfa", tab: "Ana Sayfa", icon: "house", color: "#007aff" },
    { id: "ariza", title: "Arıza Girişi", tab: "Arıza Gir", icon: "triangle-alert", color: "#ff9500" },
    { id: "ariza-formlari", title: "Arıza Formları", tab: "Formlar", icon: "clipboard-list", color: "#ff3b30", badge: "badge-menu-acik-ariza" },
    { id: "stok", title: "Depo Stok", tab: "Stok", icon: "boxes", color: "#5856d6" },
    { id: "hatlar", title: "Hatlar & Makineler", tab: "Hatlar", icon: "network", color: "#34c759", more: true },
    { id: "malzeme", title: "Malzeme Girişi", tab: "Malzeme", icon: "package-plus", color: "#00c7be", more: true },
    { id: "vardiya", title: "Vardiya Defteri", tab: "Vardiya", icon: "book-open", color: "#af52de", more: true },
    { id: "analiz", title: "Raporlar & Analiz", tab: "Raporlar", icon: "chart-column", color: "#007aff", more: true },
    { id: "safety", title: "Safety Audit & SİO", tab: "Safety", icon: "shield-half", color: "#ff9500", more: true, badge: "badge-menu-safety" },
    { id: "oneriler", title: "Fabrika Önerileri", tab: "Öneriler", icon: "lightbulb", color: "#ffcc00", more: true, badge: "badge-menu-oneri" },
    { id: "operator-bildirimleri", title: "Operatör Bildirimleri", tab: "Operatör", icon: "user-pen", color: "#30b0c7", more: true, badge: "badge-menu-operator" },
    { id: "daha", title: "Daha Fazla", tab: "Daha Fazla", icon: "ellipsis", color: "#8e8e93", hidden: true },
  ];
  const routeOf = (id) => ROUTES.find((r) => r.id === id);
  let current = "anasayfa";

  // ---------- Görünüm & tema tercihleri ----------
  const PREF_KEY = "dt-prefs";
  const VIEWPORT_DEFAULT = "width=device-width, initial-scale=1, viewport-fit=cover";
  const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREF_KEY) || "{}"); } catch (e) { return {}; } };
  let prefs = loadPrefs();
  function applyPrefs() {
    const r = document.documentElement;
    if (prefs.theme === "light" || prefs.theme === "dark") r.dataset.theme = prefs.theme; else delete r.dataset.theme;
    if (prefs.view === "mobile" || prefs.view === "desktop") r.dataset.view = prefs.view; else delete r.dataset.view;
    const vp = document.querySelector('meta[name="viewport"]');
    const narrow = Math.min(screen.width, screen.height) < 1000;
    vp.setAttribute("content", prefs.view === "desktop" && narrow ? "width=1180" : VIEWPORT_DEFAULT);
    document.querySelectorAll("[data-pref-icon]").forEach((el) => {
      el.innerHTML = icon(el.dataset.prefIcon === "view" ? viewIcon() : themeIcon());
    });
    refreshChart();
  }
  function setPref(k, v) {
    prefs[k] = v;
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {}
    applyPrefs();
  }
  const viewIcon = () => ({ mobile: "smartphone", desktop: "monitor" }[prefs.view] || "monitor-smartphone");
  const themeIcon = () => ({ light: "sun", dark: "moon" }[prefs.theme] || "sun-moon");
  const seg = (k, opts) => `<div class="segment">${opts.map(([v, ic, t]) =>
    `<button type="button" data-action="pref" data-k="${k}" data-v="${v}" class="${(prefs[k] || "auto") === v ? "on" : ""}">${icon(ic)} ${t}</button>`).join("")}</div>`;
  const prefsPanel = () => `
    <div class="list">
      <div class="pref-row"><span>${icon("monitor-smartphone")} Görünüm</span>${seg("view", [["auto", "monitor-smartphone", "Otomatik"], ["mobile", "smartphone", "Mobil"], ["desktop", "monitor", "Masaüstü"]])}</div>
      <div class="pref-row"><span>${icon("sun-moon")} Tema</span>${seg("theme", [["auto", "sun-moon", "Otomatik"], ["light", "sun", "Açık"], ["dark", "moon", "Koyu"]])}</div>
    </div>
    <p class="pref-note">Otomatik: cihazınızın ekranına ve açık/koyu mod ayarına göre seçilir. Tercihiniz bu cihazda hatırlanır.</p>`;
  const openPrefs = () => sheet.open("Görünüm ve Tema", prefsPanel());

  // Grafiğin yazı/ızgara renklerini temaya uydur
  function refreshChart() {
    try {
      if (typeof Chart === "undefined") return;
      const dark = getComputedStyle(document.documentElement).getPropertyValue("--is-dark").trim() === "1";
      Chart.defaults.color = dark ? "rgba(235,235,245,.7)" : "rgba(60,60,67,.75)";
      Chart.defaults.borderColor = dark ? "rgba(84,84,88,.5)" : "rgba(60,60,67,.12)";
      Chart.defaults.font.family = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif';
      if (current === "analiz" && typeof renderAnalizler === "function") renderAnalizler();
    } catch (e) {}
  }

  // ---------- Sheet, toast, uyarı ----------
  const sheet = {
    open(title, html) {
      $("#sheetTitle").textContent = title;
      $("#sheetBody").innerHTML = html;
      $("#sheetBackdrop").hidden = false;
      document.body.style.overflow = "hidden";
    },
    close() { $("#sheetBackdrop").hidden = true; document.body.style.overflow = ""; },
  };
  let toastT;
  const toast = (msg) => { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2200); };

  // window.alert → iOS tarzı uyarı (kuyruklu; sayfayı kilitlemez)
  const alertQueue = [];
  function showNextAlert() {
    const bd = $("#alertBackdrop");
    if (!bd.hidden || !alertQueue.length) return;
    const item = alertQueue.shift();
    $("#alertText").textContent = item.text;
    $("#alertWa").hidden = !item.share;
    $("#alertWa").dataset.text = item.share || "";
    bd.hidden = false;
    setTimeout(() => $("#alertOk").focus(), 30);
  }
  window.alert = (msg) => {
    const text = String(msg == null ? "" : msg).replace(/\\n/g, "\n");
    // Başarılı kayıttan hemen sonra gelen onaya WhatsApp düğmesi eklenir
    const share = lastMail && Date.now() - lastMail.t < 60000 && /^✅/.test(text) ? lastMail.text : "";
    if (share) lastMail = null;
    alertQueue.push({ text, share });
    showNextAlert();
  };
  $("#alertOk").addEventListener("click", () => { $("#alertBackdrop").hidden = true; showNextAlert(); });
  $("#alertWa").addEventListener("click", () => {
    const text = $("#alertWa").dataset.text || "";
    const num = (typeof WHATSAPP_NUMBER !== "undefined" && WHATSAPP_NUMBER) ? String(WHATSAPP_NUMBER).replace(/\D/g, "") : "";
    window.open(`https://wa.me/${num}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  });

  // E-posta metnini WhatsApp mesajına çevir (alıcı listesi ve e-posta adresleri çıkarılır)
  let lastMail = null;
  function mailToWhatsApp(p) {
    let body = String(p.body || "");
    body = body.replace(/\n*BİLGİ VERİLEN KİŞİLER:[\s\S]*?(?=\n\s*\n(?!•)|$)/i, "\n");
    body = body.split("\n").filter((l) => !/@/.test(l) && !/otomatik \(arka plan\)/i.test(l)).join("\n");
    body = body.replace(/^SAYIN[^\n]*\n+/i, "").replace(/-{10,}/g, "———").replace(/\n{3,}/g, "\n\n").trim();
    return `*${String(p.subject || "").trim()}*\n\n${body}`.slice(0, 3500);
  }

  // ---------- Font Awesome sınıfları → Lucide ikonları ----------
  // Eski koddan gelen <i class="fa-solid fa-..."> öğeleri otomatik olarak Lucide SVG'ye çevrilir.
  const FA = {
    "arrow-up-right-from-square": "external-link", book: "book-open", "boxes-packing": "package-open", "boxes-stacked": "boxes",
    "chart-column": "chart-column", "chart-pie": "chart-pie", check: "check", "check-double": "check-check",
    "chevron-right": "chevron-right", "chevron-left": "chevron-left", "circle-check": "circle-check", "circle-info": "info",
    "clipboard-check": "clipboard-check", "clipboard-list": "clipboard-list", "clock-rotate-left": "history",
    "cloud-arrow-down": "cloud-download", "cloud-arrow-up": "cloud-upload", dolly: "package-plus", download: "download",
    "file-excel": "file-spreadsheet", "file-export": "file-output", "floppy-disk": "save", "hard-hat": "hard-hat",
    inbox: "inbox", lightbulb: "lightbulb", list: "list", "mobile-screen": "smartphone", "network-wired": "network",
    "paper-plane": "send", pen: "pencil", plus: "plus", "right-from-bracket": "log-out", "screwdriver-wrench": "wrench",
    "shield-halved": "shield-half", trash: "trash-2", "triangle-exclamation": "triangle-alert", "user-pen": "user-pen",
    wrench: "wrench", xmark: "x",
  };
  function iconize(root) {
    if (!root || !root.querySelectorAll) return;
    const list = root.matches && root.matches("i[class*='fa-']") ? [root] : [];
    root.querySelectorAll("i[class*='fa-']:not([data-ic])").forEach((el) => list.push(el));
    list.forEach((el) => {
      if (el.dataset.ic) return;
      const m = [...el.classList].map((c) => c.replace(/^fa-/, "")).find((c) => FA[c]);
      el.dataset.ic = "1";
      el.classList.add("fa-i");
      if (m) el.innerHTML = icon(FA[m]);
    });
    root.querySelectorAll("[data-icon]:not([data-ic])").forEach((el) => { el.dataset.ic = "1"; el.innerHTML = icon(el.dataset.icon); });
  }
  new MutationObserver((muts) => {
    for (const m of muts) m.addedNodes.forEach((n) => { if (n.nodeType === 1) iconize(n); });
  }).observe(document.documentElement, { childList: true, subtree: true });

  // ---------- Menüler ----------
  function buildNav() {
    const tabs = ROUTES.filter((r) => !r.more && !r.hidden).concat(routeOf("daha"));
    $("#tabbar").innerHTML = tabs.map((r) => `<button type="button" class="tab" data-route="${r.id}">${icon(r.icon)}<span>${r.tab}</span></button>`).join("");
    $("#sideNav").innerHTML = ROUTES.filter((r) => !r.hidden).map((r) =>
      `<button type="button" class="side-item" data-route="${r.id}"><span class="ico" style="background:${r.color}">${icon(r.icon)}</span><span class="grow">${r.title}</span>${r.badge ? `<span class="count side-badge" data-mirror="${r.badge}"></span>` : ""}</button>`).join("");
    $("#more-list").innerHTML = ROUTES.filter((r) => r.more).map((r) =>
      `<button type="button" class="row has-ico" data-route="${r.id}"><span class="ico" style="background:${r.color}">${icon(r.icon)}</span><span class="grow">${r.title}</span>${r.badge ? `<span class="count" data-mirror="${r.badge}"></span>` : ""}<span class="chev">${icon("chevron-right")}</span></button>`).join("");
    iconize(document.body);
  }

  // Ana sayfa rozetlerini (açık arıza, operatör) yan menüye de yansıt
  function mirrorBadges() {
    document.querySelectorAll("[data-mirror]").forEach((el) => {
      const src = document.getElementById(el.dataset.mirror);
      const v = src ? src.textContent.trim() : "";
      el.textContent = v;
      el.hidden = !v || v === "0";
    });
  }
  ["badge-menu-acik-ariza", "badge-menu-operator", "badge-menu-oneri", "badge-menu-safety"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) new MutationObserver(mirrorBadges).observe(el, { childList: true, characterData: true, subtree: true });
  });

  function setActive(id) {
    const r = routeOf(id) || routeOf("anasayfa");
    document.querySelectorAll("[data-route]").forEach((b) =>
      b.classList.toggle("active", b.dataset.route === r.id || (b.dataset.route === "daha" && (!!r.more || r.id === "daha"))));
    $("#smallTitle").textContent = r.title;
    document.title = r.id === "anasayfa" ? "FOSECO · Teknik Bakım Portalı" : `${r.title} · FOSECO Bakım`;
  }

  const loggedIn = () => { try { return !!currentUser; } catch (e) { return false; } };
  function go(id) {
    if (!loggedIn()) return;
    if (!routeOf(id) && !document.getElementById("tab-" + id)) id = "anasayfa";
    switchTab(id);
  }

  // ---------- portal.js kancaları ----------
  window.PortalShell = {
    openPrefs,
    onTab(key) {
      current = key;
      setActive(key);
      const want = "#" + key;
      if (location.hash !== want) history.pushState(null, "", want);
      const pg = $("#page"); pg.style.animation = "none"; void pg.offsetWidth; pg.style.animation = "";
      sheet.close();
    },
    onLogin() {
      document.body.classList.add("logged-in");
      const u = currentUser || {};
      $("#side-user-name").textContent = `${u.fullname || u.username || ""}${u.role ? " · " + u.role : ""}`;
      const h = location.hash.slice(1);
      if (h && h !== "anasayfa" && (routeOf(h) || document.getElementById("tab-" + h))) setTimeout(() => go(h), 0);
    },
    onLogout() {
      document.body.classList.remove("logged-in");
      current = "anasayfa";
      if (location.hash) history.replaceState(null, "", location.pathname + location.search);
    },
    onMail(payload) { lastMail = { text: mailToWhatsApp(payload || {}), t: Date.now() }; },
    onSync(text, ok) {
      const el = $("#side-sync");
      if (el) { el.textContent = text; el.className = ok === true ? "ok" : ok === false ? "warn" : ""; }
    },
  };

  // ---------- Olaylar ----------
  document.addEventListener("click", (e) => {
    const r = e.target.closest("[data-route]");
    if (r) { go(r.dataset.route); return; }
    const a = e.target.closest("[data-action]");
    if (!a) return;
    if (a.dataset.action === "prefs") openPrefs();
    else if (a.dataset.action === "pref") {
      setPref(a.dataset.k, a.dataset.v);
      $("#sheetBody").innerHTML = prefsPanel();
      toast(a.dataset.k === "theme" ? `Tema: ${a.textContent.trim()}` : `Görünüm: ${a.textContent.trim()}`);
    }
  });
  window.addEventListener("hashchange", () => {
    const h = location.hash.slice(1) || "anasayfa";
    if (h !== current) go(h);
  });
  $("#sheetClose").addEventListener("click", sheet.close);
  $("#sheetBackdrop").addEventListener("click", (e) => { if (e.target.id === "sheetBackdrop") sheet.close(); });
  // Alt sayfa (modal) arka planına dokununca kapat
  document.querySelectorAll(".portal-modal").forEach((m) => m.addEventListener("click", (e) => {
    if (e.target !== m) return;
    if (m.id === "modal-ariza-kapat") closeArizaKapatModal();
    else if (m.id === "modal-safety-detay") closeSafetyDetay();
    else closeMachineModal();
  }));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("#alertBackdrop").hidden) { $("#alertOk").click(); return; }
    sheet.close();
    try { closeMachineModal(); } catch (err) {}
    try { closeSafetyDetay(); } catch (err) {}
  });
  window.addEventListener("scroll", () => $("#topbar").classList.toggle("scrolled", scrollY > 30), { passive: true });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", refreshChart);

  applyPrefs();
  buildNav();
  mirrorBadges();
  setActive("anasayfa");
  refreshChart();
})();
