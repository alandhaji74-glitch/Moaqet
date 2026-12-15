const API = "https://api.alquran.cloud/v1";
const AUDIO_BASE = "https://cdn.mp3quran.net/audio/mahmoud-husary/r1/";
const LOCAL_AUDIO_DIR = "./audio/";
const audio = document.getElementById("audio");
const list = document.getElementById("surahList");
const statusEl = document.getElementById("status");
const searchInput = document.getElementById("search");
const searchResultsEl = document.getElementById("searchResults");
const readingSection = document.getElementById("readingSection");
const langDropdown = document.getElementById("langDropdown");
const langTrigger = document.getElementById("langTrigger");
const langMenu = document.getElementById("langMenu");
const currentLangFlag = document.getElementById("currentLangFlag");
const currentLangName = document.getElementById("currentLangName");

let lang = getSavedLang();
let selected = 1;
let surahs = SURAHS.map((item, i) => ({ number: i + 1, ...item }));
let ayahTimings = [];
let currentAyah = 1;
let verseCount = 0;
let verseMode = false;
let versesLoaded = false;
let currentBlobUrl = null;
let savedSurahs = new Set();
let readingPositions = loadReadingPositions();

const pad = n => String(n).padStart(3, "0");
function remoteAudioUrl(n) { return AUDIO_BASE + pad(n) + ".mp3"; }
function localAudioUrl(n) { return LOCAL_AUDIO_DIR + pad(n) + ".mp3"; }
function setStatus(msg) { statusEl.textContent = msg; }
function surahLabel(n) { return getSurahName(n, lang, true); }

function loadReadingPositions() {
  try {
    const raw = localStorage.getItem("husary-last-ayahs");
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveReadingPosition(surahNum, ayahNum) {
  const n = Number(ayahNum);
  if (!Number.isInteger(n) || n < 1) return;
  readingPositions[String(surahNum)] = n;
  try {
    localStorage.setItem("husary-last-ayahs", JSON.stringify(readingPositions));
  } catch (e) {}
}

function getLastReadAyah(surahNum) {
  const saved = Number(readingPositions[String(surahNum)]);
  return Number.isInteger(saved) && saved >= 1 ? saved : 1;
}

function renderLangSelector() {
  const activeObj = LANG_OPTIONS.find(o => o.code === lang) || LANG_OPTIONS[0];
  currentLangFlag.innerHTML = activeObj.flagSvg;
  currentLangName.textContent = activeObj.label;

  langMenu.innerHTML = "";
  LANG_OPTIONS.forEach(opt => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lang-option" + (opt.code === lang ? " active" : "");
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-selected", opt.code === lang ? "true" : "false");
    btn.innerHTML = `<span class="flag-box">${opt.flagSvg}</span><span>${opt.label}</span>`;
    btn.onclick = () => {
      lang = opt.code;
      setSavedLang(lang);
      closeLangMenu();
      applyLanguageUI();
    };
    li.appendChild(btn);
    langMenu.appendChild(li);
  });
}

function closeLangMenu() {
  langMenu.hidden = true;
  langTrigger.setAttribute("aria-expanded", "false");
}

langTrigger.onclick = (e) => {
  e.stopPropagation();
  const isOpen = !langMenu.hidden;
  langMenu.hidden = isOpen;
  langTrigger.setAttribute("aria-expanded", String(!isOpen));
};

document.addEventListener("click", (e) => {
  if (!langDropdown.contains(e.target)) closeLangMenu();
});

function applyLanguageUI() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  document.title = t(lang, "pageTitle");
  renderLangSelector();

  document.querySelectorAll("[data-i18n]").forEach(el => {
    const key = el.getAttribute("data-i18n");
    if (key === "chooseSurahPrompt" && versesLoaded) return;
    if (key === "loadingSurahs" && list.children.length > 0 && !list.querySelector("p")) return;
    el.textContent = t(lang, key);
  });

  searchInput.placeholder = t(lang, "searchPlaceholder");
  document.getElementById("currentName").textContent = surahLabel(selected);
  document.getElementById("readTitle").textContent = t(lang, "surahPrefix") + surahLabel(selected);
  render(searchInput.value);
}

function getMatchingSurahs(filter = "") {
  const q = filter.trim().toLowerCase();
  if (!q) return surahs;
  return surahs.filter(s =>
    s.ar.includes(filter.trim()) ||
    s.en.toLowerCase().includes(q) ||
    s.bg.toLowerCase().includes(q) ||
    s.kmr.toLowerCase().includes(q) ||
    String(s.number).includes(q)
  );
}

function renderSearchQuickResults(filter = "") {
  const trimmed = filter.trim();
  searchResultsEl.innerHTML = "";
  if (!trimmed) return;

  const matches = getMatchingSurahs(trimmed).slice(0, 8);
  matches.forEach(s => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "search-hit" + (s.number === selected ? " active" : "");
    const displayName = s[lang] || s.ar;
    const savedAyah = getLastReadAyah(s.number);
    btn.innerHTML = `<span class="search-hit-num">${s.number}</span><span>${displayName}</span>${savedAyah > 1 ? `<span>· ${savedAyah}</span>` : ""}`;
    btn.onclick = () => selectSurahFromSearch(s.number);
    searchResultsEl.appendChild(btn);
  });
}

function render(filter = "") {
  const matches = getMatchingSurahs(filter);
  list.innerHTML = "";
  matches.forEach(s => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "surah" + (s.number === selected ? " active" : "");
    const place = (s.number === 1 || s.number === 9 || s.number >= 87)
      ? t(lang, "meccan")
      : t(lang, "medinan");
    const displayName = s[lang] || s.ar;
    const badge = savedSurahs.has(s.number) ? t(lang, "downloadedTag") : "";
    b.innerHTML = `<span class="num">${s.number}</span><span>${displayName}<br><small>${place}</small></span><span class="downloaded" id="d${s.number}">${badge}</span>`;
    b.onclick = () => choose(s.number, { restoreSavedAyah: true });
    list.appendChild(b);
  });
  renderSearchQuickResults(filter);
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("HusaryQuran", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("audio")) {
        req.result.createObjectStore("audio");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function hasLocalAudioFile(n) {
  try {
    const res = await fetch(localAudioUrl(n), { method: "HEAD" });
    if (!res.ok) return false;
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    return ct.includes("audio") || ct.includes("mpeg") || ct.includes("octet-stream") || (!ct.includes("text/html") && Number(res.headers.get("content-length") || 0) > 1000);
  } catch (e) {
    return false;
  }
}

async function refreshSavedSurahs() {
  try {
    const db = await openDb();
    const keys = await new Promise((resolve, reject) => {
      const tx = db.transaction("audio", "readonly");
      const r = tx.objectStore("audio").getAllKeys();
      r.onsuccess = () => resolve(r.result || []);
      r.onerror = () => reject(r.error);
    });
    const dbNums = keys
      .filter(k => typeof k === "string" && k.startsWith("husary-surah-"))
      .map(k => Number(k.replace("husary-surah-", "")));
    savedSurahs = new Set(dbNums);

    const checks = Array.from(new Set([selected, 1])).map(async n => {
      if (await hasLocalAudioFile(n)) savedSurahs.add(n);
    });
    await Promise.all(checks);
    render(searchInput.value);
  } catch (e) {}
}

async function getSavedAudio(n) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("audio", "readonly");
      const r = tx.objectStore("audio").get("husary-surah-" + n);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => reject(r.error);
    });
  } catch (e) {
    return null;
  }
}

async function resolveAudioSource(n) {
  const saved = await getSavedAudio(n);
  if (saved) {
    currentBlobUrl = URL.createObjectURL(saved);
    return { src: currentBlobUrl, sourceType: "db" };
  }
  if (await hasLocalAudioFile(n)) {
    savedSurahs.add(n);
    return { src: localAudioUrl(n), sourceType: "local-file" };
  }
  return { src: remoteAudioUrl(n), sourceType: "remote" };
}

function highlightSavedAyah(n, shouldScroll = false) {
  const targetAyah = Math.max(1, Number(n) || 1);
  currentAyah = targetAyah;
  document.getElementById("ayahNumber").value = targetAyah;
  document.querySelectorAll(".ayah.current").forEach(el => el.classList.remove("current"));
  const el = document.getElementById("ayah-" + targetAyah);
  if (el) {
    el.classList.add("current");
    if (shouldScroll) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }
}

async function choose(n, options = {}) {
  const { restoreSavedAyah = false, scrollToReading = false } = options;
  selected = n;
  verseMode = false;
  audio.pause();
  const label = surahLabel(n);
  const targetAyah = restoreSavedAyah ? getLastReadAyah(n) : 1;

  document.getElementById("currentName").textContent = label;
  document.getElementById("readTitle").textContent = t(lang, "surahPrefix") + label;
  document.getElementById("ayahNumber").value = targetAyah;

  if (currentBlobUrl) {
    URL.revokeObjectURL(currentBlobUrl);
    currentBlobUrl = null;
  }
  const resolved = await resolveAudioSource(n);
  audio.dataset.sourceType = resolved.sourceType;
  audio.src = resolved.src;
  audio.load();
  render(searchInput.value);
  setStatus(t(lang, "preparingSurah", label));

  if (scrollToReading && readingSection) {
    readingSection.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  await Promise.all([loadText(n, targetAyah, scrollToReading), loadTimings(n)]);
}

async function selectSurahFromSearch(n) {
  await choose(n, { restoreSavedAyah: true, scrollToReading: true });
}

async function loadText(n, focusAyah = 1, shouldScroll = false) {
  const box = document.getElementById("verses");
  versesLoaded = false;
  box.textContent = t(lang, "loadingVerses");
  try {
    const cacheKey = "husary-text-" + n;
    const cachedText = localStorage.getItem(cacheKey);
    let verses = cachedText ? JSON.parse(cachedText) : null;
    if (!Array.isArray(verses) || !verses.length) {
      const r = await fetch(`${API}/surah/${n}/quran-uthmani`);
      if (!r.ok) throw Error();
      const j = await r.json();
      verses = j.data.ayahs;
      try { localStorage.setItem(cacheKey, JSON.stringify(verses)); } catch (e) {}
    }
    verseCount = verses.length;
    versesLoaded = true;
    box.innerHTML = verses
      .map(a => `<span class="ayah" id="ayah-${a.numberInSurah}" data-ayah="${a.numberInSurah}">${a.text} <span class="ayahnum">۞ ${a.numberInSurah}</span> </span>`)
      .join("");

    box.querySelectorAll(".ayah").forEach(ayahEl => {
      ayahEl.addEventListener("click", () => {
        const ayahNum = Number(ayahEl.getAttribute("data-ayah"));
        if (ayahNum >= 1) {
          saveReadingPosition(selected, ayahNum);
          highlightSavedAyah(ayahNum, false);
        }
      });
    });

    const clampedAyah = Math.min(Math.max(1, Number(focusAyah) || 1), verseCount);
    saveReadingPosition(n, clampedAyah);
    highlightSavedAyah(clampedAyah, shouldScroll);
  } catch (e) {
    box.textContent = t(lang, "versesError");
    setStatus(t(lang, "textLoadFailedStatus"));
  }
}

async function loadTimings(n) {
  ayahTimings = [];
  const label = surahLabel(n);
  try {
    const key = "husary-timings-" + n;
    const cached = localStorage.getItem(key);
    if (cached) {
      ayahTimings = JSON.parse(cached);
      if (Array.isArray(ayahTimings) && ayahTimings.length) {
        setStatus(t(lang, "surahReady", label));
        return;
      }
    }
    const url = `https://api.mp3quran.net/v4/recitations/mahmoud-husary/r1/surahs/${n}/ayah-timings`;
    const r = await fetch(url);
    if (!r.ok) throw Error("timings unavailable");
    const j = await r.json();
    const raw = j.data?.ayahs || j.data?.timings || j.ayahs || j.timings || [];
    ayahTimings = raw
      .map(x => Array.isArray(x) ? x : [x.ayah ?? x.number, x.start_ms ?? x.startMs ?? x.start, x.end_ms ?? x.endMs ?? x.end])
      .filter(x => x.length >= 3)
      .map(x => [Number(x[0]), Number(x[1]), Number(x[2])]);
    if (!ayahTimings.length) throw Error("empty timings");
    try { localStorage.setItem(key, JSON.stringify(ayahTimings)); } catch (e) {}
    setStatus(t(lang, "surahReady", label));
  } catch (e) {
    ayahTimings = [];
    setStatus(t(lang, "timingsUnavailable"));
  }
}

function markAyah(n) {
  saveReadingPosition(selected, n);
  highlightSavedAyah(n, true);
}

async function startFromAyah() {
  const n = Number(document.getElementById("ayahNumber").value);
  if (!Number.isInteger(n) || n < 1 || (verseCount && n > verseCount)) {
    setStatus(t(lang, "invalidAyah"));
    return;
  }
  saveReadingPosition(selected, n);
  if (!ayahTimings.length) {
    highlightSavedAyah(n, true);
    setStatus(t(lang, "noTimingsForAyah"));
    return;
  }
  const timing = ayahTimings.find(x => x[0] === n);
  if (!timing) {
    setStatus(t(lang, "ayahTimingMissing"));
    return;
  }
  if (!audio.src) {
    const resolved = await resolveAudioSource(selected);
    audio.src = resolved.src;
  }
  verseMode = true;
  markAyah(n);
  audio.currentTime = timing[1] / 1000;
  try {
    await audio.play();
    setStatus(t(lang, "playingFromAyah", surahLabel(selected), n));
  } catch (e) {
    setStatus(t(lang, "pressPlayAfterLoad"));
  }
}

document.getElementById("playFromAyah").onclick = startFromAyah;
document.getElementById("pauseBtn").onclick = () => {
  audio.pause();
  verseMode = false;
  setStatus(t(lang, "paused"));
};
document.getElementById("playBtn").onclick = async () => {
  verseMode = false;
  if (!audio.src) {
    const resolved = await resolveAudioSource(selected);
    audio.src = resolved.src;
  }
  audio.currentTime = 0;
  audio.play().catch(() => setStatus(t(lang, "playError")));
};
document.getElementById("downloadBtn").onclick = async () => {
  const n = selected;
  const key = "husary-surah-" + n;
  setStatus(t(lang, "downloadingSurah"));
  try {
    const fetchTarget = (await hasLocalAudioFile(n)) ? localAudioUrl(n) : remoteAudioUrl(n);
    const response = await fetch(fetchTarget);
    if (!response.ok) throw Error();
    const blob = await response.blob();
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction("audio", "readwrite");
      tx.objectStore("audio").put(blob, key);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl);
    currentBlobUrl = URL.createObjectURL(blob);
    audio.src = currentBlobUrl;
    audio.load();
    savedSurahs.add(n);
    setStatus(t(lang, "downloadedSuccess", surahLabel(n)));
    render(searchInput.value);
  } catch (e) {
    setStatus(t(lang, "downloadFailed"));
  }
};

audio.addEventListener("error", async () => {
  if (audio.dataset.sourceType === "local-file") {
    audio.dataset.sourceType = "remote";
    audio.src = remoteAudioUrl(selected);
    audio.load();
  }
});

audio.addEventListener("timeupdate", () => {
  document.getElementById("progressBar").style.width = (audio.duration ? audio.currentTime / audio.duration * 100 : 0) + "%";
  if (ayahTimings.length) {
    const ms = audio.currentTime * 1000;
    const tItem = ayahTimings.find(x => ms >= x[1] && ms < x[2]);
    if (tItem && tItem[0] !== currentAyah) markAyah(tItem[0]);
  }
});

audio.addEventListener("ended", () => {
  verseMode = false;
  setStatus(t(lang, "surahEnded", surahLabel(selected)));
});

searchInput.addEventListener("input", e => render(e.target.value));
searchInput.addEventListener("keydown", e => {
  if (e.key === "Enter") {
    const matches = getMatchingSurahs(searchInput.value);
    if (matches.length > 0) {
      e.preventDefault();
      selectSurahFromSearch(matches[0].number);
    }
  }
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

applyLanguageUI();
refreshSavedSurahs();
choose(1, { restoreSavedAyah: true, scrollToReading: false });



const ADMIN_PIN_HASH = "7a0dbd1cba3f466b660e6328d7ad7848d59b6209ab55d5237ee04653b64be3f2";
const ADMIN_UNLOCK_KEY = "husary-admin-unlocked-v15";
const ADMIN_MANAGER_NAME = "Aland Haji";

const adminToggleBtn = document.getElementById("adminToggleBtn");
const adminLockCard = document.getElementById("adminLockCard");
const adminPinInput = document.getElementById("adminPinInput");
const adminUnlockBtn = document.getElementById("adminUnlockBtn");
const adminCancelLockBtn = document.getElementById("adminCancelLockBtn");
const adminLockMsg = document.getElementById("adminLockMsg");

const adminPanel = document.getElementById("adminPanel");
const adminManagerBadge = document.getElementById("adminManagerBadge");
const lockAdminBtn = document.getElementById("lockAdminBtn");
const closeAdminBtn = document.getElementById("closeAdminBtn");
const adminStatsEl = document.getElementById("adminStats");
const adminStatusEl = document.getElementById("adminStatus");
const scanLocalAudioBtn = document.getElementById("scanLocalAudioBtn");
const deleteCurrentSavedBtn = document.getElementById("deleteCurrentSavedBtn");
const clearCacheBtn = document.getElementById("clearCacheBtn");
const localAudioReportEl = document.getElementById("localAudioReport");

function syncAdminManagerLabel() {
  if (adminManagerBadge) {
    adminManagerBadge.textContent = `المدير: ${ADMIN_MANAGER_NAME}`;
  }
}

function isAdminUnlocked() {
  try {
    return sessionStorage.getItem(ADMIN_UNLOCK_KEY) === "1";
  } catch (e) {
    return false;
  }
}

function setAdminUnlocked(val) {
  try {
    if (val) sessionStorage.setItem(ADMIN_UNLOCK_KEY, "1");
    else sessionStorage.removeItem(ADMIN_UNLOCK_KEY);
  } catch (e) {}
}

async function sha256Hex(str) {
  if (window.crypto && window.crypto.subtle) {
    const buf = new TextEncoder().encode(str);
    const digest = await window.crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function setAdminStatus(msg) {
  if (adminStatusEl) adminStatusEl.textContent = msg;
}

function renderAdminStats() {
  syncAdminManagerLabel();
  if (!adminStatsEl) return;
  const cachedTextCount = surahs.filter(s => localStorage.getItem("husary-text-" + s.number)).length;
  const cachedTimingsCount = surahs.filter(s => localStorage.getItem("husary-timings-" + s.number)).length;
  const savedAyahsCount = Object.keys(readingPositions || {}).length;
  adminStatsEl.innerHTML = `
    <div class="stat-box"><strong>${savedSurahs.size} / 114</strong><span>سور محفوظة أو متاحة محلياً</span></div>
    <div class="stat-box"><strong>${cachedTextCount} / 114</strong><span>نصوص محفوظة بالكاش</span></div>
    <div class="stat-box"><strong>${cachedTimingsCount} / 114</strong><span>توقيتات محفوظة بالكاش</span></div>
    <div class="stat-box"><strong>${savedAyahsCount}</strong><span>مواضع قراءة محفوظة</span></div>
  `;
}

function openAdminPanelView(welcomeMsg = "") {
  syncAdminManagerLabel();
  if (adminLockCard) adminLockCard.hidden = true;
  if (adminPanel) {
    adminPanel.hidden = false;
    renderAdminStats();
    if (welcomeMsg) setAdminStatus(welcomeMsg);
    adminPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function openAdminFlow() {
  if (isAdminUnlocked()) {
    openAdminPanelView(`مرحباً بك، المدير: ${ADMIN_MANAGER_NAME}`);
  } else {
    if (adminPanel) adminPanel.hidden = true;
    if (adminLockCard) {
      adminLockCard.hidden = false;
      if (adminLockMsg) adminLockMsg.textContent = "";
      if (adminPinInput) {
        adminPinInput.value = "";
        adminPinInput.focus();
      }
      adminLockCard.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }
}

if (adminToggleBtn) {
  adminToggleBtn.onclick = openAdminFlow;
}

if (adminCancelLockBtn && adminLockCard) {
  adminCancelLockBtn.onclick = () => {
    adminLockCard.hidden = true;
    if (adminLockMsg) adminLockMsg.textContent = "";
  };
}

if (adminUnlockBtn) {
  adminUnlockBtn.onclick = async () => {
    const entered = (adminPinInput ? adminPinInput.value : "").trim();
    if (!entered) {
      if (adminLockMsg) adminLockMsg.textContent = "يرجى إدخال كلمة المرور أولاً.";
      return;
    }
    const enteredHash = await sha256Hex(entered);
    if (enteredHash === ADMIN_PIN_HASH) {
      setAdminUnlocked(true);
      if (adminLockMsg) adminLockMsg.textContent = "";
      openAdminPanelView(`تم فتح لوحة الإدارة — المدير: ${ADMIN_MANAGER_NAME}`);
    } else {
      if (adminLockMsg) adminLockMsg.textContent = "كلمة المرور غير صحيحة.";
    }
  };
}

if (adminPinInput) {
  adminPinInput.addEventListener("keydown", e => {
    if (e.key === "Enter" && adminUnlockBtn) {
      e.preventDefault();
      adminUnlockBtn.click();
    }
  });
}

if (lockAdminBtn) {
  lockAdminBtn.onclick = () => {
    setAdminUnlocked(false);
    if (adminPanel) adminPanel.hidden = true;
    if (adminLockCard) adminLockCard.hidden = true;
  };
}

if (closeAdminBtn && adminPanel) {
  closeAdminBtn.onclick = () => {
    adminPanel.hidden = true;
  };
}

if (scanLocalAudioBtn) {
  scanLocalAudioBtn.onclick = async () => {
    setAdminStatus("جارٍ فحص ملفات الصوت المحلية في مجلد ./audio/ ...");
    localAudioReportEl.innerHTML = "";
    let found = 0;
    for (const s of surahs) {
      const exists = await hasLocalAudioFile(s.number);
      if (exists) {
        found += 1;
        savedSurahs.add(s.number);
      }
      const chip = document.createElement("span");
      chip.className = "local-chip" + (exists ? "" : " missing");
      chip.textContent = `${pad(s.number)} ${s.ar}: ${exists ? "موجود" : "غير موجود"}`;
      localAudioReportEl.appendChild(chip);
    }
    render(searchInput.value);
    renderAdminStats();
    setAdminStatus(`اكتمل الفحص: تم العثور على ${found} ملف صوتي محلي من أصل 114.`);
  };
}

if (deleteCurrentSavedBtn) {
  deleteCurrentSavedBtn.onclick = async () => {
    const n = selected;
    const key = "husary-surah-" + n;
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction("audio", "readwrite");
        tx.objectStore("audio").delete(key);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      savedSurahs.delete(n);
      if (await hasLocalAudioFile(n)) savedSurahs.add(n);
      render(searchInput.value);
      renderAdminStats();
      setAdminStatus(`تم حذف النسخة المخزّنة في المتصفح لسورة ${surahLabel(n)}.`);
    } catch (e) {
      setAdminStatus("تعذر حذف السورة المحفوظة.");
    }
  };
}

if (clearCacheBtn) {
  clearCacheBtn.onclick = () => {
    Object.keys(localStorage).forEach(k => {
      if (k.startsWith("husary-text-") || k.startsWith("husary-timings-")) {
        localStorage.removeItem(k);
      }
    });
    renderAdminStats();
    setAdminStatus("تم تنظيف كاش النصوص والتوقيتات المحلية بنجاح.");
  };
}

syncAdminManagerLabel();


// ===== Prayer Times Module (Permission-based Geolocation + Offline Monthly Cache + Countdown) =====
const PRAYER_COORDS_KEY = "husary-prayer-coords-v1";
const PRAYER_CACHE_KEY = "husary-prayer-calendar-v1";
const PRAYER_KEYS = ["Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"];
const PRAYER_I18N_MAP = {
  Fajr: "prayerFajr",
  Sunrise: "prayerSunrise",
  Dhuhr: "prayerDhuhr",
  Asr: "prayerAsr",
  Maghrib: "prayerMaghrib",
  Isha: "prayerIsha"
};

const locatePrayerBtn = document.getElementById("locatePrayerBtn");
const refreshPrayerBtn = document.getElementById("refreshPrayerBtn");
const prayerLocationLabel = document.getElementById("prayerLocationLabel");
const prayerNextBanner = document.getElementById("prayerNextBanner");
const prayerNextName = document.getElementById("prayerNextName");
const prayerCountdown = document.getElementById("prayerCountdown");
const prayerStatusEl = document.getElementById("prayerStatus");

let currentTodayTimings = null;
let currentTomorrowTimings = null;
let prayerCountdownTimer = null;

function setPrayerStatus(msg) {
  if (prayerStatusEl) prayerStatusEl.textContent = msg;
}

function getSavedPrayerCoords() {
  try {
    const raw = localStorage.getItem(PRAYER_COORDS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed.lat === "number" && typeof parsed.lon === "number") {
      return parsed;
    }
  } catch (e) {}
  return null;
}

function savePrayerCoords(coords) {
  try {
    localStorage.setItem(PRAYER_COORDS_KEY, JSON.stringify(coords));
  } catch (e) {}
}

function getSavedPrayerCalendar() {
  try {
    const raw = localStorage.getItem(PRAYER_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && parsed.days && typeof parsed.days === "object") {
      return parsed;
    }
  } catch (e) {}
  return null;
}

function savePrayerCalendar(data) {
  try {
    localStorage.setItem(PRAYER_CACHE_KEY, JSON.stringify(data));
  } catch (e) {}
}

function formatDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function cleanTimeStr(raw) {
  if (!raw) return "--:--";
  const m = String(raw).match(/(\d{1,2}):(\d{2})/);
  if (!m) return "--:--";
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

function updatePrayerLocationBadge() {
  if (!prayerLocationLabel) return;
  const coords = getSavedPrayerCoords();
  if (!coords) {
    prayerLocationLabel.textContent = t(lang, "prayerLocationPrompt");
    return;
  }
  if (coords.city) {
    prayerLocationLabel.textContent = coords.city;
  } else {
    prayerLocationLabel.textContent = `${t(lang, "prayerLocationSaved")} (${coords.lat.toFixed(2)}, ${coords.lon.toFixed(2)})`;
  }
}

function renderPrayerGrid(timings) {
  if (!timings) return;
  PRAYER_KEYS.forEach(k => {
    const el = document.getElementById("time-" + k);
    if (el) el.textContent = timings[k] || "--:--";
  });
}

function parseTimeOnDate(baseDate, hhmm) {
  const m = String(hhmm || "").match(/^(\d{2}):(\d{2})$/);
  if (!m) return null;
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), Number(m[1]), Number(m[2]), 0, 0);
  return d;
}

function updateNextPrayerCountdown() {
  if (!currentTodayTimings || !prayerNextBanner || !prayerNextName || !prayerCountdown) return;
  const now = new Date();
  let targetKey = null;
  let targetDate = null;
  let isTomorrow = false;

  for (const k of PRAYER_KEYS) {
    const dt = parseTimeOnDate(now, currentTodayTimings[k]);
    if (dt && dt.getTime() > now.getTime()) {
      targetKey = k;
      targetDate = dt;
      break;
    }
  }

  if (!targetKey) {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const fallbackTimings = currentTomorrowTimings || currentTodayTimings;
    const dtTomorrow = parseTimeOnDate(tomorrow, fallbackTimings.Fajr);
    if (dtTomorrow) {
      targetKey = "Fajr";
      targetDate = dtTomorrow;
      isTomorrow = true;
    }
  }

  document.querySelectorAll(".prayer-item").forEach(item => {
    item.classList.toggle("next-prayer", item.getAttribute("data-prayer") === targetKey);
  });

  if (!targetKey || !targetDate) {
    prayerNextBanner.hidden = true;
    return;
  }

  const diffMs = Math.max(0, targetDate.getTime() - now.getTime());
  const totalSec = Math.floor(diffMs / 1000);
  const hrs = String(Math.floor(totalSec / 3600)).padStart(2, "0");
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");

  const label = t(lang, PRAYER_I18N_MAP[targetKey]);
  prayerNextName.textContent = isTomorrow ? `${label} ${t(lang, "prayerTomorrowTag")}` : label;
  prayerCountdown.textContent = `${hrs}:${mins}:${secs}`;
  prayerNextBanner.hidden = false;
}

function startPrayerCountdownLoop() {
  if (prayerCountdownTimer) clearInterval(prayerCountdownTimer);
  updateNextPrayerCountdown();
  prayerCountdownTimer = setInterval(updateNextPrayerCountdown, 1000);
}

function loadPrayerFromCache() {
  const cal = getSavedPrayerCalendar();
  if (!cal || !cal.days) return false;
  const now = new Date();
  const todayKey = formatDateKey(now);
  const tomorrowKey = formatDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));

  const keys = Object.keys(cal.days).sort();
  const todayEntry = cal.days[todayKey] || (keys.length ? cal.days[keys[keys.length - 1]] : null);
  if (!todayEntry) return false;

  currentTodayTimings = todayEntry;
  currentTomorrowTimings = cal.days[tomorrowKey] || todayEntry;
  renderPrayerGrid(currentTodayTimings);
  startPrayerCountdownLoop();
  return true;
}

async function resolveCityName(lat, lon) {
  try {
    const res = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=${encodeURIComponent(lang)}`);
    if (!res.ok) return "";
    const j = await res.json();
    const city = j.city || j.locality || j.principalSubdivision || "";
    const country = j.countryName || "";
    return [city, country].filter(Boolean).join("، ");
  } catch (e) {
    return "";
  }
}

async function fetchAndCachePrayerCalendar(lat, lon, silent = false) {
  if (!silent) setPrayerStatus(t(lang, "prayerFetching"));
  const now = new Date();
  const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  const urls = [
    `https://api.aladhan.com/v1/calendar/${now.getFullYear()}/${now.getMonth() + 1}?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}`,
    `https://api.aladhan.com/v1/calendar/${nextMonthDate.getFullYear()}/${nextMonthDate.getMonth() + 1}?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}`
  ];

  const existing = getSavedPrayerCalendar();
  const daysMap = existing && existing.days ? { ...existing.days } : {};

  const responses = await Promise.all(urls.map(u => fetch(u).catch(() => null)));
  let fetchedAny = false;

  for (const res of responses) {
    if (!res || !res.ok) continue;
    const json = await res.json();
    const listDays = Array.isArray(json.data) ? json.data : [];
    listDays.forEach(dayObj => {
      const greg = dayObj?.date?.gregorian?.date; // DD-MM-YYYY
      const timings = dayObj?.timings;
      if (!greg || !timings) return;
      const parts = greg.split("-");
      if (parts.length !== 3) return;
      const isoKey = `${parts[2]}-${parts[1]}-${parts[0]}`;
      daysMap[isoKey] = {
        Fajr: cleanTimeStr(timings.Fajr),
        Sunrise: cleanTimeStr(timings.Sunrise),
        Dhuhr: cleanTimeStr(timings.Dhuhr),
        Asr: cleanTimeStr(timings.Asr),
        Maghrib: cleanTimeStr(timings.Maghrib),
        Isha: cleanTimeStr(timings.Isha)
      };
      fetchedAny = true;
    });
  }

  if (!fetchedAny) throw new Error("Failed to fetch prayer calendar");

  savePrayerCalendar({
    lat,
    lon,
    updatedAt: Date.now(),
    days: daysMap
  });

  loadPrayerFromCache();
  setPrayerStatus(t(lang, "prayerUpdatedOnline"));
}

function requestUserLocationAndLoadPrayers() {
  if (!("geolocation" in navigator)) {
    setPrayerStatus(t(lang, "prayerGeoUnsupported"));
    return;
  }
  setPrayerStatus(t(lang, "prayerRequestingLocation"));
  navigator.geolocation.getCurrentPosition(
    async pos => {
      const lat = Number(pos.coords.latitude.toFixed(4));
      const lon = Number(pos.coords.longitude.toFixed(4));
      const prev = getSavedPrayerCoords();
      savePrayerCoords({ lat, lon, city: prev && prev.city ? prev.city : "" });
      updatePrayerLocationBadge();

      resolveCityName(lat, lon).then(cityName => {
        if (cityName) {
          savePrayerCoords({ lat, lon, city: cityName });
          updatePrayerLocationBadge();
        }
      });

      try {
        await fetchAndCachePrayerCalendar(lat, lon, false);
      } catch (e) {
        const hasCache = loadPrayerFromCache();
        setPrayerStatus(t(lang, hasCache ? "prayerFetchFailedWithCache" : "prayerFetchFailedNoCache"));
      }
    },
    () => {
      setPrayerStatus(t(lang, "prayerPermissionDenied"));
    },
    { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 }
  );
}

async function initPrayerTimes(forceOnlineRefresh = false) {
  updatePrayerLocationBadge();
  const coords = getSavedPrayerCoords();
  const hasCache = loadPrayerFromCache();

  if (!coords) {
    if (!hasCache) setPrayerStatus(t(lang, "prayerNeedLocationFirst"));
    return;
  }

  if (hasCache && !navigator.onLine) {
    setPrayerStatus(t(lang, "prayerLoadedOffline"));
    return;
  }

  if (navigator.onLine) {
    try {
      await fetchAndCachePrayerCalendar(coords.lat, coords.lon, hasCache && !forceOnlineRefresh);
    } catch (e) {
      setPrayerStatus(t(lang, hasCache ? "prayerFetchFailedWithCache" : "prayerFetchFailedNoCache"));
    }
  } else if (hasCache) {
    setPrayerStatus(t(lang, "prayerLoadedOffline"));
  }
}

if (locatePrayerBtn) {
  locatePrayerBtn.onclick = requestUserLocationAndLoadPrayers;
}

if (refreshPrayerBtn) {
  refreshPrayerBtn.onclick = async () => {
    const coords = getSavedPrayerCoords();
    if (!coords) {
      requestUserLocationAndLoadPrayers();
      return;
    }
    await initPrayerTimes(true);
  };
}

window.addEventListener("online", () => {
  const coords = getSavedPrayerCoords();
  if (coords) initPrayerTimes(false);
});

window.addEventListener("offline", () => {
  if (loadPrayerFromCache()) setPrayerStatus(t(lang, "prayerLoadedOffline"));
});

const _origApplyLanguageUI = applyLanguageUI;
applyLanguageUI = function() {
  _origApplyLanguageUI();
  updatePrayerLocationBadge();
  updateNextPrayerCountdown();
  const coords = getSavedPrayerCoords();
  if (coords && navigator.onLine) {
    resolveCityName(coords.lat, coords.lon).then(cityName => {
      if (cityName) {
        savePrayerCoords({ lat: coords.lat, lon: coords.lon, city: cityName });
        updatePrayerLocationBadge();
      }
    });
  }
};

initPrayerTimes(false);


// ===== Hamburger Menu (☰) for Prayer Times & Quran View =====
const navMenuWrap = document.getElementById("navMenuWrap");
const navMenuTrigger = document.getElementById("navMenuTrigger");
const navDrawerMenu = document.getElementById("navDrawerMenu");
const menuQuranBtn = document.getElementById("menuQuranBtn");
const menuPrayerBtn = document.getElementById("menuPrayerBtn");
const prayerSectionEl = document.getElementById("prayerSection");

function closeNavDrawer() {
  if (!navDrawerMenu || !navMenuTrigger) return;
  navDrawerMenu.hidden = true;
  navMenuTrigger.setAttribute("aria-expanded", "false");
}

function setActiveNavTab(tab) {
  if (menuQuranBtn) menuQuranBtn.classList.toggle("active", tab === "quran");
  if (menuPrayerBtn) menuPrayerBtn.classList.toggle("active", tab === "prayer");
}

if (navMenuTrigger && navDrawerMenu) {
  navMenuTrigger.onclick = (e) => {
    e.stopPropagation();
    const isOpen = !navDrawerMenu.hidden;
    navDrawerMenu.hidden = isOpen;
    navMenuTrigger.setAttribute("aria-expanded", String(!isOpen));
  };
}

document.addEventListener("click", (e) => {
  if (navMenuWrap && !navMenuWrap.contains(e.target)) {
    closeNavDrawer();
  }
});

if (menuQuranBtn) {
  menuQuranBtn.onclick = () => {
    if (prayerSectionEl) prayerSectionEl.hidden = true;
    setActiveNavTab("quran");
    closeNavDrawer();
  };
}

if (menuPrayerBtn) {
  menuPrayerBtn.onclick = () => {
    if (prayerSectionEl) {
      prayerSectionEl.hidden = false;
      prayerSectionEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    setActiveNavTab("prayer");
    closeNavDrawer();
    initPrayerTimes(false);
  };
}
