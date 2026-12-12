// FOSECO Teknik Bakım Portalı — iş mantığı
// Eski sitedeki kodun aynısıdır; yalnızca yeni iOS kabuğuyla (js/app.js) konuşan birkaç kanca eklendi.
// Veriler tarayıcıda (localStorage) tutulur, sync.php ile cihazlar arası senkronlanır, mail.php ile e-posta gider.
function safeParse(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        if (raw === null || raw === undefined || raw === "") return fallback;
        const val = JSON.parse(raw);
        return (val === null || val === undefined) ? fallback : val;
    } catch (e) {
        console.warn("localStorage okunamadı:", key, e);
        try { localStorage.removeItem(key); } catch (_) {}
        return fallback;
    }
}

let currentUser = safeParse("v26_user", null);
let parcalar = safeParse("v27_parts", null);
if (!Array.isArray(parcalar) || parcalar.length === 0) parcalar = DEFAULT_PARTS.slice();
let arizalar = safeParse("v26_faults", null);
if (!Array.isArray(arizalar)) arizalar = DEFAULT_ARIZALAR.slice();
let malzemeler = safeParse("v26_mats", []);
if (!Array.isArray(malzemeler)) malzemeler = [];
let safetyAudits = safeParse("v27_safety", []);
if (!Array.isArray(safetyAudits)) safetyAudits = [];
let deletedArizaIds = safeParse("v27_deleted_ariza", []);
if (!Array.isArray(deletedArizaIds)) deletedArizaIds = [];
let vardiyaDefteri = safeParse("v27_vardiya", []);
if (!Array.isArray(vardiyaDefteri)) vardiyaDefteri = [];
let vdSeciliVardiya = "11-7";
// Açılışta silinmiş kayıtları listeden çıkar
if (deletedArizaIds.length && Array.isArray(arizalar)) {
    const _dm = {};
    deletedArizaIds.forEach(function (id) { _dm[id] = true; });
    arizalar = arizalar.filter(function (x) { return x && x.id && !_dm[x.id]; });
}

let selectedHatForTrees = null;
let activeModalMachine = { hat: "", makine: "" };
let isMobileMode = false;
let chartDurusInst = null;

function saveState() {
    try {
        localStorage.setItem("v26_user", JSON.stringify(currentUser));
    } catch (e) { console.warn("user kaydedilemedi", e); }
    try {
        localStorage.setItem("v27_parts", JSON.stringify(parcalar));
    } catch (e) {
        console.warn("parts kaydedilemedi (quota?). Sadece kullanıcı tutuluyor.", e);
    }
    try {
        localStorage.setItem("v26_faults", JSON.stringify(arizalar));
    } catch (e) { console.warn("faults kaydedilemedi", e); }
    try {
        localStorage.setItem("v26_mats", JSON.stringify(malzemeler));
    } catch (e) { console.warn("mats kaydedilemedi", e); }
    try {
        localStorage.setItem("v27_safety", JSON.stringify(safetyAudits));
    } catch (e) { console.warn("safety kaydedilemedi", e); }
    try {
        localStorage.setItem("v27_deleted_ariza", JSON.stringify(deletedArizaIds || []));
    } catch (e) { console.warn("deleted ariza kaydedilemedi", e); }
    try {
        localStorage.setItem("v27_vardiya", JSON.stringify(vardiyaDefteri || []));
    } catch (e) { console.warn("vardiya kaydedilemedi", e); }
    try {
        localStorage.setItem("v27_updatedAt", dataUpdatedAt || new Date().toISOString());
    } catch (e) {}
    // Otomatik sunucu senkronu (telefon ↔ web)
    scheduleSyncPush();
}

function quickLogin(username) {
    const userEl = document.getElementById("login-user");
    const passEl = document.getElementById("login-pass");
    if (userEl) userEl.value = username;
    if (passEl) passEl.value = "123456";
    handleLogin({ preventDefault: function(){} });
}

function handleLogin(e) {
    if (e) e.preventDefault();
    try {
        const userEl = document.getElementById("login-user");
        const passEl = document.getElementById("login-pass");
        if (!userEl || !passEl) {
            alert("Giriş formu bulunamadı. Sayfayı yenileyin.");
            return false;
        }
        const u = (userEl.value || "").trim().toLocaleUpperCase("tr-TR");
        const p = (passEl.value || "").trim();

        if (!u || !p) {
            alert("Kullanıcı adı ve şifre giriniz.");
            return false;
        }

        const found = USERS.find(x => {
            const xu = String(x.username || "").trim().toLocaleUpperCase("tr-TR");
            const xp = String(x.password || "").trim();
            return xu === u && xp === p;
        });

        if (found) {
            currentUser = {
                username: found.username,
                password: found.password,
                fullname: found.fullname,
                role: found.role
            };
            try { saveState(); } catch (err) {
                console.warn("Kayıt uyarısı:", err);
                try { localStorage.setItem("v26_user", JSON.stringify(currentUser)); } catch (_) {}
            }
            initApp();
            return false;
        }

        alert("Hatalı kullanıcı adı veya şifre!");
        passEl.value = "";
        passEl.focus();
        return false;
    } catch (err) {
        console.error("Login hatası:", err);
        alert("Giriş sırasında hata oluştu: " + (err && err.message ? err.message : err));
        return false;
    }
}

function logout() {
    try {
        currentUser = null;
        try { localStorage.removeItem("v26_user"); } catch (e) {}

        // Tüm sekmeleri gizle
        document.querySelectorAll(".tab-pane").forEach(p => {
            p.classList.add("hidden");
            p.style.display = "none";
        });

        // Giriş (ana) ekranını göster
        const auth = document.getElementById("auth-screen");
        if (auth) {
            auth.classList.remove("hidden");
            auth.style.display = "flex";
            auth.style.zIndex = "50";
        }

        // Operatör / Bakım seçim kutularına dön
        try { showAuthView("boxes"); } catch (e) {
            const boxArea = document.getElementById("auth-selection-boxes");
            const formOp = document.getElementById("auth-form-operator");
            const formBak = document.getElementById("auth-form-bakim");
            if (boxArea) { boxArea.classList.remove("hidden"); boxArea.style.display = ""; }
            if (formOp) formOp.classList.add("hidden");
            if (formBak) formBak.classList.add("hidden");
        }

        // Header kullanıcı bilgisini sıfırla
        const info = document.getElementById("header-user-info");
        if (info) info.innerText = "Oturum Kapalı";

        // Form alanlarını temizle
        try {
            const u = document.getElementById("login-user");
            const p = document.getElementById("login-pass");
            if (u) u.value = "";
            if (p) p.value = "";
            const opForm = document.getElementById("auth-form-operator");
            if (opForm) opForm.reset();
        } catch (e) {}

        try { window.PortalShell && PortalShell.onLogout(); } catch (e) {}
        window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
        console.error("Çıkış hatası:", err);
        // Son çare: sayfayı yenile
        try { localStorage.removeItem("v26_user"); } catch (e) {}
        location.reload();
    }
}

function toggleViewMode() {
    if (window.PortalShell) { PortalShell.openPrefs(); return; }
    isMobileMode = !isMobileMode;
    const body = document.getElementById("app-body");
    const btnText = document.getElementById("view-mode-text");
    if (!body) return;
    if (isMobileMode) {
        body.classList.add("mobile-mode");
        if (btnText) btnText.innerText = "Masaüstü Mod";
    } else {
        body.classList.remove("mobile-mode");
        if (btnText) btnText.innerText = "Mobil Mod";
    }
}

function renderHatSelectionButtons() {
    const container = document.getElementById("hat-select-buttons");
    if (!container) return;
    container.innerHTML = "";

    FABRIKA_HATLARI.forEach(hat => {
        const count = HAT_MAKINELERI[hat] ? HAT_MAKINELERI[hat].length : 0;
        container.innerHTML += `
            <button onclick="selectHatForTree('${hat}')" class="p-3.5 bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-500 rounded-xl text-left transition font-normal text-xs flex justify-between items-center shadow-sm hover:shadow-md">
                <div>
                    <span class="block text-slate-900 font-bold">${hat}</span>
                    <span class="text-[10px] text-slate-500">${count} İstasyon</span>
                </div>
                <i class="fa-solid fa-chevron-right text-emerald-600 text-[10px]"></i>
            </button>
        `;
    });
}

function selectHatForTree(hat) {
    selectedHatForTrees = hat;
    const titleEl = document.getElementById("selected-hat-title");
    if (titleEl) titleEl.innerText = hat;
    const area = document.getElementById("hat-selection-area");
    const gridParent = document.getElementById("hat-select-buttons") && document.getElementById("hat-select-buttons").parentElement;
    if (area) {
        area.classList.add("hidden");
        area.style.display = "none";
    } else if (gridParent) {
        gridParent.classList.add("hidden");
        gridParent.style.display = "none";
    }
    const makineler = document.getElementById("makineler-container");
    if (makineler) {
        makineler.classList.remove("hidden");
        makineler.style.display = "";
    }

    const grid = document.getElementById("hat-makineleri-grid");
    grid.innerHTML = "";
    const machines = HAT_MAKINELERI[hat] || [];

    machines.forEach(makine => {
        const makineArizalari = arizalar.filter(a => a.hat === hat && a.makine === makine);
        const aktifAriza = makineArizalari.find(a => a.durum !== "Tamamlandı");
        const totalDowntime = makineArizalari.reduce((sum, a) => sum + (parseInt(a.durus) || 0), 0);

        const isFaulty = !!aktifAriza;
        const border = isFaulty ? 'border-rose-400 bg-rose-50/70 ring-1 ring-rose-200' : 'border-slate-200 bg-white';
        const badge = isFaulty ? '<span class="text-[10px] bg-rose-600 text-white px-2.5 py-1 rounded-full font-bold badge-pulse">ARIZA VAR</span>' : '<span class="text-[10px] bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full font-bold">ÇALIŞIYOR</span>';

        grid.innerHTML += `
            <div onclick="openMachineDetail('${hat}', '${makine}')" class="p-3.5 rounded-xl border ${border} shadow-sm cursor-pointer hover:border-emerald-500 hover:shadow-md transition flex justify-between items-center">
                <div>
                    <h4 class="font-bold text-xs text-slate-900">${makine}</h4>
                    <span class="text-[10px] text-slate-500 block mt-0.5">Toplam Duruş: <b>${totalDowntime} dk</b> (${makineArizalari.length} arıza)</span>
                </div>
                ${badge}
            </div>
        `;
    });
}

function backToHatSelection() {
    selectedHatForTrees = null;
    const area = document.getElementById("hat-selection-area");
    const grid = document.getElementById("hat-select-buttons");
    const makineler = document.getElementById("makineler-container");
    if (area) {
        area.classList.remove("hidden");
        area.style.display = "";
    } else if (grid && grid.parentElement) {
        grid.parentElement.classList.remove("hidden");
        grid.parentElement.style.display = "";
    }
    if (makineler) {
        makineler.classList.add("hidden");
        makineler.style.display = "none";
    }
    try { renderHatSelectionButtons(); } catch (e) {}
}

function switchTab(tabKey) {
    try {
        tabKey = tabKey || "anasayfa";

        // Tüm sekmeleri gizle (class + inline style)
        document.querySelectorAll(".tab-pane").forEach(p => {
            p.classList.add("hidden");
            p.style.display = "none";
        });

        const targetId = "tab-" + tabKey;
        const target = document.getElementById(targetId);

        if (!target) {
            console.warn("Sekme bulunamadı:", targetId, "→ anasayfa");
            const home = document.getElementById("tab-anasayfa");
            if (home) {
                home.classList.remove("hidden");
                home.style.display = "";
            }
            try { renderDashboardKPIs(); } catch (e) { console.warn(e); }
            window.scrollTo({ top: 0, behavior: "smooth" });
            return;
        }

        // Önce göster, sonra içerik yükle (hata olsa bile ekran görünür)
        target.classList.remove("hidden");
        target.style.display = "";

        if (tabKey === "anasayfa") {
            try { renderDashboardKPIs(); } catch (e) { console.warn(e); }
        } else if (tabKey === "hatlar") {
            try {
                if (!selectedHatForTrees) backToHatSelection();
                else selectHatForTree(selectedHatForTrees);
            } catch (e) { console.warn(e); }
        } else if (tabKey === "ariza") {
            try { populateDropdowns(); } catch (e) { console.warn(e); }
        } else if (tabKey === "malzeme") {
            try { populateDropdowns(); } catch (e) { console.warn(e); }
        } else if (tabKey === "stok") {
            try { renderStokTable(); } catch (e) { console.warn(e); }
        } else if (tabKey === "vardiya") {
            try { initVardiyaDefteri(); } catch (e) { console.warn(e); }
        } else if (tabKey === "analiz") {
            try { renderAnalizler(); } catch (e) { console.warn(e); }
            try { renderSafetyAuditList(); } catch (e) { console.warn(e); }
        } else if (tabKey === "safety") {
            try { renderSafetyPage(); } catch (e) { console.warn(e); }
        } else if (tabKey === "oneriler") {
            try { renderFabrikaOnerileri(); } catch (e) { console.warn(e); }
        } else if (tabKey === "ariza-formlari") {
            try { renderArizaFormlariList(); } catch (e) { console.warn(e); }
        } else if (tabKey === "operator-bildirimleri") {
            // Ortak sekme: Formlar & Bildirimler
            tabKey = "ariza-formlari";
            const t = document.getElementById("tab-ariza-formlari");
            if (t) { t.classList.remove("hidden"); t.style.display = ""; }
            const old = document.getElementById("tab-operator-bildirimleri");
            if (old) { old.classList.add("hidden"); old.style.display = "none"; }
            try { formSourceFilter = "operator"; setFormSourceFilter("operator"); } catch (e) {
                try { renderArizaFormlariList(); } catch (e2) {}
            }
        }

        try { window.PortalShell && PortalShell.onTab(tabKey); } catch (e) { console.warn(e); }
        window.scrollTo({ top: 0 });
    } catch (err) {
        console.error("switchTab hatası:", err);
        const home = document.getElementById("tab-anasayfa");
        if (home) {
            home.classList.remove("hidden");
            home.style.display = "";
        }
    }
}

function goHome() {
    switchTab("anasayfa");
}

function renderDashboardKPIs() {
    updateArizaBadges();
    const aktif = arizalar.filter(a => a.durum !== "Tamamlandı").length;
    const kritik = parcalar.filter(p => p.stok <= p.kritik).length;
    const durus = arizalar.reduce((sum, a) => sum + (parseInt(a.durus) || 0), 0);

    document.getElementById("kpi-aktif-ariza").innerText = aktif;
    document.getElementById("kpi-kritik-stok").innerText = kritik;
    document.getElementById("kpi-durus").innerText = durus + " dk";
}

function updateMakineDropdown(hatId, makineId) {
    const hat = document.getElementById(hatId).value;
    const select = document.getElementById(makineId);
    select.innerHTML = '<option value="">-- Makine Seçiniz --</option>';
    if (HAT_MAKINELERI[hat]) {
        HAT_MAKINELERI[hat].forEach(m => {
            select.innerHTML += `<option value="${m}">${m}</option>`;
        });
    }
}

function populateDropdowns() {
    const arzHat = document.getElementById("arz-hat");
    if (arzHat && arzHat.options.length <= 1) {
        arzHat.innerHTML = '<option value="">-- Hat Seçiniz --</option>';
        FABRIKA_HATLARI.forEach(h => {
            arzHat.innerHTML += `<option value="${h}">${h}</option>`;
        });
    }

    const arzParca = document.getElementById("arz-parca");
    const malzParca = document.getElementById("malz-parca");
    
    // Kolay seçim için parçaları gruplayarak dolduralım
    const optionsArr = parcalar.map(p => `<option value="${p.kod}">${p.kod} | ${p.ad} (Stok: ${p.stok})</option>`).join("");
    if (arzParca) arzParca.innerHTML = '<option value="">-- Parça Kullanılmadı (Sadece İşçilik/Ayar) --</option>' + optionsArr;
    if (malzParca) malzParca.innerHTML = '<option value="">-- Giriş Yapılacak Parçayı Seçin --</option>' + optionsArr;

    const bakimciInput = document.getElementById("arz-bakimci");
    if (bakimciInput && currentUser) {
        bakimciInput.value = currentUser.fullname;
    }
}


function deleteArizaKayit(id) {
    try {
        if (!canDeleteAriza()) {
            alert("Bu kayıtları yalnızca Mehmet silebilir.");
            return;
        }
        id = String(id || "").trim();
        if (!id) {
            alert("Geçersiz kayıt numarası.");
            return;
        }
        const a = (arizalar || []).find(function (x) { return String(x.id) === id; });
        if (!a) {
            // Yine de listeden ve tombstone'a yaz
            arizalar = (arizalar || []).filter(function (x) { return String(x.id) !== id; });
        } else {
            const tip = (a.kaynak === "operator" || String(a.id || "").indexOf("OP") >= 0) ? "operatör/bildirim" : "arıza formu";
            if (!confirm("Bu " + tip + " silinecek:\n" + id + "\n\nEmin misiniz?")) return;
            arizalar = arizalar.filter(function (x) { return String(x.id) !== id; });
        }
        if (deletedArizaIds.indexOf(id) < 0) deletedArizaIds.push(id);
        saveState();
        // Önce sunucuya yaz; sonra listeyi yenile
        Promise.resolve(syncPush(true)).then(function () {
            try { renderArizaFormlariList(); } catch (e) {}
            try { updateArizaBadges(); } catch (e) {}
            try { updateOperatorBadge(); } catch (e) {}
            try { renderDashboardKPIs(); } catch (e) {}
        }).catch(function () {
            try { renderArizaFormlariList(); } catch (e) {}
        });
        try { renderArizaFormlariList(); } catch (e) {}
        try { updateArizaBadges(); } catch (e) {}
        try { updateOperatorBadge(); } catch (e) {}
        alert("Kayıt silindi: " + id);
    } catch (err) {
        console.error(err);
        alert("Silme hatası: " + (err && err.message ? err.message : err));
    }
}

function openParcaDuzenle(kod) {
    const p = (parcalar || []).find(function (x) { return x.kod === kod; });
    if (!p) {
        alert("Parça bulunamadı: " + kod);
        return;
    }
    let modal = document.getElementById("modal-parca-duzenle");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "modal-parca-duzenle";
        modal.className = "fixed inset-0 bg-black/60 z-[90] flex items-center justify-center p-4";
        modal.innerHTML =
            '<div class="bg-white rounded-xl shadow-2xl max-w-md w-full p-5 space-y-3 text-left">' +
            '<div class="flex justify-between items-center">' +
            '<h3 class="font-extrabold text-sm text-slate-900"><i class="fa-solid fa-pen text-indigo-600 mr-1.5"></i>Yedek Parça Düzelt</h3>' +
            '<button type="button" onclick="closeParcaDuzenle()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button>' +
            '</div>' +
            '<input type="hidden" id="edit-parca-eski-kod">' +
            '<div><label class="block text-[11px] font-bold text-slate-600 mb-1">Parça Kodu</label>' +
            '<input type="text" id="edit-parca-kod" class="w-full border border-slate-300 rounded-lg p-2.5 text-xs font-mono font-bold"></div>' +
            '<div><label class="block text-[11px] font-bold text-slate-600 mb-1">Parça Adı</label>' +
            '<input type="text" id="edit-parca-ad" class="w-full border border-slate-300 rounded-lg p-2.5 text-xs"></div>' +
            '<div class="grid grid-cols-2 gap-2">' +
            '<div><label class="block text-[11px] font-bold text-slate-600 mb-1">Stok Adedi</label>' +
            '<input type="number" id="edit-parca-stok" class="w-full border border-slate-300 rounded-lg p-2.5 text-xs font-bold"></div>' +
            '<div><label class="block text-[11px] font-bold text-slate-600 mb-1">Kritik Limit</label>' +
            '<input type="number" id="edit-parca-kritik" class="w-full border border-slate-300 rounded-lg p-2.5 text-xs"></div>' +
            '</div>' +
            '<div class="flex gap-2 pt-1">' +
            '<button type="button" onclick="closeParcaDuzenle()" class="flex-1 py-2 border border-slate-300 rounded-lg text-xs font-bold">Vazgeç</button>' +
            '<button type="button" onclick="saveParcaDuzenle()" class="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold">Kaydet</button>' +
            '</div></div>';
        document.body.appendChild(modal);
    }
    document.getElementById("edit-parca-eski-kod").value = p.kod;
    document.getElementById("edit-parca-kod").value = p.kod;
    document.getElementById("edit-parca-ad").value = p.ad || "";
    document.getElementById("edit-parca-stok").value = p.stok != null ? p.stok : 0;
    document.getElementById("edit-parca-kritik").value = p.kritik != null ? p.kritik : 0;
    modal.classList.remove("hidden");
    modal.style.display = "flex";
}

function closeParcaDuzenle() {
    const modal = document.getElementById("modal-parca-duzenle");
    if (modal) {
        modal.classList.add("hidden");
        modal.style.display = "none";
    }
}

function saveParcaDuzenle() {
    const eskiKod = document.getElementById("edit-parca-eski-kod").value;
    const yeniKod = (document.getElementById("edit-parca-kod").value || "").trim();
    const yeniAd = (document.getElementById("edit-parca-ad").value || "").trim();
    const yeniStok = parseInt(document.getElementById("edit-parca-stok").value, 10);
    const yeniKritik = parseInt(document.getElementById("edit-parca-kritik").value, 10);
    if (!yeniKod || !yeniAd) {
        alert("Kod ve ad zorunludur.");
        return;
    }
    if (isNaN(yeniStok) || yeniStok < 0) {
        alert("Geçerli bir stok adedi girin.");
        return;
    }
    const idx = (parcalar || []).findIndex(function (x) { return x.kod === eskiKod; });
    if (idx < 0) {
        alert("Parça bulunamadı.");
        return;
    }
    if (yeniKod !== eskiKod) {
        const exists = parcalar.some(function (x) { return x.kod === yeniKod; });
        if (exists) {
            alert("Bu kod zaten kullanılıyor: " + yeniKod);
            return;
        }
    }
    parcalar[idx].kod = yeniKod;
    parcalar[idx].ad = yeniAd;
    parcalar[idx].stok = yeniStok;
    parcalar[idx].kritik = isNaN(yeniKritik) ? (parcalar[idx].kritik || 0) : yeniKritik;
    saveState();
    try { syncPush(true); } catch (e) {}
    try { renderStokTable(); } catch (e) {}
    try { populateDropdowns(); } catch (e) {}
    closeParcaDuzenle();
    alert("Parça güncellendi.");
}


function canDeleteAriza() {
    if (!currentUser) return false;
    const u = String(currentUser.username || "").toUpperCase().replace(/İ/g, "I");
    const f = String(currentUser.fullname || "").toUpperCase().replace(/İ/g, "I");
    return u === "MEHMET" || u.indexOf("MEHMET") === 0 || f.indexOf("MEHMET") === 0;
}

function calculateDowntime() {
    // Müdahale süresi (başlangıç-bitiş) ile hat duruşu AYRI tutulur.
    // Otomatik eşitleme yapılmaz.
}

function toggleArizaDurus() {
    const varMi = document.querySelector('input[name="arz-durus-var"]:checked');
    const box = document.getElementById("arz-durus-input-wrap");
    const inp = document.getElementById("arz-durus");
    if (!varMi || !box || !inp) return;
    if (varMi.value === "evet") {
        box.classList.remove("hidden");
        inp.required = true;
    } else {
        box.classList.add("hidden");
        inp.required = false;
        inp.value = "0";
    }
}

function toggleKapatDurus() {
    const varMi = document.querySelector('input[name="kapat-durus-var"]:checked');
    const box = document.getElementById("kapat-durus-input-wrap");
    const inp = document.getElementById("kapat-durus");
    if (!varMi || !box || !inp) return;
    if (varMi.value === "evet") {
        box.classList.remove("hidden");
        inp.required = true;
    } else {
        box.classList.add("hidden");
        inp.required = false;
        inp.value = "0";
    }
}

async function handleArizaSubmit(e) {
    e.preventDefault();
    const hat = document.getElementById("arz-hat").value;
    const makine = document.getElementById("arz-makine").value;
    const sinif = document.getElementById("arz-sinif").value;
    const bildiren = document.getElementById("arz-bildiren").value.trim();
    const bakimci = currentUser ? currentUser.fullname : "Bakımcı";
    const baslangic = document.getElementById("arz-baslangic").value;
    const bitis = document.getElementById("arz-bitis").value;
    const durusVar = document.querySelector('input[name="arz-durus-var"]:checked');
    const durus = (durusVar && durusVar.value === "evet")
        ? (parseInt(document.getElementById("arz-durus").value, 10) || 0)
        : 0;
    const durum = document.getElementById("arz-durum").value;
    const tanim = document.getElementById("arz-tanim").value.trim();
    const neden = document.getElementById("arz-neden").value.trim();
    const parcaKod = document.getElementById("arz-parca").value;
    const miktar = parseInt(document.getElementById("arz-miktar").value) || 1;

    let parcaAd = "-";
    if (parcaKod) {
        const p = parcalar.find(x => x.kod === parcaKod);
        if (p) {
            parcaAd = p.ad;
            if (p.stok < miktar) {
                if (!confirm(`Uyarı: Stok (${p.stok}) çıkıştan (${miktar}) az! Devam edilsin mi?`)) return;
            }
            p.stok -= miktar;
        }
    }

    const id = "ARZ-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
    const yeniAriza = { id, hat, makine, sinif, bildiren, bakimci, baslangic, bitis, durus, durum, tanim, neden, parcaKod: parcaKod || "-", parcaAd, miktar: parcaKod ? miktar : 0 };
    let gorseller = [];
    try { gorseller = await collectFormImages("arz-gorsel"); } catch (err) { console.warn(err); }
    arizalar.push({ id, hat, makine, sinif, bildiren, bakimci, baslangic, bitis, durus, durum, tanim, neden, parcaKod: parcaKod || "-", parcaAd, miktar: parcaKod ? miktar : 0, kaynak: "bakim", gorseller });
    saveState();
    try { syncPush(true); } catch (e) {}
    try { updateArizaBadges(); } catch (e) {}

    document.getElementById("form-ariza").reset();
    const arzPrev = document.getElementById("arz-gorsel-preview");
    if (arzPrev) arzPrev.innerHTML = "";
    populateDropdowns();
    // Bildirim Maili Gönder
    await sendArizaEmailNotification(yeniAriza);

    alert(`✅ ${id} nolu arıza başarıyla kaydedildi!\n📦 Stok otomatik güncellendi.\n📧 Yöneticilere e-posta arka planda gazırlandı:\n• mehmet.deniz@vesuvius.com\n\n• hasan.atli@vesuvius.com`);
    switchTab('hatlar');
    selectHatForTree(hat);
}

function handleMalzemeSubmit(e) {
    e.preventDefault();
    const parcaKod = document.getElementById("malz-parca").value;
    const firma = document.getElementById("malz-firma").value.trim();
    const miktar = parseInt(document.getElementById("malz-miktar").value) || 1;

    const p = parcalar.find(x => x.kod === parcaKod);
    if (p) {
        p.stok += miktar;
        saveState();
        document.getElementById("form-malzeme").reset();
        alert(`✅ ${p.ad} stoğuna +${miktar} eklendi.`);
        renderStokTable();
    }
}

function handleYeniKartSubmit(e) {
    e.preventDefault();
    const kod = document.getElementById("kart-kod").value.trim().toUpperCase();
    const ad = document.getElementById("kart-ad").value.trim();
    const stok = parseInt(document.getElementById("kart-stok").value) || 0;
    const kritik = parseInt(document.getElementById("kart-kritik").value) || 2;

    if (parcalar.some(x => x.kod === kod)) {
        alert("Bu parça kodu zaten var!");
        return;
    }

    parcalar.push({ kod, ad, sinif: "Mekanik", raf: "Depo A", stok, kritik, birim: "Adet" });
    saveState();
    document.getElementById("form-yeni-kart").reset();
    renderStokTable();
    alert("✅ Yeni parça kartı oluşturuldu.");
}

function renderStokOzet() {
    const all = parcalar || [];
    const sinifMap = {};
    const altMap = {};
    all.forEach(p => {
        const s = p.sinif || "Diğer";
        const a = p.altSinif || "Diğer";
        sinifMap[s] = (sinifMap[s] || 0) + 1;
        altMap[a] = (altMap[a] || 0) + 1;
    });

    const elToplam = document.getElementById("stok-ozet-toplam");
    const elSinif = document.getElementById("stok-ozet-sinif");
    const elAlt = document.getElementById("stok-ozet-alt");
    if (elToplam) elToplam.innerText = all.length;
    if (elSinif) elSinif.innerText = Object.keys(sinifMap).length;
    if (elAlt) elAlt.innerText = Object.keys(altMap).length;

    const colors = {
        "Elektrik": "bg-amber-50 border-amber-200 text-amber-900",
        "Mekanik": "bg-slate-50 border-slate-200 text-slate-800",
        "Pnömatik": "bg-sky-50 border-sky-200 text-sky-900",
        "Hidrolik": "bg-blue-50 border-blue-200 text-blue-900",
        "Doğalgaz & Buhar": "bg-orange-50 border-orange-200 text-orange-900",
        "Genel Malzeme": "bg-emerald-50 border-emerald-200 text-emerald-900",
        "Sarf Malzeme": "bg-violet-50 border-violet-200 text-violet-900"
    };

    const sinifBox = document.getElementById("stok-sinif-ozet");
    if (sinifBox) {
        const entries = Object.entries(sinifMap).sort((a,b) => b[1]-a[1]);
        sinifBox.innerHTML = entries.map(([name, count]) => {
            const clr = colors[name] || "bg-white border-slate-200 text-slate-800";
            return `<button type="button" onclick="filterStokBySinif('${name.replace(/'/g, "\\'")}')" class="border rounded-xl p-2.5 text-left ${clr} hover:shadow-md transition">
                <div class="text-[10px] font-semibold opacity-70 truncate">${name}</div>
                <div class="text-lg font-extrabold leading-tight">${count}</div>
                <div class="text-[9px] opacity-60">çeşit</div>
            </button>`;
        }).join("");
    }

    const altBox = document.getElementById("stok-alt-ozet");
    if (altBox) {
        const entries = Object.entries(altMap).sort((a,b) => b[1]-a[1]);
        altBox.innerHTML = entries.map(([name, count]) => {
            return `<button type="button" onclick="filterStokByAlt('${String(name).replace(/'/g, "\\'")}')" class="px-2 py-1 text-[10px] font-semibold rounded-full border border-slate-200 bg-white text-slate-700 hover:border-emerald-400 hover:bg-emerald-50 transition">
                ${name} <span class="text-emerald-700 font-bold">(${count})</span>
            </button>`;
        }).join("");
    }

    // Filtre select ilk seçeneği güncelle
    const sel = document.getElementById("filter-stok-tip");
    if (sel && sel.options.length > 0) {
        sel.options[0].text = `Tüm Malzemeler (${all.length} Kalem)`;
    }
}

function filterStokBySinif(sinif) {
    const sel = document.getElementById("filter-stok-tip");
    const search = document.getElementById("search-stok");
    if (search) search.value = "";
    if (sel) {
        // seçenek yoksa değeri doğrudan kullan (filter includes ile çalışır)
        sel.value = sinif;
        // Eğer option yoksa geçici ekle
        let found = false;
        for (let i = 0; i < sel.options.length; i++) {
            if (sel.options[i].value === sinif) { found = true; break; }
        }
        if (!found) {
            const opt = document.createElement("option");
            opt.value = sinif;
            opt.text = sinif;
            sel.appendChild(opt);
            sel.value = sinif;
        }
    }
    renderStokTable();
}

function filterStokByAlt(alt) {
    const sel = document.getElementById("filter-stok-tip");
    const search = document.getElementById("search-stok");
    if (search) search.value = "";
    if (sel) {
        sel.value = alt;
        let found = false;
        for (let i = 0; i < sel.options.length; i++) {
            if (sel.options[i].value === alt) { found = true; break; }
        }
        if (!found) {
            const opt = document.createElement("option");
            opt.value = alt;
            opt.text = alt;
            sel.appendChild(opt);
            sel.value = alt;
        }
    }
    renderStokTable();
}

function renderStokTable() {
    try { renderStokOzet(); } catch (e) { console.warn(e); }
    const tbody = document.getElementById("tbl-stok-body");
    if (!tbody) return;
    tbody.innerHTML = "";
    const q = (document.getElementById("search-stok") ? document.getElementById("search-stok").value : "").toLowerCase();
    const fTip = document.getElementById("filter-stok-tip") ? document.getElementById("filter-stok-tip").value : "";

    let list = parcalar;
    if (fTip) {
        list = list.filter(p => (p.altSinif && p.altSinif.includes(fTip)) || (p.sinif && p.sinif.includes(fTip)) || p.ad.includes(fTip));
    }
    if (q) {
        list = list.filter(p => p.ad.toLowerCase().includes(q) || p.kod.toLowerCase().includes(q) || (p.raf && p.raf.toLowerCase().includes(q)));
    }

    // Sayfalama/Hızlı gösterim: Arama veya filtre yoksa ilk 80 kalemi göster, arama varsa tüm eşleşenleri göster
    const displayList = (q || fTip) ? list : list.slice(0, 80);

    displayList.forEach(p => {
        const isKritik = p.stok <= p.kritik;
        tbody.innerHTML += `
            <tr class="border-b hover:bg-slate-50 transition">
                <td class="py-2 px-2 font-mono font-bold text-[11px] text-slate-800">${p.kod}</td>
                <td class="py-2 px-2 text-xs font-normal text-slate-900">${p.ad}</td>
                <td class="py-2 px-2 text-center font-bold text-xs">${p.stok} ${p.birim || 'ad.'}</td>
                <td class="py-2 px-2 text-center text-rose-600 font-bold text-xs">${p.kritik}</td>
                <td class="py-2 px-2 text-center"><span class="px-2.5 py-0.5 text-[10px] rounded-full font-bold ${isKritik ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}">${isKritik ? 'Kritik' : 'Yeterli'}</span></td>
                <td class="py-2 px-2 text-center">
                    <button type="button" onclick="openParcaDuzenle('${String(p.kod).replace(/'/g, "\\'")}')" class="text-[10px] font-bold px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg">
                        <i class="fa-solid fa-pen"></i> Düzelt
                    </button>
                </td>
            </tr>
        `;
    });

    if (list.length > 80 && !q && !fTip) {
        tbody.innerHTML += `<tr><td colspan="5" class="py-2.5 text-center text-[11px] text-slate-500 italic bg-slate-50">Sistemde toplam ${list.length} malzeme kayıtlıdır. Tümünü incelemek için yukarıdan tip seçin veya arama yapın.</td></tr>`;
    }
}


// ==========================================
// YEDEK PARÇA DETAY RAPORU & EXCEL AKTARIM
// ==========================================
function parseArizaDate(a) {
    const raw = (a && (a.baslangic || a.bitis || a.tarih)) ? String(a.baslangic || a.bitis || a.tarih) : "";
    if (!raw) return null;
    // "2026-10-08T14:30" or "2026-10-08"
    const d = new Date(raw.length === 10 ? raw + "T12:00:00" : raw);
    return isNaN(d.getTime()) ? null : d;
}

function getAnalizFilteredArizalar() {
    const basEl = document.getElementById("analiz-tarih-bas");
    const bitEl = document.getElementById("analiz-tarih-bit");
    const bas = basEl && basEl.value ? basEl.value : "";
    const bit = bitEl && bitEl.value ? bitEl.value : "";
    let list = (arizalar || []).slice();
    if (bas || bit) {
        const basD = bas ? new Date(bas + "T00:00:00") : null;
        const bitD = bit ? new Date(bit + "T23:59:59") : null;
        list = list.filter(function (a) {
            const d = parseArizaDate(a);
            if (!d) return false;
            if (basD && d < basD) return false;
            if (bitD && d > bitD) return false;
            return true;
        });
    }
    return list;
}

function setAnalizPreset(mode) {
    const basEl = document.getElementById("analiz-tarih-bas");
    const bitEl = document.getElementById("analiz-tarih-bit");
    if (!basEl || !bitEl) return;
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const pad = function (n) { return String(n).padStart(2, "0"); };
    const toISO = function (d) {
        return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    };
    if (mode === "tumu") {
        basEl.value = "";
        bitEl.value = "";
    } else if (mode === "bu-ay") {
        basEl.value = y + "-" + pad(m + 1) + "-01";
        bitEl.value = toISO(now);
    } else if (mode === "son-3") {
        const d = new Date(y, m - 2, 1);
        basEl.value = toISO(d);
        bitEl.value = toISO(now);
    } else if (mode === "bu-yil") {
        basEl.value = y + "-01-01";
        bitEl.value = toISO(now);
    }
    renderAnalizler();
}

function renderAnalizler() {
    const canvas = document.getElementById("chart-durus");
    if (!canvas) return;

    const filtered = getAnalizFilteredArizalar();
    const totalDurus = filtered.reduce(function (s, a) { return s + (parseInt(a.durus, 10) || 0); }, 0);
    const acik = filtered.filter(function (a) { return a.durum !== "Tamamlandı"; }).length;
    const kapali = filtered.length - acik;

    const elToplam = document.getElementById("analiz-toplam-durus");
    const elKayit = document.getElementById("analiz-toplam-kayit");
    const elAcik = document.getElementById("analiz-acik");
    const elKapali = document.getElementById("analiz-kapali");
    if (elToplam) elToplam.innerText = totalDurus + " dk";
    if (elKayit) elKayit.innerText = String(filtered.length);
    if (elAcik) elAcik.innerText = String(acik);
    if (elKapali) elKapali.innerText = String(kapali);

    const hatDowntimes = (FABRIKA_HATLARI || []).map(function (h) {
        return filtered.filter(function (a) { return a.hat === h; })
            .reduce(function (s, a) { return s + (parseInt(a.durus, 10) || 0); }, 0);
    });

    const ctx = canvas.getContext("2d");
    if (chartDurusInst) chartDurusInst.destroy();
    chartDurusInst = new Chart(ctx, {
        type: "bar",
        data: {
            labels: FABRIKA_HATLARI || [],
            datasets: [{
                label: "Duruş (dk)",
                data: hatDowntimes,
                backgroundColor: "#059669"
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                title: {
                    display: true,
                    text: "Seçili aralıkta toplam: " + totalDurus + " dk / " + filtered.length + " kayıt",
                    font: { size: 11 }
                }
            }
        }
    });

    // Aylık özet tablo
    const monthMap = {};
    filtered.forEach(function (a) {
        const d = parseArizaDate(a);
        if (!d) return;
        const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
        if (!monthMap[key]) monthMap[key] = { count: 0, durus: 0 };
        monthMap[key].count += 1;
        monthMap[key].durus += (parseInt(a.durus, 10) || 0);
    });
    const months = Object.keys(monthMap).sort();
    const tbody = document.getElementById("analiz-aylik-body");
    if (tbody) {
        if (!months.length) {
            tbody.innerHTML = '<tr><td colspan="4" class="p-3 text-center text-slate-400">Seçili aralıkta kayıt yok</td></tr>';
        } else {
            const ayAd = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
            tbody.innerHTML = months.map(function (key) {
                const parts = key.split("-");
                const label = ayAd[parseInt(parts[1], 10) - 1] + " " + parts[0];
                const row = monthMap[key];
                const ort = row.count ? Math.round(row.durus / row.count) : 0;
                return '<tr class="border-b hover:bg-slate-50">' +
                    '<td class="p-2 border border-slate-200 font-bold">' + label + '</td>' +
                    '<td class="p-2 border border-slate-200 text-right">' + row.count + '</td>' +
                    '<td class="p-2 border border-slate-200 text-right font-bold text-emerald-700">' + row.durus + '</td>' +
                    '<td class="p-2 border border-slate-200 text-right">' + ort + '</td>' +
                    '</tr>';
            }).join("");
        }
    }

    // Kritik Stok Detay Raporu Tablosunu Doldur
    try { renderKritikRaporTable(); } catch (e) {}
}


function renderKritikRaporTable() {
    const tbody = document.getElementById("tbl-rapor-kritik-body");
    if (!tbody) return;
    tbody.innerHTML = "";

    const kritikList = parcalar.filter(p => p.stok <= p.kritik);
    document.getElementById("badge-kritik-count").innerText = `${kritikList.length} Kalem`;

    if (kritikList.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="py-4 text-center text-slate-400 italic">Kritik stok seviyesinde parça bulunmuyor. Tüm stoklar yeterli.</td></tr>';
        return;
    }

    kritikList.forEach(p => {
        tbody.innerHTML += `
            <tr class="border-b bg-rose-50/40 hover:bg-rose-50 transition">
                <td class="py-2 px-2 font-mono font-bold text-slate-800 text-[11px]">${p.kod}</td>
                <td class="py-2 px-2 font-normal text-slate-900">${p.ad}</td>
                <td class="py-2 px-2 text-slate-600 text-[11px]">${p.altSinif || p.sinif || '-'}</td>
                <td class="py-2 px-2 text-slate-600 text-[11px]">${p.raf || '-'}</td>
                <td class="py-2 px-2 text-center font-bold text-rose-600 text-xs">${p.stok} ${p.birim || 'ad.'}</td>
                <td class="py-2 px-2 text-center font-bold text-slate-700 text-xs">${p.kritik} ${p.birim || 'ad.'}</td>
                <td class="py-2 px-2 text-center"><span class="px-2.5 py-0.5 text-[10px] rounded-full font-bold bg-rose-600 text-white">SİPARİŞ VER</span></td>
            </tr>
        `;
    });
}

// ==========================================
// EXCEL (.xlsx) EXPORT — SheetJS
// ==========================================
function _xlsxDownload(wb, filename) {
    if (typeof XLSX === "undefined") {
        alert("Excel kütüphanesi yüklenemedi. İnternet bağlantınızı kontrol edin.");
        return;
    }
    XLSX.writeFile(wb, filename);
}

function _dateStamp() {
    return new Date().toISOString().slice(0, 10);
}

function exportStockToExcel() {
    if (!parcalar || parcalar.length === 0) {
        alert("İndirilecek stok kaydı bulunamadı.");
        return;
    }
    const rows = parcalar.map(p => ({
        "Parça Kodu": p.kod || "",
        "Parça Adı": p.ad || "",
        "Ana Sınıf": p.sinif || "",
        "Alt Sınıf / Tip": p.altSinif || "",
        "Hat": p.hat || "",
        "Depo / Raf Yeri": p.raf || "",
        "Mevcut Stok": p.stok,
        "Kritik Limit": p.kritik,
        "Birim": p.birim || "Adet",
        "Durum": p.stok <= p.kritik ? "Kritik Sipariş" : "Yeterli"
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
        { wch: 14 }, { wch: 55 }, { wch: 16 }, { wch: 28 },
        { wch: 16 }, { wch: 28 }, { wch: 12 }, { wch: 12 },
        { wch: 8 }, { wch: 14 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Stok Envanteri");
    // Özet sayfası
    const kritik = parcalar.filter(p => p.stok <= p.kritik).length;
    const ozet = [
        { "Metrik": "Toplam Kalem", "Değer": parcalar.length },
        { "Metrik": "Kritik Stok", "Değer": kritik },
        { "Metrik": "Yeterli Stok", "Değer": parcalar.length - kritik },
        { "Metrik": "Rapor Tarihi", "Değer": new Date().toLocaleString("tr-TR") }
    ];
    const ws2 = XLSX.utils.json_to_sheet(ozet);
    ws2["!cols"] = [{ wch: 18 }, { wch: 24 }];
    XLSX.utils.book_append_sheet(wb, ws2, "Özet");
    _xlsxDownload(wb, `FOSECO_Stok_Envanteri_${_dateStamp()}.xlsx`);
}

function exportKritikStokExcel() {
    const list = (parcalar || []).filter(p => p.stok <= p.kritik);
    if (list.length === 0) {
        alert("Kritik stok seviyesinde parça bulunmuyor.");
        return;
    }
    const rows = list.map(p => ({
        "Parça Kodu": p.kod || "",
        "Parça Adı": p.ad || "",
        "Ana Sınıf": p.sinif || "",
        "Alt Sınıf / Tip": p.altSinif || "",
        "Depo / Raf": p.raf || "",
        "Mevcut Stok": p.stok,
        "Kritik Limit": p.kritik,
        "Eksik (min)": Math.max(0, (p.kritik || 0) - (p.stok || 0)),
        "Birim": p.birim || "Adet",
        "Aksiyon": "SİPARİŞ VER"
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
        { wch: 14 }, { wch: 55 }, { wch: 16 }, { wch: 28 },
        { wch: 28 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
        { wch: 8 }, { wch: 14 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Kritik Stok");
    _xlsxDownload(wb, `FOSECO_Kritik_Stok_${_dateStamp()}.xlsx`);
}

function exportArizalarExcel(mode) {
    // mode: 'all' | 'open' | 'closed' | 'operator'
    mode = mode || "all";
    let list = arizalar || [];
    if (mode === "open") list = list.filter(a => a.durum !== "Tamamlandı");
    if (mode === "closed") list = list.filter(a => a.durum === "Tamamlandı");
    if (mode === "operator") list = list.filter(a => (typeof isOperatorRecord === "function" ? isOperatorRecord(a) : (String(a.id||"").startsWith("ARZ-OP") || String(a.id||"").startsWith("ONR-OP") || a.kaynak === "operator")));

    if (list.length === 0) {
        alert("İndirilecek arıza kaydı bulunamadı.");
        return;
    }

    const rows = list.map(a => ({
        "Arıza No": a.id || "",
        "Hat": a.hat || "",
        "Makine / İstasyon": a.makine || "",
        "Sınıf": a.sinif || "",
        "Bildiren": a.bildiren || "",
        "Bakımcı": a.bakimci || "",
        "Başlangıç": (a.baslangic || "").replace("T", " "),
        "Bitiş": (a.bitis || "").replace("T", " "),
        "Duruş (dk)": a.durus || 0,
        "Durum": a.durum || "",
        "Arıza Tanımı": a.tanim || "",
        "Kök Neden / İşlem": a.neden || "",
        "Parça Kodu": a.parcaKod || "",
        "Parça Adı": a.parcaAd || "",
        "Miktar": a.miktar || 0
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
        { wch: 14 }, { wch: 14 }, { wch: 22 }, { wch: 14 },
        { wch: 20 }, { wch: 18 }, { wch: 18 }, { wch: 18 },
        { wch: 12 }, { wch: 14 }, { wch: 40 }, { wch: 40 },
        { wch: 12 }, { wch: 35 }, { wch: 8 }
    ];

    // Hat bazlı özet
    const hatMap = {};
    list.forEach(a => {
        const h = a.hat || "Diğer";
        if (!hatMap[h]) hatMap[h] = { hat: h, adet: 0, durus: 0 };
        hatMap[h].adet += 1;
        hatMap[h].durus += parseInt(a.durus) || 0;
    });
    const ozetRows = Object.values(hatMap).map(x => ({
        "Hat": x.hat,
        "Arıza Adedi": x.adet,
        "Toplam Duruş (dk)": x.durus
    }));
    ozetRows.push({
        "Hat": "TOPLAM",
        "Arıza Adedi": list.length,
        "Toplam Duruş (dk)": list.reduce((s, a) => s + (parseInt(a.durus) || 0), 0)
    });

    const wb = XLSX.utils.book_new();
    const sheetName = mode === "open" ? "Açık Arızalar" : (mode === "closed" ? "Kapalı Arızalar" : (mode === "operator" ? "Operatör Bildirimleri" : "Tüm Arızalar"));
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    const ws2 = XLSX.utils.json_to_sheet(ozetRows);
    ws2["!cols"] = [{ wch: 18 }, { wch: 14 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(wb, ws2, "Hat Özeti");

    const suffix = mode === "open" ? "Acik" : (mode === "closed" ? "Kapali" : (mode === "operator" ? "Operator" : "Tum"));
    _xlsxDownload(wb, `FOSECO_Arizalar_${suffix}_${_dateStamp()}.xlsx`);
}

function exportFullReportExcel() {
    // Tek dosyada: Stok + Kritik + Arızalar
    if (typeof XLSX === "undefined") {
        alert("Excel kütüphanesi yüklenemedi.");
        return;
    }
    const wb = XLSX.utils.book_new();

    // Stok
    const stokRows = (parcalar || []).map(p => ({
        "Parça Kodu": p.kod || "",
        "Parça Adı": p.ad || "",
        "Sınıf": p.sinif || "",
        "Alt Sınıf": p.altSinif || "",
        "Raf": p.raf || "",
        "Stok": p.stok,
        "Kritik": p.kritik,
        "Durum": p.stok <= p.kritik ? "Kritik" : "Yeterli"
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(stokRows), "Stok");

    // Kritik
    const kritikRows = (parcalar || []).filter(p => p.stok <= p.kritik).map(p => ({
        "Kod": p.kod, "Ad": p.ad, "Stok": p.stok, "Kritik": p.kritik, "Raf": p.raf || ""
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kritikRows.length ? kritikRows : [{ "Bilgi": "Kritik yok" }]), "Kritik Stok");

    // Arızalar
    const arzRows = (arizalar || []).map(a => ({
        "No": a.id, "Hat": a.hat, "Makine": a.makine, "Durum": a.durum,
        "Duruş dk": a.durus || 0, "Bildiren": a.bildiren, "Bakımcı": a.bakimci,
        "Tanım": a.tanim, "Neden": a.neden
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(arzRows.length ? arzRows : [{ "Bilgi": "Kayıt yok" }]), "Arızalar");

    _xlsxDownload(wb, `FOSECO_Tam_Rapor_${_dateStamp()}.xlsx`);
}

// ==========================================
// ARIZA KAYDINDAN SONRA MEHMET.DENIZ MAİL BİLDİRİMİ
// ==========================================

// ==========================================
// ARKA PLAN E-POSTA (mail.php — mailto açılmaz)
// ==========================================
function getMailUrl() {
    // GitHub Pages'te PHP çalışmaz; e-posta eski sunucudaki mail.php üzerinden gider (bkz. js/data.js → API_BASE)
    try { return new URL("mail.php", API_BASE || window.location.href).href; }
    catch (e) { return "mail.php"; }
}

async function sendEmailBackground(payload) {
    // Aynı metin, onay penceresindeki "WhatsApp ile Gönder" düğmesi için saklanır
    try { window.PortalShell && PortalShell.onMail(payload); } catch (e) {}
    if (location.protocol === "file:" && !API_BASE) {
        console.warn("E-posta: file:// modunda sunucu maili çalışmaz");
        return { ok: false, error: "file://" };
    }
    try {
        let attachments = Array.isArray(payload.attachments) ? payload.attachments.slice(0, 3) : [];
        // Boş/geçersiz ekleri temizle
        attachments = attachments.filter(function (a) {
            return a && a.data && String(a.data).length > 100;
        });

        var bodyObj = {
            subject: payload.subject || "",
            body: payload.body || "",
            type: payload.type || "genel",
            to: payload.to || null,
            cc: payload.cc || null,
            attachments: attachments
        };

        var bodyStr = JSON.stringify(bodyObj);
        // Çok büyükse ekleri azalt (iPhone yüksek çözünürlük)
        if (bodyStr.length > 2500000) {
            console.warn("Mail büyük, tek ek ile deneniyor");
            bodyObj.attachments = attachments.slice(0, 1);
            bodyStr = JSON.stringify(bodyObj);
        }
        if (bodyStr.length > 2500000) {
            console.warn("Mail hâlâ büyük, eksiz gönderiliyor");
            bodyObj.attachments = [];
            bodyObj.body = (bodyObj.body || "") + "\n\n(Not: Fotoğraf boyutu büyük olduğu için ek gönderilemedi; görseller portal kaydında mevcut.)";
            bodyStr = JSON.stringify(bodyObj);
        }

        // NOT: keepalive:true büyük gövdede (ekli mail) tarayıcıda isteği DÜŞÜRÜR (64KB limit).
        // Bu yüzden keepalive kullanmıyoruz; await ile bekliyoruz.
        var res = await fetch(getMailUrl(), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: bodyStr,
            cache: "no-store"
        });

        var data = {};
        try { data = await res.json(); } catch (e) { data = {}; }

        if (!res.ok || !data.ok) {
            console.warn("E-posta gönderilemedi:", data.error || res.status);
            return { ok: false, error: data.error || String(res.status) };
        }
        console.log("E-posta gönderildi", data);
        return { ok: true, data: data };
    } catch (err) {
        console.warn("E-posta hatası:", err);
        return { ok: false, error: String(err && err.message ? err.message : err) };
    }
}



async function sendArizaEmailNotification(arizaKaydi) {
    const subject = `[FOSECO TEKNİK BAKIM] ${arizaKaydi.id} - ${arizaKaydi.hat} / ${arizaKaydi.makine}`;
    const bodyText =
`SAYIN TEKNİK YÖNETİCİLER,

Foseco Bakım Portalı üzerinden yeni bir arıza müdahale kaydı oluşturuldu / güncellendi:

--------------------------------------------------
ARIZA NO: ${arizaKaydi.id}
HAT: ${arizaKaydi.hat}
MAKİNE / İSTASYON: ${arizaKaydi.makine}
ARIZA SINIFI: ${arizaKaydi.sinif}
BİLDİREN: ${arizaKaydi.bildiren}
MÜDAHALE EDEN BAKIMCI: ${arizaKaydi.bakimci}
BAŞLAMA ZAMANI: ${arizaKaydi.baslangic}
BİTİŞ ZAMANI: ${arizaKaydi.bitis || 'Müdahale Sürüyor'}
NET DURUŞ SÜRESİ: ${arizaKaydi.durus || 0} Dakika
MÜDAHALE DURUMU: ${arizaKaydi.durum}
--------------------------------------------------
KULLANILAN YEDEK PARÇA: ${arizaKaydi.parcaKod || '-'} (${arizaKaydi.parcaAd || '-'})
KULLANILAN MİKTAR: ${arizaKaydi.miktar || 0} Adet
--------------------------------------------------
ARIZA BELİRTİSİ:
${arizaKaydi.tanim || '-'}

KÖK NEDEN / MÜDAHALE:
${arizaKaydi.neden || '-'}
--------------------------------------------------
${(arizaKaydi.gorseller && arizaKaydi.gorseller.length) ? ('Görsel sayısı: ' + arizaKaydi.gorseller.length + ' (portalda görüntülenebilir)') : 'Görsel yok'}

BİLGİ VERİLEN KİŞİLER:
• mehmet.deniz@vesuvius.com
• hasan.atli@vesuvius.com

Bu mesaj Foseco Bakım Portalı tarafından otomatik (arka plan) gönderilmiştir.`;

    // Arka planda gönder — Outlook açılmaz
    return await sendEmailBackground({
        subject,
        body: bodyText,
        type: "ariza",
        to: "mehmet.deniz@vesuvius.com",
        cc: ["hasan.atli@vesuvius.com"],
        attachments: (arizaKaydi.gorseller || []).map(function (g, i) {
            return { ad: (g.ad || ("ariza_foto_" + (i+1) + ".jpg")), data: g.data, tip: g.tip || "image/jpeg" };
        })
    });
}


function renderAnalizler_OLD() {
    const hatDowntimes = FABRIKA_HATLARI.map(h => arizalar.filter(a => a.hat === h).reduce((s, a) => s + (a.durus || 0), 0));
    const ctx = document.getElementById("chart-durus").getContext("2d");
    if (chartDurusInst) chartDurusInst.destroy();
    chartDurusInst = new Chart(ctx, {
        type: 'bar',
        data: { labels: FABRIKA_HATLARI, datasets: [{ label: 'Duruş (dk)', data: hatDowntimes, backgroundColor: '#059669' }] },
        options: { responsive: true, maintainAspectRatio: false }
    });
}

function openMachineDetail(hat, makine) {
    activeModalMachine = { hat, makine };
    document.getElementById("modal-makine-ad").innerText = makine;
    document.getElementById("modal-makine-hat").innerText = hat + " Hattı";

    const list = arizalar.filter(a => a.hat === hat && a.makine === makine);
    const totalD = list.reduce((s, a) => s + (a.durus || 0), 0);
    const totalP = list.reduce((s, a) => s + (a.miktar || 0), 0);

    document.getElementById("modal-stat-ariza").innerText = list.length;
    document.getElementById("modal-stat-durus").innerText = totalD + " dk";
    document.getElementById("modal-stat-parca").innerText = totalP + " ad.";

    const pCont = document.getElementById("modal-parcalar-list");
    pCont.innerHTML = list.filter(a => a.parcaKod !== "-").map(a => `<div class="bg-white p-1.5 sharp-box border"><b>${a.parcaKod}</b> - ${a.parcaAd} (-${a.miktar})</div>`).join("") || '<span class="text-slate-400">Parça kaydı yok.</span>';

    const aCont = document.getElementById("modal-arizalar-list");
    aCont.innerHTML = list.map(a => `<div class="bg-white p-2 sharp-box border"><b>${a.id}</b>: ${a.neden} (${a.durus} dk)</div>`).join("") || '<span class="text-slate-400">Arıza kaydı yok.</span>';

    document.getElementById("modal-makine-detay").classList.remove("hidden");
    document.getElementById("modal-makine-detay").classList.add("flex");
}

function closeMachineModal() {
    document.getElementById("modal-makine-detay").classList.add("hidden");
    document.getElementById("modal-makine-detay").classList.remove("flex");
}

function quickAddArizaFromModal() {
    const { hat, makine } = activeModalMachine;
    closeMachineModal();
    switchTab('ariza');
    document.getElementById("arz-hat").value = hat;
    updateMakineDropdown('arz-hat', 'arz-makine');
    document.getElementById("arz-makine").value = makine;
}


// ==========================================
// ARIZA FORMLARI (AÇIK & KAPALI) YÖNETİMİ
// ==========================================
let arizaFormCurrentView = 'acik';
let formSourceFilter = 'all';

function isOperatorKayit(a) {
    if (!a) return false;
    if (a.kaynak === 'operator') return true;
    const id = String(a.id || '');
    if (id.indexOf('ARZ-OP') === 0 || id.indexOf('ONR-OP') === 0) return true;
    if (a.bildirimTuru || a.operatorAd) return true;
    return false;
}

function setFormSourceFilter(src) {
    formSourceFilter = src || 'all';
    const map = { all: 'btn-src-all', operator: 'btn-src-op', bakim: 'btn-src-bakim' };
    Object.keys(map).forEach(function (s) {
        const btn = document.getElementById(map[s]);
        if (!btn) return;
        const active = (s === formSourceFilter);
        btn.classList.toggle("on", active);
    });
    renderArizaFormlariList();
}

function setArizaFormView(view) {
    arizaFormCurrentView = view;
    const btnAcik = document.getElementById("btn-tab-acik-arizalar");
    const btnKapali = document.getElementById("btn-tab-kapali-arizalar");

    if (btnAcik && btnKapali) {
        btnAcik.classList.toggle("on", view === "acik");
        btnKapali.classList.toggle("on", view !== "acik");
    }
    renderArizaFormlariList();
}

function updateArizaBadges() {
    const acikList = arizalar.filter(a => a.durum !== "Tamamlandı");
    const kapaliList = arizalar.filter(a => a.durum === "Tamamlandı");
    try { updateOperatorBadge(); } catch (e) {}

    const badgeMenu = document.getElementById("badge-menu-acik-ariza");
    if (badgeMenu) badgeMenu.innerText = acikList.length;

    const badgeTabAcik = document.getElementById("badge-tab-acik-count");
    if (badgeTabAcik) badgeTabAcik.innerText = acikList.length;

    const badgeTabKapali = document.getElementById("badge-tab-kapali-count");
    if (badgeTabKapali) badgeTabKapali.innerText = kapaliList.length;

    const kpiAktif = document.getElementById("kpi-aktif-ariza");
    if (kpiAktif) kpiAktif.innerText = acikList.length;
}

function populateArizaFormHatFilter() {
    const select = document.getElementById("filter-ariza-hat");
    if (!select || select.options.length > 1) return;
    select.innerHTML = '<option value="">Tüm Hatlar</option>';
    FABRIKA_HATLARI.forEach(h => {
        select.innerHTML += `<option value="${h}">${h}</option>`;
    });
}

function renderArizaFormlariList() {
    updateArizaBadges();
    populateArizaFormHatFilter();

    const container = document.getElementById("ariza-formlari-list-container");
    if (!container) return;
    container.innerHTML = "";

    const fHat = document.getElementById("filter-ariza-hat") ? document.getElementById("filter-ariza-hat").value : "";
    const search = (document.getElementById("search-ariza-form") ? document.getElementById("search-ariza-form").value : "").toLowerCase().trim();

    let list = arizalar.filter(a => {
        const isAcik = (a.durum !== "Tamamlandı");
        const durumOk = (arizaFormCurrentView === 'acik') ? isAcik : !isAcik;
        if (!durumOk) return false;
        if (formSourceFilter === 'operator') return isOperatorKayit(a);
        if (formSourceFilter === 'bakim') return !isOperatorKayit(a);
        return true;
    });

    if (fHat) {
        list = list.filter(a => a.hat === fHat);
    }

    if (search) {
        list = list.filter(a => 
            (a.id && a.id.toLowerCase().includes(search)) ||
            (a.makine && a.makine.toLowerCase().includes(search)) ||
            (a.hat && a.hat.toLowerCase().includes(search)) ||
            (a.bildiren && a.bildiren.toLowerCase().includes(search)) ||
            (a.bakimci && a.bakimci.toLowerCase().includes(search)) ||
            (a.tanim && a.tanim.toLowerCase().includes(search)) ||
            (a.neden && a.neden.toLowerCase().includes(search))
        );
    }

    // En son açılan/müdahale edilen en üstte
    const displayList = [...list].reverse();

    if (displayList.length === 0) {
        const bosMesaj = (arizaFormCurrentView === 'acik') 
            ? 'Tebrikler! Şu anda açık veya beklemede olan arıza bildirimi bulunmuyor.' 
            : 'Henüz tamamlanmış (kapalı) arıza kaydı bulunmuyor.';
        const bosIkon = (arizaFormCurrentView === 'acik') ? 'fa-circle-check text-emerald-500' : 'fa-inbox text-slate-400';
        
        container.innerHTML = `
            <div class="card p-8 text-center space-y-2">
                <i class="fa-solid ${bosIkon} text-3xl"></i>
                <p class="text-xs font-bold text-slate-700">${bosMesaj}</p>
            </div>
        `;
        return;
    }

    displayList.forEach(a => {
        const isAcik = (a.durum !== "Tamamlandı");
        const cardBorder = isAcik ? 'border-rose-300 bg-rose-50/30' : 'border-slate-200 bg-white';
        const statusBadge = isAcik
            ? `<span class="bg-rose-600 text-white text-[10px] px-2.5 py-1 rounded-full font-bold flex items-center space-x-1 badge-pulse">
                 <i class="fa-solid fa-triangle-exclamation"></i>
                 <span>AÇIK / BEKLİYOR</span>
               </span>`
            : `<span class="bg-emerald-700 text-white text-[10px] px-2.5 py-1 rounded-full font-bold flex items-center space-x-1">
                 <i class="fa-solid fa-circle-check"></i>
                 <span>KAPALI (TAMAMLANDI)</span>
               </span>`;

        const isOp = isOperatorKayit(a);
        const kaynakBadge = isOp
            ? `<span class="bg-amber-500 text-white text-[10px] px-2 py-1 rounded-full font-bold">OPERATÖR</span>`
            : `<span class="bg-slate-700 text-white text-[10px] px-2 py-1 rounded-full font-bold">BAKIM</span>`;

        const silBtn = canDeleteAriza()
            ? `<button type="button" data-ariza-id="${String(a.id).replace(/"/g, '&quot;')}" onclick="deleteArizaKayit(this.getAttribute('data-ariza-id'))" class="px-2.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs sharp-box flex items-center space-x-1 shadow-sm" title="Sil (sadece Mehmet)">
                 <i class="fa-solid fa-trash"></i><span>Sil</span>
               </button>`
            : '';
        const aksiyonButonu = isAcik
            ? `<div class="flex flex-wrap gap-1.5 justify-end">
                 <button onclick="openArizaKapatModal('${a.id}')" class="px-3.5 py-2 btn-green-black font-bold text-xs sharp-box flex items-center space-x-1.5 shadow-sm">
                   <i class="fa-solid fa-wrench"></i>
                   <span>Müdahale Et & Kapat</span>
                 </button>
                 ${silBtn}
               </div>`
            : `<div class="flex flex-wrap gap-1.5 items-center justify-end">
                 <span class="text-[11px] text-slate-600 font-medium flex items-center space-x-1">
                   <i class="fa-solid fa-clock-rotate-left text-slate-400"></i>
                   <span>Duruş: <b class="text-indigo-900">${a.durus || 0} dk</b></span>
                 </span>
                 ${silBtn}
               </div>`;

        const parcaBilgi = (a.parcaKod && a.parcaKod !== "-")
            ? `<span class="bg-amber-100 text-amber-900 px-2 py-0.5 sharp-box text-[10px] font-bold">Parça: ${a.parcaKod} (${a.miktar || 1} ad.)</span>`
            : `<span class="text-slate-400 text-[10px]">Parça Kullanılmadı</span>`;

        container.innerHTML += `
            <div class="p-4 rounded-xl border ${cardBorder} shadow-sm space-y-2.5 transition hover:shadow-md hover:border-slate-300">
                <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pb-2 border-b border-slate-200">
                    <div class="flex items-center space-x-2">
                        <span class="font-mono font-bold text-xs text-slate-900 bg-slate-100 px-2 py-0.5 sharp-box border border-slate-300">${a.id}</span>
                        <span class="font-bold text-xs text-slate-800">${a.hat}</span>
                        <span class="text-slate-400">/</span>
                        <span class="font-bold text-xs text-emerald-800">${a.makine}</span>
                        <span class="bg-slate-100 text-slate-600 text-[10px] px-2 py-0.5 sharp-box">${a.sinif || 'Genel'}</span>
                    </div>
                    <div class="flex items-center space-x-2 flex-wrap justify-end">
                        ${kaynakBadge}
                        ${statusBadge}
                    </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <div>
                        <span class="text-[10px] text-slate-500 block">Bildiren Kişi</span>
                        <b class="text-slate-800">${a.bildiren || '-'}</b>
                    </div>
                    <div>
                        <span class="text-[10px] text-slate-500 block">Müdahale Eden Bakımcı</span>
                        <b class="text-emerald-900">${a.bakimci || 'Beklemede'}</b>
                    </div>
                    <div>
                        <span class="text-[10px] text-slate-500 block">Kayıt / Başlangıç Zamanı</span>
                        <span class="text-slate-700 font-mono text-[11px]">${(a.baslangic || '').replace('T', ' ')}</span>
                    </div>
                </div>

                <div class="bg-slate-50 p-2.5 sharp-box border border-slate-200 text-xs space-y-1">
                    <div>
                        <b class="text-slate-700">Bildirim / Arıza Tanımı:</b>
                        <span class="text-slate-900 font-normal ml-1">${a.tanim || '-'}</span>
                    </div>
                    ${renderGorselThumbnails(a.gorseller)}
                    ${(!isAcik && a.neden) ? `
                    <div>
                        <b class="text-emerald-800">Yapılan İşlem & Kök Neden:</b>
                        <span class="text-slate-900 font-normal ml-1">${a.neden}</span>
                    </div>` : ''}
                </div>

                <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pt-1 text-xs">
                    <div class="flex items-center space-x-2">
                        ${parcaBilgi}
                    </div>
                    <div>
                        ${aksiyonButonu}
                    </div>
                </div>
            </div>
        `;
    });
}

// ==========================================
// AÇIK ARIZAYI KAPATMA MODALI İŞLEMLERİ
// ==========================================
function openArizaKapatModal(arizaId) {
    const a = arizalar.find(x => x.id === arizaId);
    if (!a) return;

    document.getElementById("kapat-ariza-id").value = a.id;
    document.getElementById("modal-kapat-subtitle").innerText = `Arıza No: ${a.id} (${a.hat} - ${a.makine})`;
    document.getElementById("kapat-info-hatmakine").innerText = `${a.hat} / ${a.makine}`;
    document.getElementById("kapat-info-bildiren").innerText = a.bildiren || '-';
    document.getElementById("kapat-info-tanim").innerText = a.tanim || '-';

    document.getElementById("kapat-bakimci").value = currentUser ? currentUser.fullname : "Bakımcı";
    document.getElementById("kapat-sinif").value = a.sinif || "Mekanik";

    const nowStr = new Date().toISOString().slice(0, 16);
    document.getElementById("kapat-bitis").value = nowStr;

    // Duruş süresini hesapla
    if (a.baslangic) {
        const diff = Math.round((new Date(nowStr) - new Date(a.baslangic)) / (1000 * 60));
        document.getElementById("kapat-durus").value = (diff >= 0) ? diff : 0;
    } else {
        document.getElementById("kapat-durus").value = 15;
    }

    // Yedek parça dropdown'ını doldur
    const selectParca = document.getElementById("kapat-parca");
    selectParca.innerHTML = '<option value="">-- Parça Kullanılmadı (Sadece İşçilik/Ayar) --</option>';
    parcalar.forEach(p => {
        selectParca.innerHTML += `<option value="${p.kod}">${p.kod} | ${p.ad} (Stok: ${p.stok})</option>`;
    });

    document.getElementById("kapat-miktar").value = 1;
    document.getElementById("kapat-neden").value = "";

    const modal = document.getElementById("modal-ariza-kapat");
    modal.classList.remove("hidden");
    modal.classList.add("flex");
}

function closeArizaKapatModal() {
    const modal = document.getElementById("modal-ariza-kapat");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
}

function calculateKapatDowntime() {
    const id = document.getElementById("kapat-ariza-id").value;
    const a = arizalar.find(x => x.id === id);
    const bitis = document.getElementById("kapat-bitis").value;
    if (a && a.baslangic && bitis) {
        const diff = Math.round((new Date(bitis) - new Date(a.baslangic)) / (1000 * 60));
        if (diff >= 0) document.getElementById("kapat-durus").value = diff;
    }
}

async function handleArizaKapatSubmit(e) {
    e.preventDefault();
    const id = document.getElementById("kapat-ariza-id").value;
    const a = arizalar.find(x => x.id === id);
    if (!a) return;

    const bakimci = document.getElementById("kapat-bakimci").value.trim();
    const sinif = document.getElementById("kapat-sinif").value;
    const bitis = document.getElementById("kapat-bitis").value;
    const kapatDurusVar = document.querySelector('input[name="kapat-durus-var"]:checked');
    const durus = (kapatDurusVar && kapatDurusVar.value === "evet")
        ? (parseInt(document.getElementById("kapat-durus").value, 10) || 0)
        : 0;
    const parcaKod = document.getElementById("kapat-parca").value;
    const miktar = parseInt(document.getElementById("kapat-miktar").value) || 1;
    const neden = document.getElementById("kapat-neden").value.trim();

    let parcaAd = "-";
    if (parcaKod) {
        const p = parcalar.find(x => x.kod === parcaKod);
        if (p) {
            parcaAd = p.ad;
            if (p.stok < miktar) {
                if (!confirm(`Uyarı: Stok (${p.stok}) çıkıştan (${miktar}) az! Devam edilsin mi?`)) return;
            }
            p.stok -= miktar;
        }
    }

    // Arıza kaydını güncelle ve KAPAT
    a.bakimci = bakimci;
    a.sinif = sinif;
    a.bitis = bitis;
    a.durus = durus;
    a.durum = "Tamamlandı";
    a.parcaKod = parcaKod || "-";
    a.parcaAd = parcaAd;
    a.miktar = parcaKod ? miktar : 0;
    a.neden = neden;

    saveState();
    try { syncPush(true); } catch (e) {}
    try { updateArizaBadges(); } catch (e) {}
    closeArizaKapatModal();

    // 3 Yöneticiye Kapatma Bildirim Maili Gönder
    await sendArizaEmailNotification(a);

    alert(`✅ ${id} nolu arıza başarıyla TAMAMLANDI ve KAPATILDI!\n📦 Stok güncellendi.\n📧 Yöneticilere e-posta arka planda gönderildi:\n• mehmet.deniz@vesuvius.com\n\n• hasan.atli@vesuvius.com`);

    // Listeyi yeniden yükle
    renderArizaFormlariList();
}

function initApp() {
    if (currentUser) {
        const auth = document.getElementById("auth-screen");
        if (auth) {
            auth.classList.add("hidden");
            auth.style.display = "none";
        }
        const info = document.getElementById("header-user-info");
        if (info) info.innerText = `${currentUser.fullname || currentUser.username} (${currentUser.role || "Bakımcı"})`;
        
        try { switchTab('anasayfa'); } catch (e) { console.warn(e); }
        try { renderHatSelectionButtons(); } catch (e) { console.warn(e); }
        try { updateArizaBadges(); } catch (e) { console.warn(e); }
        try { populateDropdowns(); } catch (e) { console.warn(e); }
        try { renderStokTable(); } catch (e) { console.warn(e); }

        // Görünüm (mobil/masaüstü) artık tema tercihlerinden yönetiliyor (dt-prefs)
        try { window.PortalShell && PortalShell.onLogin(); } catch (e) {}
    } else {
        const auth = document.getElementById("auth-screen");
        if (auth) {
            auth.classList.remove("hidden");
            auth.style.display = "";
        }
    }
}


// ==========================================
// GİRİŞ EKRANI MOD DEĞİŞTİRME & OPERATÖR TALEP
// ==========================================
function showAuthView(view) {
    const boxArea = document.getElementById("auth-selection-boxes");
    const formOp = document.getElementById("auth-form-operator");
    const formBak = document.getElementById("auth-form-bakim");

    function hideEl(el) {
        if (!el) return;
        el.classList.add("hidden");
        el.style.display = "none";
    }
    function showEl(el, display) {
        if (!el) return;
        el.classList.remove("hidden");
        el.style.display = display || "";
    }

    const formSf = document.getElementById("auth-form-safety");
    const formOn = document.getElementById("auth-form-oneri");
    if (view === "oneri") {
        try { renderOneriAlicilari(); } catch (e) {}
        hideEl(boxArea); hideEl(formOp); hideEl(formBak); hideEl(formSf);
        showEl(formOn, "block");
        const a = document.getElementById("on-ad");
        if (a && !a.value && currentUser && currentUser.fullname) a.value = currentUser.fullname;
        return;
    }
    hideEl(formOn);
    if (view === "boxes" && typeof oneriFromApp !== "undefined" && oneriFromApp && currentUser) {
        // Bakım içinden açılan form kapandı → portala geri dön
        oneriFromApp = false;
        const auth = document.getElementById("auth-screen");
        if (auth) { auth.classList.add("hidden"); auth.style.display = "none"; }
        try { if (isPaneVisible("tab-safety")) renderSafetyPage(); } catch (e) {}
        try { renderFabrikaOnerileri(); } catch (e) {}
    }
    if (view === "boxes") {
        showEl(boxArea, "");
        hideEl(formOp);
        hideEl(formBak);
        hideEl(formSf);
    } else if (view === "operator") {
        hideEl(boxArea);
        showEl(formOp, "block");
        hideEl(formBak);
        hideEl(formSf);
        try { populateOperatorHats(); } catch (e) {}
    } else if (view === "safety") {
        hideEl(boxArea);
        hideEl(formOp);
        hideEl(formBak);
        showEl(formSf, "block");
        try { populateSafetyHats(); } catch (e) {}
    } else if (view === "bakim") {
        hideEl(boxArea);
        hideEl(formOp);
        hideEl(formSf);
        showEl(formBak, "block");
        const uInput = document.getElementById("login-user");
        if (uInput) setTimeout(() => uInput.focus(), 50);
    }
}

function populateSafetyHats() {
    const sel = document.getElementById("sf-hat");
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = '<option value="">-- Hat Seçiniz --</option>';
    (FABRIKA_HATLARI || []).forEach(function (h) {
        sel.innerHTML += '<option value="' + h + '">' + h + '</option>';
    });
    if (cur) sel.value = cur;
    updateMakineDropdown('sf-hat', 'sf-makine');
}

async function handleSafetySubmit(e) {
    e.preventDefault();
    const ad = (document.getElementById("sf-ad").value || "").trim();
    const bolum = (document.getElementById("sf-bolum").value || "").trim();
    const hat = document.getElementById("sf-hat").value || "";
    const makine = document.getElementById("sf-makine").value || "";
    const uygun = (document.getElementById("sf-uygun").value || "").trim();
    const uygunsuz = (document.getElementById("sf-uygunsuz").value || "").trim();
    const oneri = (document.getElementById("sf-oneri").value || "").trim();

    if (!ad || !bolum || !hat || !makine) {
        alert("Ad soyad, bölüm, hat ve makine zorunludur.");
        return;
    }
    if (!uygun && !uygunsuz && !oneri) {
        alert("En az bir alan doldurun: uygun olaylar, uygunsuz olaylar veya öneriler.");
        return;
    }

    const id = "SA-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
    const nowStr = new Date().toISOString().slice(0, 16);

    let gorseller = [];
    try { gorseller = await collectFormImages("sf-gorsel"); } catch (err) { gorseller = []; }

    const kayit = {
        id: id,
        tarih: nowStr,
        ad: ad,
        bolum: bolum,
        hat: hat,
        makine: makine,
        uygunOlaylar: uygun,
        uygunsuzOlaylar: uygunsuz,
        oneriler: oneri,
        gorseller: gorseller
    };

    safetyAudits.push(kayit);
    saveState();
    try { syncPush(true); } catch (e2) {}
    try { renderSafetyAuditList(); } catch (e3) {}

    const subject = "[FOSECO SAFETY AUDIT] " + id + " - " + hat + " / " + makine;
    const bodyText =
"FOSECO SAFETY AUDIT FORMU\n\n" +
"KAYIT NO: " + id + "\n" +
"TARİH: " + nowStr.replace("T", " ") + "\n" +
"ADI SOYADI: " + ad + "\n" +
"ÇALIŞTIĞI BÖLÜM: " + bolum + "\n" +
"DENETLENEN HAT: " + hat + "\n" +
"MAKİNE: " + makine + "\n" +
"--------------------------------------------------\n" +
"GÖRDÜĞÜ UYGUN OLAYLAR:\n" + (uygun || "-") + "\n\n" +
"GÖRDÜĞÜ UYGUNSUZ OLAYLAR:\n" + (uygunsuz || "-") + "\n\n" +
"ÖNERİLERİ:\n" + (oneri || "-") + "\n" +
"--------------------------------------------------\n" +
(gorseller.length ? ("Görsel eki: " + gorseller.length + " adet\n") : "Görsel yok\n") +
"\nBu form yalnızca damla.yaksi@vesuvius.com adresine iletilmiştir.";

    let mailSonuc = { ok: false };
    try {
        mailSonuc = await sendEmailBackground({
            subject: subject,
            body: bodyText,
            type: "safety-audit",
            to: "damla.yaksi@vesuvius.com",
            cc: [],
            attachments: gorseller.map(function (g, idx) {
                return { ad: (g.ad || ("audit_foto_" + (idx + 1) + ".jpg")), data: g.data, tip: g.tip || "image/jpeg" };
            })
        });
    } catch (err) { console.warn(err); }

    alert(mailSonuc && mailSonuc.ok
        ? "✅ Safety Audit formu kaydedildi ve Damla Yaksi'ye e-posta gönderildi."
        : "✅ Safety Audit formu kaydedildi.\nE-posta gecikebilir; Raporlar bölümünden Excel alabilirsiniz.");

    document.getElementById("auth-form-safety").reset();
    const prev = document.getElementById("sf-gorsel-preview");
    if (prev) prev.innerHTML = "";
    try { populateSafetyHats(); } catch (e4) {}
    showAuthView("boxes");
}


function populateOperatorHats() {
    const opHatSelect = document.getElementById("op-hat");
    if (!opHatSelect) return;
    opHatSelect.innerHTML = '<option value="">-- Hat Seçiniz --</option>';
    FABRIKA_HATLARI.forEach(h => {
        opHatSelect.innerHTML += `<option value="${h}">${h}</option>`;
    });
}


// ==========================================
// RESİM EKLEME (sıkıştır + önizleme + senkron)
// ==========================================
// Fotoğraf kuralları: yalnızca resim dosyası, en fazla 3 adet, her biri en fazla 1 MB (büyükse otomatik sıkıştırılır)
const GORSEL_MAX_ADET = 3;
const GORSEL_MAX_BAYT = 1024 * 1024;
// Sıkıştırma hedefi: 3 resim e-postanın ~2,5 MB sınırına birlikte sığsın diye her biri ~500 KB
const GORSEL_HEDEF_BAYT = 500 * 1024;
function _isImageFile(f) {
    if (!f) return false;
    if (f.type && f.type.indexOf("image/") === 0) return true;
    return /\.(jpe?g|png|gif|webp|bmp|heic|heif)$/i.test(f.name || "");
}
function _boyutYaz(b) { return b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB"; }
function _dataUrlBayt(d) { const i = d.indexOf(","); return Math.floor((d.length - i - 1) * 3 / 4); }

function previewFormImages(inputId, previewId) {
    const input = document.getElementById(inputId);
    const box = document.getElementById(previewId);
    if (!input || !box) return;
    box.innerHTML = "";
    const all = Array.from(input.files || []);
    const reddedilen = all.filter(function (f) { return !_isImageFile(f); });
    let files = all.filter(_isImageFile);
    const fazla = files.length > GORSEL_MAX_ADET;
    files = files.slice(0, GORSEL_MAX_ADET);
    // Seçimi yalnızca geçerli resimlerle sınırla
    if (reddedilen.length || fazla) {
        try {
            const dt = new DataTransfer();
            files.forEach(function (f) { dt.items.add(f); });
            input.files = dt.files;
        } catch (e) { if (!files.length) input.value = ""; }
    }
    files.forEach(function (f) {
        const url = URL.createObjectURL(f);
        const buyuk = f.size > GORSEL_MAX_BAYT;
        box.innerHTML += '<div class="relative">' +
            '<img src="' + url + '" class="h-16 w-16 object-cover rounded-lg border border-slate-200 shadow-sm" alt="önizleme">' +
            '<span class="absolute bottom-0.5 left-0.5 right-0.5 text-center text-[9px] font-bold rounded px-1 ' +
            (buyuk ? 'bg-amber-500 text-white' : 'bg-black/60 text-white') + '">' +
            _boyutYaz(f.size) + (buyuk ? ' → ≤1 MB' : '') + '</span></div>';
    });
    const uyari = [];
    if (reddedilen.length) uyari.push("Yalnızca resim dosyası eklenebilir. Eklenmeyen: " + reddedilen.map(function (f) { return f.name; }).join(", "));
    if (fazla) uyari.push("En fazla " + GORSEL_MAX_ADET + " resim eklenebilir. İlk " + GORSEL_MAX_ADET + " kullanılacak.");
    if (files.some(function (f) { return f.size > GORSEL_MAX_BAYT; })) uyari.push("1 MB'tan büyük resimler gönderilirken otomatik sıkıştırılacak.");
    if (reddedilen.length || fazla) alert(uyari.join("\n\n"));
}

function _canvasJpeg(img, w, h, q) {
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); // saydam PNG arka planı beyaz olsun
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", q);
}

function compressImageFile(file, maxW, quality) {
    var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    maxW = maxW || (isIOS ? 1280 : 1600);
    quality = quality || 0.8;
    return new Promise(function (resolve) {
        if (!_isImageFile(file)) { resolve(null); return; }
        const reader = new FileReader();
        reader.onload = function () {
            const img = new Image();
            img.onload = function () {
                let w = img.width, h = img.height;
                const oran = Math.min(1, maxW / Math.max(w, h));
                w = Math.max(1, Math.round(w * oran)); h = Math.max(1, Math.round(h * oran));
                let dataUrl = null;
                try {
                    // 1 MB altına inene kadar önce kaliteyi, sonra boyutu düşür
                    const kaliteler = [quality, 0.7, 0.6, 0.5, 0.4];
                    for (let tur = 0; tur < 8 && !dataUrl; tur++) {
                        for (let k = 0; k < kaliteler.length; k++) {
                            const d = _canvasJpeg(img, w, h, kaliteler[k]);
                            if (_dataUrlBayt(d) <= GORSEL_HEDEF_BAYT) { dataUrl = d; break; }
                        }
                        w = Math.max(1, Math.round(w * 0.75)); h = Math.max(1, Math.round(h * 0.75));
                    }
                } catch (e) { dataUrl = null; }
                if (!dataUrl) { resolve(null); return; }
                resolve({
                    ad: String(file.name || "foto").replace(/\.[^.]+$/, "") + ".jpg",
                    tip: "image/jpeg",
                    data: dataUrl,
                    boyut: _dataUrlBayt(dataUrl),
                    ts: new Date().toISOString()
                });
            };
            img.onerror = function () { resolve(null); };
            img.src = reader.result;
        };
        reader.onerror = function () { resolve(null); };
        reader.readAsDataURL(file);
    });
}

async function collectFormImages(inputId) {
    const input = document.getElementById(inputId);
    if (!input || !input.files || input.files.length === 0) return [];
    const files = Array.from(input.files).filter(_isImageFile).slice(0, GORSEL_MAX_ADET);
    const out = [], hatali = [];
    for (let i = 0; i < files.length; i++) {
        const c = await compressImageFile(files[i]);
        if (c && c.data) out.push(c); else hatali.push(files[i].name);
    }
    if (hatali.length) {
        alert("Şu resimler açılamadı ve eklenmedi: " + hatali.join(", ") +
            "\n\n(Telefon ayarında fotoğraf biçimini \"En Uyumlu / JPEG\" yapabilir veya ekran görüntüsü ekleyebilirsiniz.)");
    }
    return out;
}

function renderGorselThumbnails(gorseller) {
    if (!gorseller || !gorseller.length) return "";
    return '<div class="flex flex-wrap gap-2 mt-2">' + gorseller.map(function (g, i) {
        const src = (g && g.data) ? g.data : g;
        if (!src) return "";
        return '<img src="' + src + '" onclick="openGorselLightbox(this.src)" class="h-16 w-16 object-cover rounded-lg border border-slate-300 cursor-pointer hover:ring-2 hover:ring-emerald-500 shadow-sm" alt="foto ' + (i+1) + '" title="Büyüt">';
    }).join("") + "</div>";
}

function openGorselLightbox(src) {
    if (!src) return;
    let ov = document.getElementById("gorsel-lightbox");
    if (!ov) {
        ov = document.createElement("div");
        ov.id = "gorsel-lightbox";
        ov.className = "fixed inset-0 bg-black/80 z-[100] flex items-center justify-center p-4";
        ov.onclick = function () { ov.classList.add("hidden"); };
        ov.innerHTML = '<img id="gorsel-lightbox-img" class="max-h-[90vh] max-w-[95vw] rounded-xl shadow-2xl border border-white/20" alt="büyük görsel">';
        document.body.appendChild(ov);
    }
    document.getElementById("gorsel-lightbox-img").src = src;
    ov.classList.remove("hidden");
}


async function handleOperatorSubmit(e) {
    e.preventDefault();
    const ad = document.getElementById("op-ad").value.trim();
    const bolum = document.getElementById("op-bolum").value.trim();
    const tur = document.querySelector('input[name="op-tur"]:checked').value;
    const hat = document.getElementById("op-hat").value;
    const makine = document.getElementById("op-makine").value;
    const aciklama = document.getElementById("op-aciklama").value.trim();

    let prefix = "ONR-OP";
    if (tur === "Arıza Bildirimi") prefix = "ARZ-OP";
    else if (tur === "İSG Bildirimi") prefix = "ISG-OP";
    const id = prefix + "-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();

    const nowStr = new Date().toISOString().slice(0, 16);

    let sinifVal = "İyileştirme / Öneri";
    if (tur === "Arıza Bildirimi") sinifVal = "Genel / Tesis";
    else if (tur === "İSG Bildirimi") sinifVal = "İSG / İş Güvenliği";

    const yeniKayit = {
        id, hat, makine,
        sinif: sinifVal,
        bildiren: `${ad} (${bolum})`,
        bakimci: "Beklemede / Bakımcı Atanmadı",
        baslangic: nowStr,
        bitis: "",
        durus: 0,
        durum: "Açık",
        tanim: `[${tur.toUpperCase()}] ${aciklama}`,
        neden: `Operatör ${ad} tarafından iletildi. İnceleniyor.`,
        parcaKod: "-", parcaAd: "-", miktar: 0,
        kaynak: "operator",
        operatorAd: ad,
        operatorBolum: bolum,
        bildirimTuru: tur,
        aciklama: aciklama
    };

    try {
        yeniKayit.gorseller = await collectFormImages("op-gorsel");
    } catch (err) {
        yeniKayit.gorseller = [];
        console.warn(err);
    }
    arizalar.push(yeniKayit);
    saveState();
    try { syncPush(true); } catch (e) {}
    try { updateOperatorBadge(); } catch (e) {}
    try { updateArizaBadges(); } catch (e) {}

    // 3 Yönetici Adresine Mail Gönder (Ana Alıcı + Bilgi / CC)
    const subject = `[FOSECO OPERATÖR ${tur.toUpperCase()}] ${id} - ${hat} / ${makine}`;
    const bodyText =
`FOSECO OPERATÖR BİLDİRİMİ

BİLDİRİM NO: ${id}
BİLDİRİM TÜRÜ: ${tur}
OPERATÖR ADI: ${ad}
BÖLÜMÜ / VARDİYA: ${bolum}
İLGİLİ HAT: ${hat}
MAKİNE / İSTASYON: ${makine}
TARİH & SAAT: ${nowStr.replace('T', ' ')}
--------------------------------------------------
AÇIKLAMA / DETAY:
${aciklama}
--------------------------------------------------
${(yeniKayit.gorseller && yeniKayit.gorseller.length) ? ('Görsel sayısı: ' + yeniKayit.gorseller.length + ' (portalda görüntülenebilir)') : 'Görsel yok'}

BİLGİ VERİLEN KİŞİLER:
• mehmet.deniz@vesuvius.com
• hasan.atli@vesuvius.com
• hasan.yanardag@vesuvius.com
• alperen.yuce@vesuvius.com
• beytullah.kacar@vesuvius.com
${tur === "İSG Bildirimi" ? "• damla.yaksi@vesuvius.com\n" : ""}
Bu bildirim Foseco Bakım Portalı operatör girişinden otomatik (arka plan) gönderilmiştir.`;

    // iPhone: mail bitmeden ekran değişmesin (fetch iptal olmasın)
    let mailSonuc = { ok: false };
    try {
        const opCc = [
            "hasan.atli@vesuvius.com",
            "hasan.yanardag@vesuvius.com",
            "alperen.yuce@vesuvius.com",
            "beytullah.kacar@vesuvius.com"
        ];
        // İSG bildirimlerinde ek alıcı
        if (tur === "İSG Bildirimi") {
            opCc.push("damla.yaksi@vesuvius.com");
        }
        mailSonuc = await sendEmailBackground({
            subject,
            body: bodyText,
            type: tur === "İSG Bildirimi" ? "operator-isg" : "operator",
            to: "mehmet.deniz@vesuvius.com",
            cc: opCc,
            attachments: (yeniKayit.gorseller || []).map(function (g, i) {
                return { ad: (g.ad || ("operator_foto_" + (i+1) + ".jpg")), data: g.data, tip: g.tip || "image/jpeg" };
            })
        });
    } catch (mailErr) {
        console.warn(mailErr);
    }

    try { updateOperatorBadge(); } catch (e) {}
    const mailNotu = mailSonuc && mailSonuc.ok
        ? "Yöneticilere e-posta gönderildi."
        : "Kayıt alındı; e-posta gecikebilir (ağ/iPhone).";
    alert("✅ Teşekkürler " + ad + "!\n" + tur + " kaydınız (" + id + ") bakım ekibine iletildi.\n" + mailNotu);
    document.getElementById("auth-form-operator").reset();
    const opPrev = document.getElementById("op-gorsel-preview");
    if (opPrev) opPrev.innerHTML = "";
    showAuthView('boxes');
    updateMakineDropdown('op-hat', 'op-makine');
}


// ==========================================
// OPERATÖR BİLDİRİMLERİ LİSTESİ
// ==========================================
let operatorFilter = 'all';

function isOperatorRecord(a) {
    if (!a) return false;
    if (a.kaynak === 'operator') return true;
    const id = String(a.id || '');
    return id.startsWith('ARZ-OP') || id.startsWith('ONR-OP');
}

function setOperatorFilter(f) {
    operatorFilter = f || 'all';
    const map = {
        all: 'btn-op-filter-all',
        ariza: 'btn-op-filter-ariza',
        oneri: 'btn-op-filter-oneri',
        acik: 'btn-op-filter-acik'
    };
    Object.keys(map).forEach(k => {
        const el = document.getElementById(map[k]);
        if (!el) return;
        el.classList.toggle("on", k === operatorFilter);
    });
    renderOperatorBildirimleri();
}

function renderOperatorBildirimleri() {
    const container = document.getElementById("operator-bildirimleri-list");
    if (!container) return;

    let list = (arizalar || []).filter(isOperatorRecord);

    if (operatorFilter === 'ariza') {
        list = list.filter(a => String(a.id || '').startsWith('ARZ-OP') || (a.bildirimTuru && a.bildirimTuru.indexOf('Arıza') >= 0) || String(a.tanim || '').indexOf('ARIZA') >= 0);
    } else if (operatorFilter === 'oneri') {
        list = list.filter(a => String(a.id || '').startsWith('ONR-OP') || (a.bildirimTuru && a.bildirimTuru.indexOf('Öneri') >= 0) || String(a.sinif || '').indexOf('İyileştirme') >= 0);
    } else if (operatorFilter === 'acik') {
        list = list.filter(a => a.durum !== 'Tamamlandı');
    }

    // En yeni üstte
    list = [...list].reverse();

    const badge = document.getElementById("badge-operator-list-count");
    if (badge) badge.innerText = String(list.length);
    const menuBadge = document.getElementById("badge-menu-operator");
    if (menuBadge) {
        const allOp = (arizalar || []).filter(isOperatorRecord).length;
        menuBadge.innerText = String(allOp);
    }

    if (list.length === 0) {
        container.innerHTML = `
            <div class="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-8 text-center">
                <i class="fa-solid fa-inbox text-3xl text-slate-300 mb-2"></i>
                <p class="text-xs font-bold text-slate-600">Henüz operatör bildirimi yok.</p>
                <p class="text-[11px] text-slate-400 mt-1">Operatör girişinden yapılan arıza / öneri kayıtları burada listelenir.</p>
            </div>`;
        return;
    }

    container.innerHTML = list.map((a, i) => {
        const isAcik = a.durum !== 'Tamamlandı';
        const isOneri = String(a.id || '').startsWith('ONR-OP') || String(a.sinif || '').indexOf('İyileştirme') >= 0;
        const turLabel = isOneri ? 'Öneri / İyileştirme' : 'Arıza Bildirimi';
        const turColor = isOneri ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-rose-100 text-rose-900 border-rose-300';
        const statusColor = isAcik ? 'bg-rose-600 text-white' : 'bg-emerald-700 text-white';
        const statusText = isAcik ? 'AÇIK' : 'KAPALI';
        const tarih = (a.baslangic || '').replace('T', ' ');
        const metin = a.aciklama || a.tanim || '-';
        const cleanMetin = String(metin).replace(/^\[.*?\]\s*/, '');

        return `
        <div class="border border-slate-200 rounded-xl bg-white p-3.5 shadow-sm hover:border-emerald-400 transition">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div class="flex flex-wrap items-center gap-1.5">
                    <span class="font-mono text-[11px] font-bold bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">${a.id || '-'}</span>
                    <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${turColor}">${turLabel}</span>
                    <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${statusColor}">${statusText}</span>
                </div>
                <span class="text-[11px] text-slate-500 font-mono">${tarih}</span>
            </div>
            <div class="text-xs text-slate-800 space-y-1">
                <div><span class="text-slate-500">Operatör:</span> <b>${a.operatorAd || a.bildiren || '-'}</b>
                    ${a.operatorBolum ? `<span class="text-slate-400">· ${a.operatorBolum}</span>` : ''}</div>
                <div><span class="text-slate-500">Hat / Makine:</span> <b class="text-emerald-800">${a.hat || '-'}</b> <span class="text-slate-400">/</span> <b>${a.makine || '-'}</b></div>
                <div class="bg-slate-50 border border-slate-100 rounded-lg p-2.5 mt-1.5">
                    <div class="text-[10px] font-bold text-slate-500 uppercase mb-0.5">Bildirim Metni</div>
                    <div class="text-slate-900 font-medium leading-relaxed">${cleanMetin}</div>
                </div>
            </div>
            ${isAcik ? `
            <div class="mt-2.5 pt-2 border-t border-slate-100 flex justify-end">
                <button onclick="switchTab('ariza-formlari'); setArizaFormView('acik');" class="text-[11px] font-bold text-emerald-700 hover:text-emerald-900">
                    Arıza formlarında aç →
                </button>
            </div>` : ''}
        </div>`;
    }).join('');
}

function updateOperatorBadge() {
    const menuBadge = document.getElementById("badge-menu-operator");
    if (menuBadge) {
        menuBadge.innerText = String((arizalar || []).filter(isOperatorRecord).length);
    }
}



// ==========================================
// OTOMATİK SENKRON (telefon ↔ bilgisayar)
// Sunucudaki sync.php + data/store.json paylaşılır
// ==========================================
let dataUpdatedAt = localStorage.getItem("v27_updatedAt") || null;
let syncTimer = null;
let syncPushTimer = null;
let syncInFlight = false;
let lastSyncOk = false;

function getSyncUrl() {
    try {
        // Ortak veritabanı eski sunucudaki sync.php'dedir (bkz. js/data.js → API_BASE)
        const u = new URL("sync.php", API_BASE || window.location.href);
        return u.href;
    } catch (e) {
        return "sync.php";
    }
}

function setSyncStatus(text, ok) {
    const el = document.getElementById("sync-status");
    if (!el) return;
    el.innerText = text;
    el.className = "sync-status" + (ok === true ? " ok" : (ok === false ? " warn" : ""));
    try { window.PortalShell && PortalShell.onSync(text, ok); } catch (e) {}
}

function buildSyncPayload() {
    dataUpdatedAt = new Date().toISOString();
    return {
        version: 1,
        updatedAt: dataUpdatedAt,
        parcalar: parcalar || [],
        arizalar: arizalar || [],
        malzemeler: malzemeler || [],
        safetyAudits: safetyAudits || [],
        deletedArizaIds: deletedArizaIds || [],
        vardiyaDefteri: vardiyaDefteri || []
    };
}

function applyRemoteData(data, reason) {
    if (!data || typeof data !== "object") return false;
    let changed = false;

    function mergeArizalar(localArr, remoteArr) {
        const map = {};
        (localArr || []).forEach(function (item) {
            if (item && item.id) map[item.id] = item;
        });
        (remoteArr || []).forEach(function (item) {
            if (!item || !item.id) return;
            if (!map[item.id]) {
                map[item.id] = item;
                return;
            }
            var loc = map[item.id];
            var locDone = loc.durum === "Tamamlandı";
            var remDone = item.durum === "Tamamlandı";
            if (remDone && !locDone) {
                map[item.id] = item;
            } else if (locDone && !remDone) {
                // yerel kapalı kalsın
            } else {
                map[item.id] = Object.assign({}, loc, item);
            }
        });
        return Object.values(map);
    }

    function mergeParts(localArr, remoteArr) {
        const map = {};
        (localArr || []).forEach(function (p) { if (p && p.kod) map[p.kod] = p; });
        (remoteArr || []).forEach(function (p) {
            if (!p || !p.kod) return;
            map[p.kod] = map[p.kod] ? Object.assign({}, map[p.kod], p) : p;
        });
        return Object.values(map);
    }

    if (Array.isArray(data.parcalar) && data.parcalar.length > 0) {
        parcalar = (reason === "pull-merge") ? mergeParts(parcalar, data.parcalar) : data.parcalar;
        changed = true;
    }

    if (Array.isArray(data.deletedArizaIds)) {
        var dmap = {};
        (deletedArizaIds || []).forEach(function (id) { dmap[id] = true; });
        data.deletedArizaIds.forEach(function (id) { if (id) dmap[id] = true; });
        deletedArizaIds = Object.keys(dmap);
    }
    if (Array.isArray(data.arizalar)) {
        var mergedA = mergeArizalar(arizalar, data.arizalar);
        // Silinenler geri gelmesin
        var delMap = {};
        (deletedArizaIds || []).forEach(function (id) { delMap[id] = true; });
        arizalar = mergedA.filter(function (x) { return x && x.id && !delMap[x.id]; });
        changed = true;
    }

    if (Array.isArray(data.malzemeler)) {
        malzemeler = data.malzemeler;
        changed = true;
    }
    if (Array.isArray(data.safetyAudits)) {
        var smap = {};
        (safetyAudits || []).forEach(function (x) { if (x && x.id) smap[x.id] = x; });
        data.safetyAudits.forEach(function (x) { if (x && x.id) smap[x.id] = x; });
        safetyAudits = Object.values(smap);
        changed = true;
    }
    if (Array.isArray(data.vardiyaDefteri)) {
        var vmap = {};
        (vardiyaDefteri || []).forEach(function (x) { if (x && x.id) vmap[x.id] = x; });
        data.vardiyaDefteri.forEach(function (x) { if (x && x.id) vmap[x.id] = x; });
        vardiyaDefteri = Object.values(vmap);
        changed = true;
    }

    if (data.updatedAt) dataUpdatedAt = data.updatedAt;

    if (changed) {
        try { localStorage.setItem("v27_parts", JSON.stringify(parcalar)); } catch (e) {}
        try { localStorage.setItem("v26_faults", JSON.stringify(arizalar)); } catch (e) {}
        try { localStorage.setItem("v26_mats", JSON.stringify(malzemeler)); } catch (e) {}
        try { localStorage.setItem("v27_safety", JSON.stringify(safetyAudits)); } catch (e) {}
        try { localStorage.setItem("v27_deleted_ariza", JSON.stringify(deletedArizaIds || [])); } catch (e) {}
        try { localStorage.setItem("v27_vardiya", JSON.stringify(vardiyaDefteri || [])); } catch (e) {}
        try { localStorage.setItem("v27_updatedAt", dataUpdatedAt || ""); } catch (e) {}
        try { renderStokTable(); } catch (e) {}
        try { updateArizaBadges(); } catch (e) {}
        try { if (typeof updateOperatorBadge === "function") updateOperatorBadge(); } catch (e) {}
        try { renderDashboardKPIs(); } catch (e) {}
        try { if (typeof renderOperatorBildirimleri === "function") renderOperatorBildirimleri(); } catch (e) {}
        try { if (typeof renderArizaFormlariList === "function") renderArizaFormlariList(); } catch (e) {}
        try { renderFabrikaOnerileri(); } catch (e) {}
        try { updateSafetyBadge(); if (isPaneVisible("tab-safety")) renderSafetyPage(); } catch (e) {}
    }
    return changed;
}

async function syncPull() {
    if (location.protocol === "file:") {
        setSyncStatus("Senkron: yalnızca yerel (file://)", false);
        return;
    }
    try {
        const res = await fetch(getSyncUrl() + "?t=" + Date.now(), {
            method: "GET",
            cache: "no-store"
        });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const data = await res.json();
        lastSyncOk = true;
        const remoteAt = data.updatedAt ? Date.parse(data.updatedAt) : 0;
        const localAt = dataUpdatedAt ? Date.parse(dataUpdatedAt) : 0;
        const remoteHasAriza = Array.isArray(data.arizalar) && data.arizalar.length > 0;
        const remoteHasParts = Array.isArray(data.parcalar) && data.parcalar.length > 0;

        if (remoteAt && remoteAt > localAt) {
            applyRemoteData(data, "pull-merge");
            setSyncStatus("Senkron: güncellendi ✓", true);
        } else if (remoteHasAriza || remoteHasParts) {
            const changed = applyRemoteData(data, "pull-merge");
            if (changed) {
                setSyncStatus("Senkron: birleştirildi ✓", true);
                await syncPush(true);
            } else {
                setSyncStatus("Senkron: bağlı ✓", true);
            }
        } else if (!remoteAt && (!data.parcalar || data.parcalar.length === 0) && (parcalar && parcalar.length > 0)) {
            await syncPush(true);
        } else {
            setSyncStatus("Senkron: bağlı ✓", true);
        }
    } catch (err) {
        lastSyncOk = false;
        setSyncStatus("Senkron: yerel mod", false);
        console.warn("syncPull:", err);
    }
}

async function syncPush(force) {
    if (location.protocol === "file:") return;
    if (syncInFlight) return;
    syncInFlight = true;
    try {
        const payload = buildSyncPayload();
        const res = await fetch(getSyncUrl(), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const out = await res.json();
        if (out && out.updatedAt) dataUpdatedAt = out.updatedAt;
        try { localStorage.setItem("v27_updatedAt", dataUpdatedAt || ""); } catch (e) {}
        lastSyncOk = true;
        setSyncStatus("Senkron: kaydedildi ✓", true);
    } catch (err) {
        lastSyncOk = false;
        setSyncStatus("Senkron: sunucuya yazılamadı", false);
        console.warn("syncPush:", err);
    } finally {
        syncInFlight = false;
    }
}

function scheduleSyncPush() {
    if (syncPushTimer) clearTimeout(syncPushTimer);
    setSyncStatus("Senkron: kaydediliyor…", null);
    syncPushTimer = setTimeout(function () { syncPush(false); }, 400);
}


// ==========================================
// YEDEK AL / YEDEK YÜKLE (manuel)
// ==========================================
function exportFullBackup() {
    const payload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        updatedAt: dataUpdatedAt || new Date().toISOString(),
        source: "FOSECO Bakım Portalı",
        parcalar: parcalar || [],
        arizalar: arizalar || [],
        malzemeler: malzemeler || []
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "FOSECO_Yedek_" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    alert("✅ Yedek dosyası indirildi.");
}

function importFullBackup(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
        try {
            const data = JSON.parse(reader.result);
            if (!data || !Array.isArray(data.parcalar)) {
                alert("Geçersiz yedek dosyası.");
                event.target.value = "";
                return;
            }
            const nP = data.parcalar.length;
            const nA = Array.isArray(data.arizalar) ? data.arizalar.length : 0;
            if (!confirm("Yedek yüklensin mi?\n\n• " + nP + " malzeme\n• " + nA + " arıza\n\nMevcut verinin üzerine yazılır.")) {
                event.target.value = "";
                return;
            }
            parcalar = data.parcalar;
            if (Array.isArray(data.arizalar)) arizalar = data.arizalar;
            if (Array.isArray(data.malzemeler)) malzemeler = data.malzemeler;
            if (data.updatedAt) dataUpdatedAt = data.updatedAt;
            else dataUpdatedAt = new Date().toISOString();
            saveState();
            try { renderStokTable(); } catch (e) {}
            try { updateArizaBadges(); } catch (e) {}
            try { renderDashboardKPIs(); } catch (e) {}
            // Sunucuya da gönder
            try { scheduleSyncPush(); } catch (e) {}
            alert("✅ Yedek yüklendi.");
        } catch (err) {
            alert("Yedek okunamadı: " + (err.message || err));
        }
        event.target.value = "";
    };
    reader.readAsText(file, "UTF-8");
}


function startAutoSync() {
    syncPull();
    if (syncTimer) clearInterval(syncTimer);
    syncTimer = setInterval(syncPull, 12000);
    document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible") syncPull();
    });
}



function renderSafetyAuditList() {
    // Safety Audit listesi artık "Safety Audit & SİO" sayfasında (renderSafetyPage)
    try { updateSafetyBadge(); if (isPaneVisible("tab-safety")) renderSafetyPage(); } catch (e) {}
}

function exportSafetyAuditsExcel() {
    const list = (safetyAudits || []).filter(function (x) { return !isFabrikaOneri(x); });
    if (!list.length) {
        alert("İndirilecek Safety Audit kaydı yok.");
        return;
    }
    const rows = [
        ["Kayıt No", "Tarih", "Adı Soyadı", "Bölüm", "Hat", "Makine", "Uygun Olaylar", "Uygunsuz Olaylar", "Öneriler", "Görsel Sayısı"]
    ];
    list.forEach(function (k) {
        rows.push([
            k.id || "",
            String(k.tarih || "").replace("T", " "),
            k.ad || "",
            k.bolum || "",
            k.hat || "",
            k.makine || "",
            k.uygunOlaylar || "",
            k.uygunsuzOlaylar || "",
            k.oneriler || "",
            (k.gorseller && k.gorseller.length) ? k.gorseller.length : 0
        ]);
    });
    // SheetJS varsa xlsx, yoksa CSV
    if (typeof XLSX !== "undefined") {
        const ws = XLSX.utils.aoa_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Safety Audit");
        XLSX.writeFile(wb, "FOSECO_Safety_Audit_" + new Date().toISOString().slice(0, 10) + ".xlsx");
    } else {
        const csv = rows.map(function (r) {
            return r.map(function (c) {
                const s = String(c).replace(/"/g, '""');
                return '"' + s + '"';
            }).join(";");
        }).join("\n");
        const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "FOSECO_Safety_Audit_" + new Date().toISOString().slice(0, 10) + ".csv";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }
}



// ==========================================
// VARDİYA DEFTERİ
// ==========================================
function setVdVardiya(v) {
    vdSeciliVardiya = v || "11-7";
    document.querySelectorAll(".vd-v-btn").forEach(function (btn) {
        var active = btn.getAttribute("data-v") === vdSeciliVardiya;
        btn.classList.toggle("on", active);
    });
    loadVdDefter();
}

function initVardiyaDefteri() {
    var sel = document.getElementById("vd-bakimci");
    if (sel) {
        var cur = sel.value;
        sel.innerHTML = "";
        (USERS || []).forEach(function (u) {
            sel.innerHTML += '<option value="' + u.fullname + '">' + u.fullname + '</option>';
        });
        if (currentUser && currentUser.fullname) {
            sel.value = currentUser.fullname;
        } else if (cur) {
            sel.value = cur;
        }
    }
    var tar = document.getElementById("vd-tarih");
    if (tar && !tar.value) {
        var d = new Date();
        tar.value = d.toISOString().slice(0, 10);
    }
    setVdVardiya(vdSeciliVardiya || "11-7");
    renderVdGecmis();
}

function getVdKey() {
    var tarih = (document.getElementById("vd-tarih") || {}).value || "";
    var bakimci = (document.getElementById("vd-bakimci") || {}).value || "";
    return { tarih: tarih, vardiya: vdSeciliVardiya, bakimci: bakimci };
}

function findVdKayit() {
    var k = getVdKey();
    return (vardiyaDefteri || []).find(function (x) {
        return x.tarih === k.tarih && x.vardiya === k.vardiya && x.bakimci === k.bakimci;
    }) || null;
}

function loadVdDefter() {
    var kayit = findVdKayit();
    var maddeler = kayit && Array.isArray(kayit.maddeler) ? kayit.maddeler.slice() : [];
    window._vdMaddeler = maddeler;
    renderVdMaddeList();
    renderVdGecmis();
}

function renderVdMaddeList() {
    var box = document.getElementById("vd-madde-list");
    var cnt = document.getElementById("vd-madde-count");
    var list = window._vdMaddeler || [];
    if (cnt) cnt.innerText = list.length + " madde";
    if (!box) return;
    if (!list.length) {
        box.innerHTML = '<p class="text-[11px] text-slate-400 italic">Henüz madde yok. Aşağıdan ekleyin.</p>';
        return;
    }
    box.innerHTML = list.map(function (m, i) {
        var text = (typeof m === "string") ? m : (m.text || "");
        var done = (typeof m === "object" && m.done) ? true : false;
        return '<div class="flex items-start gap-2 p-2 rounded-lg border border-slate-200 bg-slate-50">' +
            '<button type="button" onclick="toggleVdMadde(' + i + ')" class="mt-0.5 w-5 h-5 rounded border flex items-center justify-center ' +
            (done ? 'bg-emerald-500 border-emerald-600 text-white' : 'bg-white border-slate-300') + '">' +
            (done ? '<i class="fa-solid fa-check text-[10px]"></i>' : '') + '</button>' +
            '<span class="flex-1 text-xs ' + (done ? 'line-through text-slate-400' : 'text-slate-800') + '">' +
            '<b class="text-violet-700">' + (i + 1) + '.</b> ' + text.replace(/</g, "&lt;") + '</span>' +
            '<button type="button" onclick="removeVdMadde(' + i + ')" class="text-rose-500 hover:text-rose-700 text-xs px-1" title="Sil"><i class="fa-solid fa-xmark"></i></button>' +
            '</div>';
    }).join("");
}

function addVdMadde() {
    var inp = document.getElementById("vd-madde-input");
    if (!inp) return;
    var t = (inp.value || "").trim();
    if (!t) return;
    if (!window._vdMaddeler) window._vdMaddeler = [];
    window._vdMaddeler.push({ text: t, done: false, ts: new Date().toISOString() });
    inp.value = "";
    renderVdMaddeList();
    inp.focus();
}

function toggleVdMadde(i) {
    if (!window._vdMaddeler || !window._vdMaddeler[i]) return;
    var m = window._vdMaddeler[i];
    if (typeof m === "string") {
        window._vdMaddeler[i] = { text: m, done: true, ts: new Date().toISOString() };
    } else {
        m.done = !m.done;
    }
    renderVdMaddeList();
}

function removeVdMadde(i) {
    if (!window._vdMaddeler) return;
    window._vdMaddeler.splice(i, 1);
    renderVdMaddeList();
}

function clearVdMaddeler() {
    if (!confirm("Tüm maddeler temizlensin mi?")) return;
    window._vdMaddeler = [];
    renderVdMaddeList();
}

function saveVdDefter() {
    var k = getVdKey();
    if (!k.tarih) { alert("Tarih seçin."); return; }
    if (!k.bakimci) { alert("Bakımcı seçin."); return; }
    if (!k.vardiya) { alert("Vardiya seçin."); return; }
    var maddeler = window._vdMaddeler || [];
    if (!maddeler.length) {
        if (!confirm("Madde yok. Boş defter kaydedilsin mi?")) return;
    }
    var existing = findVdKayit();
    var id = existing ? existing.id : ("VD-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 5).toUpperCase());
    var kayit = {
        id: id,
        tarih: k.tarih,
        vardiya: k.vardiya,
        bakimci: k.bakimci,
        maddeler: maddeler,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser ? (currentUser.fullname || currentUser.username) : ""
    };
    if (existing) {
        vardiyaDefteri = vardiyaDefteri.map(function (x) { return x.id === id ? kayit : x; });
    } else {
        vardiyaDefteri.push(kayit);
    }
    saveState();
    try { syncPush(true); } catch (e) {}
    renderVdGecmis();
    alert("Vardiya defteri kaydedildi.\\n" + k.tarih + " · " + k.vardiya + " · " + k.bakimci + "\\n" + maddeler.length + " madde");
}

function renderVdGecmis() {
    var box = document.getElementById("vd-gecmis");
    if (!box) return;
    var list = (vardiyaDefteri || []).slice().sort(function (a, b) {
        return String(b.tarih || "").localeCompare(String(a.tarih || "")) || String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
    }).slice(0, 30);
    if (!list.length) {
        box.innerHTML = '<p class="text-slate-400 italic">Kayıt yok</p>';
        return;
    }
    box.innerHTML = list.map(function (k) {
        var n = (k.maddeler || []).length;
        var done = (k.maddeler || []).filter(function (m) { return m && m.done; }).length;
        return '<button type="button" onclick="openVdKayit(\'' + k.tarih + '\',\'' + k.vardiya + '\',\'' + String(k.bakimci).replace(/'/g, "") + '\')" class="w-full text-left p-2.5 rounded-lg border border-slate-200 hover:border-violet-400 hover:bg-violet-50 transition">' +
            '<div class="flex justify-between gap-2">' +
            '<span class="font-bold text-violet-900">' + k.tarih + ' · ' + k.vardiya + '</span>' +
            '<span class="text-[10px] text-slate-500">' + done + '/' + n + ' tamam</span>' +
            '</div>' +
            '<div class="text-slate-600 mt-0.5">' + (k.bakimci || "") + '</div>' +
            '</button>';
    }).join("");
}

function openVdKayit(tarih, vardiya, bakimci) {
    var tar = document.getElementById("vd-tarih");
    var bak = document.getElementById("vd-bakimci");
    if (tar) tar.value = tarih;
    if (bak) bak.value = bakimci;
    setVdVardiya(vardiya);
}


// ==========================================
// SAFETY AUDIT & SİO SAYFASI (özet grafikleri + alt sayfalar)
// ==========================================
let sfView = "ozet", sfRange = "tumu", sfCharts = {};
const SF_AYLAR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

function isPaneVisible(id) { const el = document.getElementById(id); return !!(el && !el.classList.contains("hidden") && el.style.display !== "none"); }
function _sfDate(s) { if (!s) return null; const d = new Date(String(s).replace(" ", "T")); return isNaN(d) ? null : d; }
function sfAuditler() { return (safetyAudits || []).filter(function (x) { return x && !isFabrikaOneri(x); }); }
function sfSiolar() { return (arizalar || []).filter(function (a) { return a && a.bildirimTuru === "İSG Bildirimi"; }); }
function sfAuditTarih(k) { return _sfDate(k.tarih); }
function sfSioTarih(a) { return _sfDate(a.baslangic || a.tarih); }
function sfUygunsuzMu(k) { const t = String(k.uygunsuzOlaylar || "").trim(); return !!t && t !== "-"; }
function sfAcikMi(a) { return a.durum !== "Tamamlandı"; }
// Audit uygunsuzluğu: aksiyonDurum "Yapıldı" değilse açık sayılır
function sfBulguYapildiMi(k) { return k.aksiyonDurum === "Yapıldı"; }

function _ayBasi(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
// Seçili aralık: { bas, bit } (bit dahil, gün sonu). "Tümü"nde bas = ilk kayıt.
function _sfAralik() {
    const now = new Date();
    let bas = null, bit = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    if (sfRange === "bu-ay") bas = new Date(now.getFullYear(), now.getMonth(), 1);
    else if (sfRange === "son-3") bas = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    else if (sfRange === "bu-yil") bas = new Date(now.getFullYear(), 0, 1);
    else if (sfRange === "ozel") {
        const b = (document.getElementById("sf-bas") || {}).value, e = (document.getElementById("sf-bit") || {}).value;
        if (b) bas = new Date(b + "T00:00:00");
        if (e) bit = new Date(e + "T23:59:59");
    }
    return { bas, bit };
}
function _sfFiltre(list, tarihFn) {
    const r = _sfAralik();
    return list.filter(function (x) { const d = tarihFn(x); if (!d) return !r.bas; return (!r.bas || d >= r.bas) && d <= r.bit; });
}

function updateSafetyBadge() {
    const b = document.getElementById("badge-menu-safety");
    if (b) b.innerText = String(sfAuditler().length + sfSiolar().filter(sfAcikMi).length);
}

function setSafetyView(v, filtre) {
    sfView = v || "ozet";
    document.querySelectorAll("#sf-tabs button").forEach(function (b) { b.classList.toggle("on", b.dataset.sf === sfView); });
    ["ozet", "audit", "sio", "katilim"].forEach(function (k) {
        const el = document.getElementById("sf-view-" + k);
        if (el) el.classList.toggle("hidden", k !== sfView);
    });
    if (filtre !== undefined) {
        const sel = document.getElementById(v === "sio" ? "sf-filter-sio" : "sf-filter-audit");
        if (sel) sel.value = filtre;
    }
    renderSafetyPage();
}

function setSafetyRange(r) {
    sfRange = r || "tumu";
    document.querySelectorAll("#sf-range .chip").forEach(function (b) { b.classList.toggle("on", b.dataset.r === sfRange); });
    const oz = document.getElementById("sf-ozel");
    if (oz) oz.classList.toggle("hidden", sfRange !== "ozel");
    if (sfRange === "ozel") {
        const b = document.getElementById("sf-bas"), e = document.getElementById("sf-bit"), now = new Date();
        const iso = function (d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
        if (b && !b.value) b.value = iso(new Date(now.getFullYear(), now.getMonth() - 5, 1));
        if (e && !e.value) e.value = iso(now);
    }
    renderSafetyPage();
}

function _sfRenkler() {
    const dark = getComputedStyle(document.documentElement).getPropertyValue("--is-dark").trim() === "1";
    // Doğrulanmış palet (renk körlüğü ve kontrast kontrolünden geçti)
    return dark ? { audit: "#7d7aff", sio: "#d9731a", yuzey: "#2a2a2c", grid: "rgba(84,84,88,.45)", yazi: "rgba(235,235,245,.72)" }
                : { audit: "#5856d6", sio: "#c4620a", yuzey: "#fff4c2", grid: "rgba(60,60,67,.10)", yazi: "rgba(60,60,67,.78)" };
}

function _sfChart(id, config) {
    if (typeof Chart === "undefined") return;
    if (sfCharts[id]) { try { sfCharts[id].destroy(); } catch (e) {} }
    const el = document.getElementById(id);
    if (!el) return;
    sfCharts[id] = new Chart(el.getContext("2d"), config);
}

function renderSafetyPage() {
    updateSafetyBadge();
    const audits = _sfFiltre(sfAuditler(), sfAuditTarih);
    const siolar = _sfFiltre(sfSiolar(), sfSioTarih);
    const set = function (id, v) { const el = document.getElementById(id); if (el) el.innerText = String(v); };
    set("sf-tab-audit", audits.length); set("sf-tab-sio", siolar.length);
    set("sf-kpi-audit", audits.length); set("sf-kpi-uygunsuz", audits.filter(sfUygunsuzMu).length);
    set("sf-kpi-sio", siolar.length); set("sf-kpi-sio-acik", siolar.filter(sfAcikMi).length);
    const r = _sfAralik(), fmt = function (d) { return d ? d.toLocaleDateString("tr-TR") : ""; };
    const yazi = document.getElementById("sf-aralik-yazi");
    if (yazi) yazi.innerText = r.bas ? (fmt(r.bas) + " – " + fmt(r.bit)) : ("Tüm kayıtlar (" + fmt(r.bit) + " tarihine kadar)");
    _sfDurum(audits, siolar);
    if (sfView === "ozet") _sfOzet(audits, siolar);
    else if (sfView === "audit") _sfAuditListe(audits);
    else if (sfView === "katilim") _sfKatilim(audits);
    else _sfSioListe(siolar);
}

function _sfOzet(audits, siolar) {
    const R = _sfRenkler();
    const ortak = {
        responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
        interaction: { mode: "index", intersect: false },
        plugins: {
            legend: { position: "top", align: "start", labels: { boxWidth: 10, boxHeight: 10, useBorderRadius: true, borderRadius: 2, color: R.yazi, padding: 14 } },
            tooltip: { padding: 10, cornerRadius: 10, boxPadding: 4 }
        }
    };
    // 1) Aylık audit ve SİO (gruplu sütun)
    const ayMap = {};
    const ekle = function (d, alan) { if (!d) return; const k = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); ayMap[k] = ayMap[k] || { audit: 0, sio: 0 }; ayMap[k][alan]++; };
    audits.forEach(function (k) { ekle(sfAuditTarih(k), "audit"); });
    siolar.forEach(function (a) { ekle(sfSioTarih(a), "sio"); });
    let aylar = Object.keys(ayMap).sort();
    // Aradaki boş ayları da göster
    if (aylar.length > 1) {
        const tum = []; let [y, m] = aylar[0].split("-").map(Number); const [ys, ms] = aylar[aylar.length - 1].split("-").map(Number);
        while (y < ys || (y === ys && m <= ms)) { tum.push(y + "-" + String(m).padStart(2, "0")); m++; if (m > 12) { m = 1; y++; } }
        aylar = tum.slice(-12);
    }
    const etiket = aylar.map(function (k) { const [y, m] = k.split("-"); return SF_AYLAR[Number(m) - 1] + " " + String(y).slice(2); });
    const bar = function (label, data, renk) { return { label, data, backgroundColor: renk, borderRadius: 4, borderSkipped: "bottom", maxBarThickness: 22, categoryPercentage: 0.7, barPercentage: 0.85 }; };
    _sfChart("sf-chart-aylik", {
        type: "bar",
        data: { labels: etiket, datasets: [bar("Safety Audit", aylar.map(function (k) { return (ayMap[k] || {}).audit || 0; }), R.audit),
                                           bar("SİO bildirimi", aylar.map(function (k) { return (ayMap[k] || {}).sio || 0; }), R.sio)] },
        options: Object.assign({}, ortak, { scales: {
            x: { grid: { display: false }, ticks: { color: R.yazi } },
            y: { beginAtZero: true, ticks: { precision: 0, color: R.yazi }, grid: { color: R.grid }, border: { display: false } } } })
    });
    const not = document.getElementById("sf-chart-aylik-not");
    if (not) not.innerText = aylar.length ? "" : "Seçilen aralıkta kayıt yok.";

    // 2) Hat bazında bulgular (yatay, yığılmış)
    const hatMap = {};
    audits.filter(sfUygunsuzMu).forEach(function (k) { const h = k.hat || "Belirtilmemiş"; hatMap[h] = hatMap[h] || { audit: 0, sio: 0 }; hatMap[h].audit++; });
    siolar.forEach(function (a) { const h = a.hat || "Belirtilmemiş"; hatMap[h] = hatMap[h] || { audit: 0, sio: 0 }; hatMap[h].sio++; });
    const hatlar = Object.keys(hatMap).sort(function (a, b) { return (hatMap[b].audit + hatMap[b].sio) - (hatMap[a].audit + hatMap[a].sio); });
    const box = document.getElementById("sf-chart-hat-box");
    if (box) box.style.height = Math.max(140, 44 + hatlar.length * 34) + "px";
    const yigin = function (label, data, renk) { return { label, data, backgroundColor: renk, borderColor: R.yuzey, borderWidth: { right: 2 }, borderRadius: 4, borderSkipped: false, maxBarThickness: 20 }; };
    _sfChart("sf-chart-hat", {
        type: "bar",
        data: { labels: hatlar, datasets: [yigin("Audit bulgusu", hatlar.map(function (h) { return hatMap[h].audit; }), R.audit),
                                           yigin("SİO bildirimi", hatlar.map(function (h) { return hatMap[h].sio; }), R.sio)] },
        options: Object.assign({}, ortak, { indexAxis: "y", interaction: { mode: "index", intersect: false, axis: "y" }, scales: {
            x: { stacked: true, beginAtZero: true, ticks: { precision: 0, color: R.yazi }, grid: { color: R.grid }, border: { display: false } },
            y: { stacked: true, grid: { display: false }, ticks: { color: R.yazi } } } })
    });

    // 3) En çok bulgu olan makineler
    const mk = {};
    audits.filter(sfUygunsuzMu).forEach(function (k) { const key = (k.hat || "-") + " / " + (k.makine || "-"); mk[key] = mk[key] || { audit: 0, sio: 0 }; mk[key].audit++; });
    siolar.forEach(function (a) { const key = (a.hat || "-") + " / " + (a.makine || "-"); mk[key] = mk[key] || { audit: 0, sio: 0 }; mk[key].sio++; });
    const top = Object.keys(mk).map(function (k) { return { k, a: mk[k].audit, s: mk[k].sio, t: mk[k].audit + mk[k].sio }; })
        .sort(function (x, y) { return y.t - x.t; }).slice(0, 8);
    const tb = document.getElementById("sf-top-makine");
    if (tb) tb.innerHTML = top.length ? top.map(function (r) {
        return '<tr><td>' + _esc(r.k) + '</td><td class="text-right">' + r.a + '</td><td class="text-right">' + r.s + '</td><td class="text-right"><b>' + r.t + '</b></td></tr>';
    }).join("") : '<tr><td colspan="4" class="text-center text-slate-400 p-3">Bulgu yok</td></tr>';
}

// ---------- Yapılanlar / açık olanlar ----------
function _sfDurum(audits, siolar) {
    const bul = audits.filter(sfUygunsuzMu);
    const bY = bul.filter(sfBulguYapildiMi).length, bA = bul.length - bY;
    const sY = siolar.filter(function (a) { return !sfAcikMi(a); }).length, sA = siolar.length - sY;
    const yz = function (y, t) { return t ? Math.round(y / t * 100) : 0; };
    const satir = function (ad, y, a, filtreTip) {
        const t = y + a, py = yz(y, t), pa = t ? 100 - py : 0;
        return '<button type="button" class="durum-row" onclick="' + filtreTip + '">' +
            '<div class="durum-top"><b>' + ad + '</b><span>' + t + ' kayıt</span></div>' +
            '<div class="durum-bar" role="img" aria-label="' + ad + ': yüzde ' + py + ' yapıldı, yüzde ' + pa + ' açık">' +
                (t ? '<i class="y" style="width:' + py + '%"></i><i class="a" style="width:' + pa + '%"></i>' : '<i class="bos" style="width:100%"></i>') + '</div>' +
            '<div class="durum-leg"><span class="lg-y"><i class="fa-solid fa-circle-check"></i> Yapılan ' + y + ' · %' + py + '</span>' +
            '<span class="lg-a"><i class="fa-solid fa-triangle-exclamation"></i> Açık ' + a + ' · %' + pa + '</span></div></button>';
    };
    const box = document.getElementById("sf-durum");
    if (box) box.innerHTML = satir("Audit uygunsuzlukları", bY, bA, "setSafetyView('audit','acik')") + satir("SİO bildirimleri", sY, sA, "setSafetyView('sio','acik')");
    const t = bul.length + siolar.length;
    const set = function (id, v) { const el = document.getElementById(id); if (el) el.innerText = String(v); };
    set("sf-kpi-yapildi", "%" + yz(bY + sY, t));
    set("sf-kpi-acik-toplam", bA + sA);
}

// ---------- Katılım ----------
// İsim/bölüm eşleştirme: büyük-küçük harf, Türkçe karakter ve boşluk farkları aynı sayılır (Bakim = BAKIM = Bakım)
function _ktAnahtar(ad) {
    return String(ad || "").trim().replace(/\s+/g, " ").toLocaleUpperCase("tr-TR")
        .replace(/İ/g, "I").replace(/Ş/g, "S").replace(/Ğ/g, "G").replace(/Ü/g, "U").replace(/Ö/g, "O").replace(/Ç/g, "C");
}
function _ktKisiler() {
    // Katılımcı listesi: data.js'te tanımlıysa o; değilse şimdiye kadar audit yapmış herkes
    const map = {};
    const tanimli = (typeof SAFETY_KATILIMCILAR !== "undefined" && Array.isArray(SAFETY_KATILIMCILAR)) ? SAFETY_KATILIMCILAR.filter(function (k) { return k && k.ad; }) : [];
    if (tanimli.length) {
        tanimli.forEach(function (k) { map[_ktAnahtar(k.ad)] = { ad: String(k.ad).trim(), bolum: String(k.bolum || "Belirtilmemiş").trim(), tanimli: true }; });
    } else {
        sfAuditler().slice().sort(function (a, b) { return String(a.tarih || "").localeCompare(String(b.tarih || "")); }).forEach(function (k) {
            const key = _ktAnahtar(k.ad); if (!key) return;
            map[key] = { ad: String(k.ad).trim(), bolum: String(k.bolum || "Belirtilmemiş").trim() || "Belirtilmemiş" }; // en son bilinen bölüm
        });
    }
    return map;
}
function _ktAylar(audits) {
    const r = _sfAralik();
    let bas = r.bas;
    if (!bas) { const ds = audits.map(sfAuditTarih).filter(Boolean); bas = ds.length ? new Date(Math.min.apply(null, ds)) : new Date(); }
    const out = []; let d = _ayBasi(bas); const son = _ayBasi(r.bit);
    while (d <= son && out.length < 60) { out.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0")); d = new Date(d.getFullYear(), d.getMonth() + 1, 1); }
    return out;
}
function _ktHesapla(audits) {
    const hedef = Math.max(1, Number(typeof SAFETY_AYLIK_HEDEF !== "undefined" ? SAFETY_AYLIK_HEDEF : 1) || 1);
    const kisiler = _ktKisiler();
    const tanimliListe = Object.values(kisiler).some(function (k) { return k.tanimli; });
    const aylar = _ktAylar(audits);
    const sayim = {}; // kişi → ay → adet
    audits.forEach(function (k) {
        const key = _ktAnahtar(k.ad); const d = sfAuditTarih(k); if (!key || !d) return;
        if (!kisiler[key]) { if (tanimliListe) return; kisiler[key] = { ad: String(k.ad).trim(), bolum: String(k.bolum || "Belirtilmemiş").trim() }; }
        const ay = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
        sayim[key] = sayim[key] || {}; sayim[key][ay] = (sayim[key][ay] || 0) + 1;
    });
    // Kişi: her ay hedefe kadar sayılır (fazlası bir sonraki ayı kapatmaz)
    const kisi = Object.keys(kisiler).map(function (key) {
        const s = sayim[key] || {}; let yapilan = 0, sayilan = 0, aktifAy = 0;
        aylar.forEach(function (ay) { const n = s[ay] || 0; yapilan += n; sayilan += Math.min(n, hedef); if (n > 0) aktifAy++; });
        const h = hedef * aylar.length;
        return { ad: kisiler[key].ad, bolum: kisiler[key].bolum, yapilan, sayilan, hedef: h, aktifAy, yuzde: h ? Math.round(sayilan / h * 100) : 0 };
    }).sort(function (a, b) { return b.yuzde - a.yuzde || b.yapilan - a.yapilan || a.ad.localeCompare(b.ad, "tr"); });
    const bolumMap = {};
    kisi.forEach(function (k) {
        const bk = _ktAnahtar(k.bolum) || "BELIRTILMEMIS";
        const b = bolumMap[bk] = bolumMap[bk] || { bolum: k.bolum, kisi: 0, katilan: 0, yapilan: 0, sayilan: 0, hedef: 0 };
        if (/[ıİşŞğĞüÜöÖçÇ]/.test(k.bolum) && !/[ıİşŞğĞüÜöÖçÇ]/.test(b.bolum)) b.bolum = k.bolum; // Türkçe yazılışı tercih et
        b.kisi++; if (k.yapilan > 0) b.katilan++; b.yapilan += k.yapilan; b.sayilan += k.sayilan; b.hedef += k.hedef;
    });
    const bolum = Object.values(bolumMap).map(function (b) { b.yuzde = b.hedef ? Math.round(b.sayilan / b.hedef * 100) : 0; return b; })
        .sort(function (a, b) { return b.yuzde - a.yuzde || a.bolum.localeCompare(b.bolum, "tr"); });
    const aylik = aylar.map(function (ay) {
        let sayilan = 0, katilan = 0;
        Object.keys(kisiler).forEach(function (key) { const n = ((sayim[key] || {})[ay]) || 0; sayilan += Math.min(n, hedef); if (n > 0) katilan++; });
        const h = hedef * Object.keys(kisiler).length;
        return { ay, yuzde: h ? Math.round(sayilan / h * 100) : 0, katilan, kisi: Object.keys(kisiler).length };
    });
    const topH = kisi.reduce(function (t, k) { return t + k.hedef; }, 0), topS = kisi.reduce(function (t, k) { return t + k.sayilan; }, 0);
    return { hedef, aylar, kisi, bolum, aylik, tanimliListe, genel: topH ? Math.round(topS / topH * 100) : 0, topHedef: topH };
}

function _sfKatilim(audits) {
    const K = _ktHesapla(audits); window._ktSon = K;
    const R = _sfRenkler();
    const set = function (id, v) { const el = document.getElementById(id); if (el) el.innerText = String(v); };
    set("kt-genel", "%" + K.genel); set("kt-katilan", K.kisi.filter(function (k) { return k.yapilan > 0; }).length);
    set("kt-kisi", K.kisi.length); set("kt-hedef", K.topHedef);
    set("kt-aciklama", "Hedef: kişi başı ayda " + K.hedef + " audit · " + K.aylar.length + " ay · " +
        (K.tanimliListe ? "Katılımcı listesi tanımlı." : "Kişi listesi: şimdiye kadar audit yapmış herkes (tam liste data.js'e eklenebilir)."));
    const yuzdeEksen = { beginAtZero: true, max: 100, ticks: { stepSize: 25, color: R.yazi, callback: function (v) { return "%" + v; } }, grid: { color: R.grid }, border: { display: false } };
    const tip = { padding: 10, cornerRadius: 10, displayColors: false };
    // Aylık
    _sfChart("kt-chart-aylik", {
        type: "bar",
        data: { labels: K.aylik.map(function (a) { const [y, m] = a.ay.split("-"); return SF_AYLAR[Number(m) - 1] + " " + y.slice(2); }),
                datasets: [{ label: "Katılım", data: K.aylik.map(function (a) { return a.yuzde; }), backgroundColor: R.audit, borderRadius: 4, borderSkipped: "bottom", maxBarThickness: 26 }] },
        options: { responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
            plugins: { legend: { display: false }, tooltip: Object.assign({}, tip, { callbacks: { label: function (c) { const a = K.aylik[c.dataIndex]; return "%" + a.yuzde + " · " + a.katilan + "/" + a.kisi + " kişi katıldı"; } } }) },
            scales: { x: { grid: { display: false }, ticks: { color: R.yazi } }, y: yuzdeEksen } }
    });
    // Yatay yüzde grafikleri
    const yatay = function (id, boxId, etiketler, degerler, detay) {
        const box = document.getElementById(boxId); if (box) box.style.height = Math.max(120, 30 + etiketler.length * 30) + "px";
        _sfChart(id, { type: "bar",
            data: { labels: etiketler, datasets: [{ label: "Katılım", data: degerler, backgroundColor: R.audit, borderRadius: 4, borderSkipped: false, maxBarThickness: 18 }] },
            options: { indexAxis: "y", responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
                plugins: { legend: { display: false }, tooltip: Object.assign({}, tip, { callbacks: { label: function (c) { return detay(c.dataIndex); } } }) },
                scales: { x: yuzdeEksen, y: { grid: { display: false }, ticks: { color: R.yazi } } } } });
    };
    yatay("kt-chart-bolum", "kt-chart-bolum-box", K.bolum.map(function (b) { return b.bolum; }), K.bolum.map(function (b) { return b.yuzde; }),
        function (i) { const b = K.bolum[i]; return "%" + b.yuzde + " · " + b.katilan + "/" + b.kisi + " kişi · " + b.yapilan + " audit"; });
    yatay("kt-chart-kisi", "kt-chart-kisi-box", K.kisi.map(function (k) { return k.ad; }), K.kisi.map(function (k) { return k.yuzde; }),
        function (i) { const k = K.kisi[i]; return "%" + k.yuzde + " · " + k.yapilan + " audit / hedef " + k.hedef; });
    const yzd = function (v) { return '<b class="' + (v >= 100 ? "c-green" : v === 0 ? "c-red" : "") + '">%' + v + '</b>'; };
    const tb = document.getElementById("kt-tablo-bolum");
    if (tb) tb.innerHTML = K.bolum.length ? K.bolum.map(function (b) {
        return '<tr><td>' + _esc(b.bolum) + '</td><td class="text-right">' + b.kisi + '</td><td class="text-right">' + b.katilan + '</td><td class="text-right">' + b.yapilan + '</td><td class="text-right">' + b.hedef + '</td><td class="text-right">' + yzd(b.yuzde) + '</td></tr>';
    }).join("") : '<tr><td colspan="6" class="text-center text-slate-400 p-3">Kayıt yok</td></tr>';
    const tk = document.getElementById("kt-tablo-kisi");
    if (tk) tk.innerHTML = K.kisi.length ? K.kisi.map(function (k) {
        return '<tr><td>' + _esc(k.ad) + '</td><td>' + _esc(k.bolum) + '</td><td class="text-right">' + k.yapilan + '</td><td class="text-right">' + k.hedef + '</td><td class="text-right">' + yzd(k.yuzde) + '</td></tr>';
    }).join("") : '<tr><td colspan="5" class="text-center text-slate-400 p-3">Kayıt yok</td></tr>';
}

function exportKatilimExcel() {
    const K = window._ktSon || _ktHesapla(_sfFiltre(sfAuditler(), sfAuditTarih));
    if (!K.kisi.length) { alert("İndirilecek katılım verisi yok."); return; }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(K.kisi.map(function (k) { return { "Kişi": k.ad, "Bölüm": k.bolum, "Yapılan Audit": k.yapilan, "Hedef": k.hedef, "Katılım %": k.yuzde, "Audit yapılan ay": k.aktifAy }; })), "Kişi Bazında");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(K.bolum.map(function (b) { return { "Bölüm": b.bolum, "Kişi": b.kisi, "Katılan": b.katilan, "Yapılan Audit": b.yapilan, "Hedef": b.hedef, "Katılım %": b.yuzde }; })), "Bölüm Bazında");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(K.aylik.map(function (a) { return { "Ay": a.ay, "Katılan Kişi": a.katilan, "Toplam Kişi": a.kisi, "Katılım %": a.yuzde }; })), "Aylık");
    _xlsxDownload(wb, "FOSECO_Safety_Katilim_" + _dateStamp() + ".xlsx");
}

function _sfAuditListe(audits) {
    const q = ((document.getElementById("sf-search-audit") || {}).value || "").toLocaleLowerCase("tr-TR").trim();
    const f = (document.getElementById("sf-filter-audit") || {}).value || "";
    let list = audits.slice().sort(function (a, b) { return String(b.tarih || "").localeCompare(String(a.tarih || "")); });
    if (f === "uygunsuz") list = list.filter(sfUygunsuzMu);
    if (f === "temiz") list = list.filter(function (k) { return !sfUygunsuzMu(k); });
    if (f === "acik") list = list.filter(function (k) { return sfUygunsuzMu(k) && !sfBulguYapildiMi(k); });
    if (f === "yapildi") list = list.filter(function (k) { return sfUygunsuzMu(k) && sfBulguYapildiMi(k); });
    if (q) list = list.filter(function (k) { return [k.id, k.ad, k.bolum, k.hat, k.makine, k.uygunOlaylar, k.uygunsuzOlaylar, k.oneriler].join(" ").toLocaleLowerCase("tr-TR").indexOf(q) >= 0; });
    const cnt = document.getElementById("safety-audit-count"); if (cnt) cnt.innerText = String(list.length);
    const box = document.getElementById("safety-audit-list"); if (!box) return;
    if (!list.length) { box.innerHTML = '<div class="card p-8 text-center"><p class="empty">Bu filtrede Safety Audit kaydı yok.</p></div>'; return; }
    const kisa = function (t) { t = String(t || ""); return t.length > 140 ? t.slice(0, 140) + "…" : t; };
    box.innerHTML = list.map(function (k) {
        const bulgu = sfUygunsuzMu(k);
        return '<button type="button" class="card sf-card" onclick="openSafetyDetay(\'audit\',\'' + _esc(k.id) + '\')">' +
            '<div class="oneri-top"><span class="oneri-id">' + _esc(k.id) + '</span><span>' + _esc(String(k.tarih || "").replace("T", " ")) + '</span></div>' +
            '<div class="sf-line"><b>' + _esc(k.ad) + '</b>' + (k.bolum ? ' · ' + _esc(k.bolum) : '') + '</div>' +
            '<div class="sf-sub">' + _esc(k.hat || "-") + ' / ' + _esc(k.makine || "-") + '</div>' +
            '<div class="sf-tags">' + (bulgu ? (sfBulguYapildiMi(k) ? '<span class="tag green"><i class="fa-solid fa-check-double"></i> Uygunsuzluk giderildi</span>' : '<span class="tag red"><i class="fa-solid fa-triangle-exclamation"></i> Uygunsuzluk açık</span>') : '<span class="tag green"><i class="fa-solid fa-circle-check"></i> Uygunsuzluk yok</span>') +
            ((k.gorseller && k.gorseller.length) ? '<span class="tag gray">' + k.gorseller.length + ' görsel</span>' : '') + '</div>' +
            (bulgu ? '<p class="sf-text"><b>Uygunsuz:</b> ' + _esc(kisa(k.uygunsuzOlaylar)) + '</p>' : '') +
            '</button>';
    }).join("");
}

function _sfSioListe(siolar) {
    const q = ((document.getElementById("sf-search-sio") || {}).value || "").toLocaleLowerCase("tr-TR").trim();
    const f = (document.getElementById("sf-filter-sio") || {}).value || "";
    let list = siolar.slice().sort(function (a, b) { return String(b.baslangic || "").localeCompare(String(a.baslangic || "")); });
    if (f === "acik") list = list.filter(sfAcikMi);
    if (f === "kapali") list = list.filter(function (a) { return !sfAcikMi(a); });
    if (q) list = list.filter(function (a) { return [a.id, a.operatorAd, a.bildiren, a.hat, a.makine, a.aciklama, a.tanim].join(" ").toLocaleLowerCase("tr-TR").indexOf(q) >= 0; });
    const cnt = document.getElementById("sio-count"); if (cnt) cnt.innerText = String(list.length);
    const box = document.getElementById("sio-list"); if (!box) return;
    if (!list.length) { box.innerHTML = '<div class="card p-8 text-center"><p class="empty">Bu filtrede SİO bildirimi yok.</p></div>'; return; }
    box.innerHTML = list.map(function (a) {
        const acik = sfAcikMi(a);
        const metin = String(a.aciklama || a.tanim || "");
        return '<button type="button" class="card sf-card" onclick="openSafetyDetay(\'sio\',\'' + _esc(a.id) + '\')">' +
            '<div class="oneri-top"><span class="oneri-id">' + _esc(a.id) + '</span><span>' + _esc(String(a.baslangic || "").replace("T", " ")) + '</span></div>' +
            '<div class="sf-line"><b>' + _esc(a.operatorAd || a.bildiren || "-") + '</b>' + (a.operatorBolum ? ' · ' + _esc(a.operatorBolum) : '') + '</div>' +
            '<div class="sf-sub">' + _esc(a.hat || "-") + ' / ' + _esc(a.makine || "-") + '</div>' +
            '<div class="sf-tags">' + (acik ? '<span class="tag orange"><i class="fa-solid fa-triangle-exclamation"></i> Açık</span>' : '<span class="tag green"><i class="fa-solid fa-circle-check"></i> Kapalı</span>') +
            ((a.gorseller && a.gorseller.length) ? '<span class="tag gray">' + a.gorseller.length + ' görsel</span>' : '') + '</div>' +
            '<p class="sf-text">' + _esc(metin.length > 160 ? metin.slice(0, 160) + "…" : metin) + '</p>' +
            '</button>';
    }).join("");
}

function openSafetyDetay(tip, id) {
    const m = document.getElementById("modal-safety-detay"); if (!m) return;
    const row = function (l, v) { return '<div class="row col"><span class="grow sf-lbl">' + l + '</span><p class="sf-val">' + (_esc(v || "-")) + '</p></div>'; };
    let govde = "", baslik = "", alt = "", gorseller = [], altButon = "";
    if (tip === "audit") {
        const k = sfAuditler().find(function (x) { return x.id === id; }); if (!k) return;
        baslik = "Safety Audit"; alt = k.id + " · " + String(k.tarih || "").replace("T", " ");
        govde = '<div class="list">' + row("Adı Soyadı", k.ad) + row("Bölüm", k.bolum) + row("Hat / Makine", (k.hat || "-") + " / " + (k.makine || "-")) + '</div>' +
            '<div class="list mt">' + row("Gördüğü uygun olaylar", k.uygunOlaylar) + row("Gördüğü uygunsuz olaylar", k.uygunsuzOlaylar) + row("Öneriler", k.oneriler) + '</div>';
        gorseller = k.gorseller || [];
        if (sfUygunsuzMu(k)) {
            if (sfBulguYapildiMi(k)) {
                govde += '<p class="group-label">Uygunsuzluk durumu</p><div class="list">' + row("Durum", "Yapıldı ✓") + row("Yapılan işlem", k.aksiyonNot) +
                    row("Yapan / Tarih", (k.aksiyonYapan || "-") + " · " + String(k.aksiyonTarih || "").replace("T", " ")) + '</div>' +
                    '<div class="btn-row"><button type="button" class="btn tinted" onclick="setAuditAksiyon(\'' + _esc(k.id) + '\', false)">Tekrar açık yap</button></div>';
            } else {
                govde += '<p class="group-label">Uygunsuzluk durumu: <b class="c-orange">Açık</b></p>' +
                    '<div class="list"><div class="field area"><label for="sf-aksiyon-not">Yapılan işlem *</label><textarea id="sf-aksiyon-not" rows="2" placeholder="Uygunsuzluk için ne yapıldı?"></textarea></div></div>' +
                    '<div class="btn-row"><button type="button" class="btn green grow-2" onclick="setAuditAksiyon(\'' + _esc(k.id) + '\', true)"><i class="fa-solid fa-check-double"></i> Yapıldı olarak işaretle</button></div>';
            }
        }
    } else {
        const a = sfSiolar().find(function (x) { return x.id === id; }); if (!a) return;
        baslik = "SİO Bildirimi"; alt = a.id + " · " + String(a.baslangic || "").replace("T", " ");
        govde = '<div class="list">' + row("Bildiren", a.bildiren || a.operatorAd) + row("Hat / Makine", (a.hat || "-") + " / " + (a.makine || "-")) +
            row("Durum", a.durum) + row("Müdahale eden", a.bakimci) + '</div>' +
            '<div class="list mt">' + row("Açıklama", a.aciklama || a.tanim) + (a.durum === "Tamamlandı" ? row("Yapılan işlem", a.neden) : "") + '</div>';
        gorseller = a.gorseller || [];
        if (sfAcikMi(a)) altButon = '<div class="btn-row"><button type="button" class="btn green grow-2" onclick="closeSafetyDetay(); openArizaKapatModal(\'' + _esc(a.id) + '\')"><i class="fa-solid fa-check-double"></i> Müdahale Et &amp; Kapat</button></div>';
    }
    if (gorseller.length) {
        govde += '<p class="group-label">Fotoğraflar</p><div class="sf-photos">' + gorseller.map(function (g, i) {
            return '<img src="' + g.data + '" alt="görsel ' + (i + 1) + '" onclick="openGorselLightbox(this.src)">';
        }).join("") + '</div>';
    }
    document.getElementById("sf-detay-baslik").innerText = baslik;
    document.getElementById("sf-detay-alt").innerText = alt;
    document.getElementById("sf-detay-govde").innerHTML = govde + altButon;
    m.classList.remove("hidden"); m.classList.add("flex");
}
function setAuditAksiyon(id, yapildi) {
    const k = (safetyAudits || []).find(function (x) { return x && x.id === id; }); if (!k) return;
    if (yapildi) {
        const not = ((document.getElementById("sf-aksiyon-not") || {}).value || "").trim();
        if (!not) { alert("Lütfen yapılan işlemi yazın."); return; }
        k.aksiyonDurum = "Yapıldı"; k.aksiyonNot = not; k.aksiyonTarih = new Date().toISOString().slice(0, 16);
        k.aksiyonYapan = currentUser ? (currentUser.fullname || currentUser.username) : "";
    } else {
        if (!confirm("Bu uygunsuzluk tekrar açık yapılsın mı?")) return;
        k.aksiyonDurum = "Açık";
    }
    saveState();
    try { syncPush(true); } catch (e) {}
    openSafetyDetay("audit", id);
    renderSafetyPage();
}
function closeSafetyDetay() {
    const m = document.getElementById("modal-safety-detay"); if (!m) return;
    m.classList.add("hidden"); m.classList.remove("flex");
}

function exportSioExcel() {
    const list = sfSiolar();
    if (!list.length) { alert("İndirilecek SİO bildirimi yok."); return; }
    const rows = list.map(function (a) {
        return { "No": a.id, "Tarih": String(a.baslangic || "").replace("T", " "), "Bildiren": a.operatorAd || a.bildiren || "", "Bölüm / Vardiya": a.operatorBolum || "",
                 "Hat": a.hat || "", "Makine": a.makine || "", "Açıklama": a.aciklama || a.tanim || "", "Durum": a.durum || "",
                 "Müdahale Eden": a.bakimci || "", "Yapılan İşlem": a.durum === "Tamamlandı" ? (a.neden || "") : "", "Görsel Sayısı": (a.gorseller || []).length };
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "SİO Bildirimleri");
    _xlsxDownload(wb, "FOSECO_SIO_Bildirimleri_" + _dateStamp() + ".xlsx");
}

// Giriş ekranındaki formları (Safety, Öneri) bakım içinden açmak için
function openAuthForm(view) {
    oneriFromApp = !!currentUser;
    const auth = document.getElementById("auth-screen");
    if (auth) { auth.classList.remove("hidden"); auth.style.display = ""; auth.scrollTop = 0; }
    showAuthView(view);
}

// ==========================================
// FABRİKA İÇİN ÖNERİLER (mail veya WhatsApp)
// ==========================================
const ONERI_MAIL_TO = "mehmet.deniz@vesuvius.com";
const ONERI_MAIL_CC = ["hasan.atli@vesuvius.com", "hasan.yanardag@vesuvius.com", "alperen.yuce@vesuvius.com", "beytullah.kacar@vesuvius.com"];
let oneriFromApp = false;
let sonOneriKaydi = null; // aynı öneri hem mail hem WhatsApp ile gönderilirse tek kayıt olsun

// Öneriler ortak veritabanında Safety Audit kayıtlarıyla aynı yerde, ayrı türle saklanır
// (sunucudaki sync.php yalnızca bilinen veri gruplarını tutar).
function isFabrikaOneri(x) { return !!(x && x.kayitTuru === "fabrika-oneri"); }
function fabrikaOnerileri() {
    return (safetyAudits || []).filter(isFabrikaOneri).sort(function (a, b) { return String(b.tarih || "").localeCompare(String(a.tarih || "")) || String(b.id || "").localeCompare(String(a.id || "")); });
}

function _oneriKaydet(o, kanal) {
    let k = (safetyAudits || []).find(function (x) { return x && x.id === o.id; });
    if (!k) {
        k = { id: o.id, kayitTuru: "fabrika-oneri", tarih: o.tarih, ad: o.ad, oneri: o.metin, alici: o.alici.ad, aliciId: o.alici.id, kanal: [], durum: "Yeni",
              kaydeden: currentUser ? (currentUser.fullname || currentUser.username) : "" };
        safetyAudits.push(k);
    }
    if (!Array.isArray(k.kanal)) k.kanal = [];
    if (k.kanal.indexOf(kanal) < 0) k.kanal.push(kanal);
    sonOneriKaydi = { id: o.id, ad: o.ad, metin: o.metin, alici: o.alici.id };
    saveState();
    try { syncPush(true); } catch (e) {}
    try { renderFabrikaOnerileri(); } catch (e) {}
}

function _esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

function renderFabrikaOnerileri() {
    const box = document.getElementById("oneri-list");
    const all = fabrikaOnerileri();
    const badge = document.getElementById("badge-menu-oneri");
    if (badge) badge.innerText = String(all.length);
    const cnt = document.getElementById("oneri-count");
    if (!box) return;
    const q = ((document.getElementById("search-oneri") || {}).value || "").toLocaleLowerCase("tr-TR").trim();
    const list = q ? all.filter(function (k) { return (k.id + " " + k.ad + " " + k.oneri + " " + (k.alici || "")).toLocaleLowerCase("tr-TR").indexOf(q) >= 0; }) : all;
    if (cnt) cnt.innerText = String(list.length);
    if (!list.length) {
        box.innerHTML = '<div class="card p-8 text-center"><p class="empty">' + (all.length ? "Aramaya uyan öneri yok." : "Henüz öneri yok.") + '</p></div>';
        return;
    }
    box.innerHTML = list.map(function (k) {
        const kanal = (k.kanal || []).map(function (c) { return c === "mail" ? "E-posta" : c === "whatsapp" ? "WhatsApp" : c; }).join(" + ");
        return '<div class="card oneri-card">' +
            '<div class="oneri-top"><span class="oneri-id">' + _esc(k.id) + '</span><span class="oneri-date">' + _esc(String(k.tarih || "").replace("T", " ")) + '</span></div>' +
            '<div class="oneri-name"><i class="fa-solid fa-user-pen"></i> ' + _esc(k.ad) + (k.alici ? ' <span class="oneri-to">→ ' + _esc(k.alici) + '</span>' : '') + '</div>' +
            '<p class="oneri-text">' + _esc(k.oneri) + '</p>' +
            (kanal ? '<div class="oneri-meta">Gönderim: ' + _esc(kanal) + '</div>' : '') +
            '</div>';
    }).join("");
}

function exportFabrikaOnerileriExcel() {
    const list = fabrikaOnerileri();
    if (!list.length) { alert("İndirilecek öneri yok."); return; }
    const rows = list.map(function (k) {
        return { "Öneri No": k.id, "Tarih": String(k.tarih || "").replace("T", " "), "Ad Soyad": k.ad || "", "Kime": k.alici || "", "Öneri": k.oneri || "",
                 "Gönderim": (k.kanal || []).join(", "), "Durum": k.durum || "" };
    });
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [{ wch: 18 }, { wch: 17 }, { wch: 22 }, { wch: 20 }, { wch: 80 }, { wch: 16 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(wb, ws, "Fabrika Önerileri");
    _xlsxDownload(wb, "FOSECO_Fabrika_Onerileri_" + _dateStamp() + ".xlsx");
}

function renderOneriAlicilari() {
    const box = document.getElementById("on-alici-grid");
    if (!box || box.childElementCount) return;
    box.innerHTML = (ONERI_ALICILARI || []).map(function (a) {
        return '<label class="alici"><input type="radio" name="on-alici" value="' + a.id + '" required><span>' + _esc(a.ad) + '</span></label>';
    }).join("");
}
function _secilenAlici() {
    const r = document.querySelector('input[name="on-alici"]:checked');
    return r ? (ONERI_ALICILARI || []).find(function (a) { return a.id === r.value; }) : null;
}

function openOneriForm() {
    // Bakımcı ana menüsünden açıldığında giriş ekranının üzerinde gösterilir
    oneriFromApp = !!currentUser;
    const auth = document.getElementById("auth-screen");
    if (auth) { auth.classList.remove("hidden"); auth.style.display = ""; auth.scrollTop = 0; }
    showAuthView("oneri");
}

function closeOneriForm() {
    showAuthView("boxes");
    if (oneriFromApp && currentUser) {
        const auth = document.getElementById("auth-screen");
        if (auth) { auth.classList.add("hidden"); auth.style.display = "none"; }
    }
    oneriFromApp = false;
}

function _oneriBilgi() {
    const ad = (document.getElementById("on-ad").value || "").trim();
    const metin = (document.getElementById("on-metin").value || "").trim();
    const alici = _secilenAlici();
    if (!alici) {
        alert("Lütfen önerinin kime iletileceğini seçin.");
        return null;
    }
    if (!ad || !metin) {
        alert("Lütfen adınızı ve önerinizi yazın.");
        return null;
    }
    const now = new Date();
    const pad = n => String(n).padStart(2, "0");
    const tarih = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes());
    // Aynı öneri (mail başarısız olup WhatsApp ile tekrar gönderilirse) tek kayıt olarak kalsın
    const id = (sonOneriKaydi && sonOneriKaydi.ad === ad && sonOneriKaydi.metin === metin && sonOneriKaydi.alici === alici.id) ? sonOneriKaydi.id : ("ONR-FB-" + Date.now().toString(36).toUpperCase());
    return { ad, metin, tarih, id, alici };
}

function _oneriSifirla() {
    sonOneriKaydi = null;
    const f = document.getElementById("auth-form-oneri");
    if (f) f.reset();
    closeOneriForm();
}

async function handleOneriMail(e) {
    if (e) e.preventDefault();
    const o = _oneriBilgi();
    if (!o) return false;
    const btn = document.querySelector('#auth-form-oneri button[type="submit"]');
    const eski = btn ? btn.innerHTML : "";
    if (btn) { btn.disabled = true; btn.innerHTML = "Gönderiliyor…"; }
    _oneriKaydet(o, "mail");
    const subject = "[FOSECO FABRİKA ÖNERİSİ] " + o.alici.ad + " - " + o.id + " - " + o.ad;
    const body =
`FOSECO FABRİKA İÇİN ÖNERİ

ÖNERİ NO: ${o.id}
KİME: ${o.alici.ad}
ADI SOYADI: ${o.ad}
TARİH & SAAT: ${o.tarih}
--------------------------------------------------
ÖNERİ:
${o.metin}
--------------------------------------------------
Bu öneri Foseco Bakım Portalı "Fabrika İçin Öneriler" formundan gönderilmiştir.`;
    let sonuc = { ok: false };
    try {
        sonuc = await sendEmailBackground({ subject, body, type: "operator",
            to: o.alici.mail ? o.alici.mail : ONERI_MAIL_TO,
            cc: o.alici.mail ? [] : ONERI_MAIL_CC,
            attachments: [] });
    } catch (err) { console.warn(err); }
    if (btn) { btn.disabled = false; btn.innerHTML = eski; }
    if (sonuc && sonuc.ok) {
        alert("✅ Teşekkürler " + o.ad + "!\nÖneriniz (" + o.id + ") " + o.alici.ad + " için e-posta ile iletildi.");
        _oneriSifirla();
    } else {
        alert("E-posta gönderilemedi (" + ((sonuc && sonuc.error) || "bağlantı") + ").\nÖnerinizi WhatsApp ile gönderebilirsiniz; yazdıklarınız formda duruyor.");
    }
    return false;
}

function handleOneriWhatsApp() {
    const o = _oneriBilgi();
    if (!o) return;
    _oneriKaydet(o, "whatsapp");
    const text = "*FOSECO – Fabrika İçin Öneri*\n\n" +
        "Öneri No: " + o.id + "\n" +
        "Kime: " + o.alici.ad + "\n" +
        "Ad Soyad: " + o.ad + "\n" +
        "Tarih: " + o.tarih + "\n\n" +
        "*Öneri:*\n" + o.metin;
    const hedef = o.alici.tel || ((typeof WHATSAPP_NUMBER !== "undefined" && WHATSAPP_NUMBER) ? WHATSAPP_NUMBER : "");
    const num = String(hedef || "").replace(/\D/g, "");
    window.open("https://wa.me/" + num + "?text=" + encodeURIComponent(text), "_blank", "noopener");
    _oneriSifirla();
}

window.addEventListener("load", function () { try { renderFabrikaOnerileri(); } catch (e) {} try { updateSafetyBadge(); } catch (e) {} });
window.onload = function() { populateOperatorHats(); initApp(); startAutoSync(); };
