const $ = (e) => document.querySelector(e),
  sendRaw = (e) =>
    new Promise((t) =>
      chrome.runtime.sendMessage(e, (e) => {
        try {
          e && e.limit && "function" == typeof openProModal && openProModal(e);
        } catch {}
        t(e);
      }),
    ),
  send = async (e) => {
    const t = await sendRaw(e);
    if (!t || !t.duplicate) return t;
    return (await askModalConfirm({
      title: "Already downloaded",
      message: "You already downloaded this video. Download it again?",
      confirmText: "Download again",
    }))
      ? sendRaw({ ...e, allowDuplicate: !0 })
      : { ok: !1, cancelled: !0, error: "Download cancelled." };
  };
let lastDlTriggerAt = 0;
function takeDlCooldown(e, t = 500) {
  const a = Date.now();
  return (
    !(a - lastDlTriggerAt < t) &&
    ((lastDlTriggerAt = a),
    e &&
      ((e.disabled = !0),
      (e.dataset.cooling = "1"),
      setTimeout(() => {
        try {
          (delete e.dataset.cooling, (e.disabled = !1));
        } catch {}
      }, t)),
    !0)
  );
}
const esc = (e) =>
    String(e ?? "").replace(
      /[&<>"']/g,
      (e) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[e],
    ),
  fmtSize = (e) => {
    if (!e) return "";
    const t = e / 1048576;
    return t >= 1024
      ? (t / 1024).toFixed(2) + " GB"
      : (t < 10 ? t.toFixed(1) : Math.round(t)) + " MB";
  },
  fmtDur = (e) => {
    if (!e || !isFinite(e)) return "0:00";
    e = Math.max(0, Math.round(e));
    const t = Math.floor(e / 3600),
      a = Math.floor((e % 3600) / 60),
      s = String(e % 60).padStart(2, "0");
    return t ? `${t}:${String(a).padStart(2, "0")}:${s}` : `${a}:${s}`;
  },
  fmtEta = (e) => {
    if (!e || !isFinite(e)) return "";
    const t = Math.round(e);
    if (t < 60) return "~" + t + "s left";
    const a = Math.floor(t / 60);
    return a < 60
      ? `~${a}m ${t % 60}s left`
      : `~${Math.floor(a / 60)}h ${a % 60}m left`;
  },
  parseTime = (e) => {
    const t = String(e || "")
      .trim()
      .split(":")
      .map(Number);
    return t.some((e) => !Number.isFinite(e) || e < 0)
      ? null
      : 1 === t.length
        ? t[0]
        : 2 === t.length
          ? 60 * t[0] + t[1]
          : 3 === t.length
            ? 3600 * t[0] + 60 * t[1] + t[2]
            : null;
  },
  fmtWhen = (e) => {
    const t = new Date(e);
    return (
      (t.toDateString() === new Date().toDateString()
        ? "Today"
        : t.toLocaleDateString()) +
      " " +
      t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    );
  },
  hostOf = (e) => {
    try {
      return new URL(e).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  },
  icon = (e) =>
    `<svg class="ic" aria-hidden="true"><use href="#i-${e}"/></svg>`,
  tKey = (e) => (globalThis.CSI18n ? CSI18n.t(e) : e);
let tab,
  entries = [],
  jobs = {},
  historyList = [],
  scheduledList = [],
  scanTok = 0,
  lastSig = "",
  curView = "vMain",
  pageBlocked = !1,
  autoOn = !1,
  pending = 0;
const URL_PARAMS = new URLSearchParams(location.search),
  IS_POPUP = "1" === URL_PARAMS.get("popup"),
  IS_STANDALONE = "1" === URL_PARAMS.get("standalone"),
  PICK_FILE_ON_OPEN = "1" === URL_PARAMS.get("pickFile"),
  PICK_STUDIO_ON_OPEN = "1" === URL_PARAMS.get("pickStudio"),
  PICK_FILE_NAME = URL_PARAMS.get("pickName") || "";
IS_POPUP && document.body && document.body.classList.add("is-popup");
let decoyMode = !1,
  decoyHash = "",
  defQuality = "ask",
  instantDl = !1,
  instantArmed = !0;
const expandedQ = new Set(),
  audioTracksSel = new Map(),
  subMultiSel = new Map(),
  subSelMap = new Map();
let vidSearch = "",
  vidTypeFilter = "video",
  vidSort = "best",
  shownKeys = new Set(),
  shownEntries = [],
  pageSubtitles = [],
  pageSubSelIdx = 0,
  pageSubTransLang = "",
  privacyOn = !1,
  pinHash = "",
  customNames = new Map(),
  embedSub = new Map(),
  burnSubMap = new Set(),
  subTransLang = new Map();
const subLangProbeCache = new Map(),
  subLangProbeInFlight = new Set();
let appTheme = "system",
  appLang = "auto",
  notifEnabled = !0,
  crashOptIn = !1,
  schedMode = "now",
  schedTime = "23:00";
const parseConcVal = (e, t = 10) => {
  if ("" === e || null == e) return t;
  const a = Number(e);
  return Number.isFinite(a) && a >= 0 ? Math.floor(a) : t;
};
let queueConcurrency = 10,
  speedLimitBps = 0,
  dragSrcId = null;
function syncConcSelects(e, t = !0) {
  const a = String(parseConcVal(e, 10)),
    s = t
      ? [$("#concSel"), $("#dlConcSel"), $("#bkConcSel")]
      : [$("#concSel"), $("#dlConcSel")];
  for (const e of s)
    if (e) {
      if (![...e.options].some((e) => e.value === a)) {
        const t = document.createElement("option");
        ((t.value = a),
          (t.textContent = "0" === a ? "No limit" : a),
          e.appendChild(t));
      }
      e.value = a;
    }
}
let autoLockMin = 0,
  autoLockTimer = null,
  savedVideos = [],
  bookmarksList = [],
  foldersList = ["General"],
  bmCategories = [],
  bmActiveCategory = null,
  bmSearchQuery = "",
  clipSearchQuery = "",
  clipFolderFilter = "ALL",
  clipTagFilter = "ALL",
  cardFolders = new Map(),
  cardTags = new Map(),
  pcDirHandle = null,
  cardFoldersTouched = new Set(),
  cardTagsTouched = new Set(),
  cardTabMap = new Map(),
  cardRatioMap = new Map(),
  cardCropPan = new Map(),
  cardRemoveAudio = new Set(),
  cardTempMap = new Map(),
  cardTempHoursMap = new Map(),
  cardRotateMap = new Map(),
  cardFlipSet = new Set(),
  cardSplitSet = new Set(),
  cardWatermarkMap = new Map(),
  dlSelectedMap = new Map(),
  hideStorageMeter = !1,
  renamingJobId = null,
  renamingJobDraft = "",
  pendingJobsRender = !1,
  dlSubView = "downloads";
const cache = new Map(),
  trimState = new Map();
async function registerBlobDownload(e, t) {
  try {
    await send({ type: "registerBlobDownload", url: e, filename: t });
  } catch {}
}
async function maybeAskForReview(e) {
  return;
  const { reviewDone: t, browserStarts: a } = await chrome.storage.local.get([
    "reviewDone",
    "browserStarts",
  ]);
  if (t) return;
  if ((Number(a) || 0) < 5) return;
  const { reviewShownThisSession: s } = await chrome.storage.session.get(
    "reviewShownThisSession",
  );
  s ||
    (await chrome.storage.session.set({ reviewShownThisSession: !0 }),
    setTimeout(() => {
      !(($("#settingsPanel") && !$("#settingsPanel").hidden) || privacyOn) &&
        $("#reviewModal") &&
        ($("#reviewModal").hidden = !1);
    }, 2500));
}
function reviewUrl() {
  return `https://chromewebstore.google.com/detail/${(CONFIG.CHROME_STORE_ID || chrome.runtime.id || "").trim()}/reviews`;
}
($("#reviewGo") &&
  ($("#reviewGo").onclick = async () => {
    (await chrome.storage.local.set({ reviewDone: !0 }),
      ($("#reviewModal").hidden = !0),
      chrome.tabs.create({ url: reviewUrl() }));
  }),
  $("#reviewLater") &&
    ($("#reviewLater").onclick = () => {
      $("#reviewModal").hidden = !0;
    }));
let toastTimer = null;
function showToast(e) {
  const t = $("#snaglyToast");
  t &&
    (clearTimeout(toastTimer),
    (t.textContent = e),
    (t.hidden = !1),
    (toastTimer = setTimeout(() => {
      t.hidden = !0;
    }, 4200)));
}
HLS.setGuard((e) => pageBlocked || !!BlockedSites.matchUrl(e));
let proState = {
  isPro: !0,
  adMode: !1,
  left: { single: 25, bulk: 25, srt: 999999 },
  limits: { single: 25, bulk: 25, srt: 0, maxHeight: 4320, bulkSelect: 10 },
};
const isPro = () => !!proState.isPro,
  isLockedQ = () => !1;
async function refreshPro() {
  const e = isPro();
  try {
    proState = await SnaglyCredits.snapshot();
  } catch {}
  if (
    (renderProUi(),
    e !== isPro() &&
      void 0 !== shownEntries &&
      shownEntries.length &&
      "function" == typeof render)
  )
    try {
      render();
    } catch {}
}
function renderProUi() {
  const e = $("#proBtn"),
    t = $("#adModeBar"),
    a = $("#adModeToggle");
  if (
    (document.querySelectorAll(".pro-crown").forEach((e) => {
      e.hidden = isPro();
    }),
    t && (t.hidden = isPro() || privacyOn),
    a && !isPro() && (a.checked = !1 !== proState.adMode),
    e)
  ) {
    const t = proState.left || {},
      a = proState.free || t,
      s = (e) =>
        '<svg class="ic" aria-hidden="true"><use href="#i-' + e + '"/></svg>',
      n = (e) =>
        '<b class="' + (e > 0 ? "" : "zero") + '">' + (Number(e) || 0) + "</b>",
      o = !(isPro() || Number(t.single) > 0);
    ((e.innerHTML = isPro()
      ? s("crown") + "<b>Pro</b>"
      : o
        ? "<b>Free</b>"
        : s("bolt") + n(a.single)),
      e.classList.toggle("get-free", !1),
      e.classList.toggle("pro-on", isPro()),
      (e.hidden = isPro()));
    const r = $("#proTopBtn");
    (r &&
      (r.classList.toggle("is-pro", isPro()),
      (r.title = isPro() ? "Snagly Pro is active" : "Get Snagly Pro"),
      ($("#proTopLbl").textContent = isPro() ? "Pro" : "Get Pro")),
      (e.title = isPro()
        ? "Snagly Pro is active"
        : "Free plan: " +
          a.single +
          " of 25 downloads left today. 4K and subtitles free, bulk up to 10 at a time. Go Pro for no limit, and downloads that stay safe even if your PC shuts down."));
  }
}
async function phoneAllowedUi() {
  return (
    await refreshPro(),
    !!(isPro() || ((proState.left && proState.left.single) || 0) > 0) ||
      (openProModal({
        code: "LIMIT_PHONE",
        message:
          "You have used your 25 free downloads for today. Go Pro to send unlimited videos to your phone.",
      }),
      !1)
  );
}
async function openProModal(e) {
  return;
  globalThis.snaglyTrack &&
    globalThis.snaglyTrack("pro_modal", { code: (e && e.code) || "manual" });
  const t = $("#proModal");
  if (!t) return;
  await refreshPro();
  const a = await SnaglyLicense.info(),
    s = isPro();
  $("#proModalTitle").textContent = s
    ? "Snagly Pro"
    : e && "PRO_QUALITY" === e.code
      ? "This quality is Pro"
      : e && e.code
        ? "Free limit reached"
        : "Go Pro";
  const n = $("#proModalMsg");
  (s
    ? (n.textContent =
        "Pro is active on this device" +
        (a.masked ? " (key " + a.masked + ")" : "") +
        ". No download limit, and your downloads stay safe even if your PC shuts down.")
    : e && e.message
      ? (n.textContent = e.message)
      : (n.textContent =
          "inactive" === a.state
            ? "Your license is no longer active (cancelled, expired or refunded). You are on the Free plan."
            : "You are on the Free plan. Pro removes every daily limit."),
    ($("#proFreeBox").hidden = s),
    ($("#proActiveBox").hidden = !s),
    ($("#proFeedback").textContent = ""),
    ($("#proFeedback").className = "credit-feedback"),
    (t.hidden = !1));
}
function closeProModal() {
  const e = $("#proModal");
  e && (e.hidden = !0);
}
function initProUi() {
  ($("#proBtn") && ($("#proBtn").onclick = () => openProModal(null)),
    $("#adModeToggle") &&
      $("#adModeToggle").addEventListener("change", async (e) => {
        if (!e.target.checked && !isPro())
          return (
            (e.target.checked = !0),
            await chrome.storage.local
              .set({ adModeEnabled: !0 })
              .catch(() => {}),
            void openProModal({
              code: "AD_MODE_PRO",
              message: "Upgrade to Snagly Pro to turn off this option.",
            })
          );
        (await SnaglyCredits.setAdModeEnabled(e.target.checked),
          await refreshPro());
      }),
    $("#proModalClose") && ($("#proModalClose").onclick = closeProModal),
    $("#proModal") &&
      $("#proModal").addEventListener("click", (e) => {
        "proModal" === e.target.id && closeProModal();
      }));
  const e = (e, t) => {
    const a = $("#proFeedback");
    ((a.textContent = e),
      (a.className = "credit-feedback " + (t ? "ok" : "err")));
  };
  ($("#proActivateBtn") &&
    ($("#proActivateBtn").onclick = async () => {
      const t = $("#proActivateBtn");
      ((t.disabled = !0), e("Checking your key…", !0));
      const a = await SnaglyLicense.activate($("#proKeyInp").value);
      ((t.disabled = !1),
        a.ok
          ? (($("#proKeyInp").value = ""),
            await refreshPro(),
            await openProModal(null),
            showToast(
              "Snagly Pro activated. Thank you for supporting indie software!",
            ))
          : e(a.error || "Could not activate.", !1));
    }),
    $("#proDeactivateBtn") &&
      ($("#proDeactivateBtn").onclick = async () => {
        const e = $("#proDeactivateBtn");
        e.disabled = !0;
        const t = await SnaglyLicense.deactivate();
        if (((e.disabled = !1), !t.ok))
          return (
            ($("#proFeedback").textContent = t.error),
            void ($("#proFeedback").className = "credit-feedback err")
          );
        (await refreshPro(),
          await openProModal(null),
          showToast(
            "This device was deactivated. You can use the key on another device now.",
          ));
      }));
  let t = "yearly";
  const a = {
    monthly: "Buy Monthly · $4.99",
    yearly: "Buy Yearly · $29.99",
    lifetime: "Buy Lifetime · $69.99",
  };
  (document.querySelectorAll("#planBox .plan-btn").forEach((e) => {
    e.onclick = () => {
      ((t = e.dataset.plan),
        document.querySelectorAll("#planBox .plan-btn").forEach((t) => {
          (t.classList.toggle("sel", t === e),
            t.setAttribute("aria-checked", String(t === e)));
        }),
        ($("#proPlansBtn").textContent = a[t]));
    };
  }),
    $("#proPlansBtn") &&
      ($("#proPlansBtn").onclick = () =>
        chrome.tabs.create({
          url:
            (CONFIG.CHECKOUT_URLS && CONFIG.CHECKOUT_URLS[t]) ||
            CONFIG.PRICING_URL,
        })),
    $("#proTopBtn") && ($("#proTopBtn").onclick = () => openProModal(null)),
    $("#soloNoteX") &&
      ($("#soloNoteX").onclick = async () => {
        (($("#soloNote").hidden = !0),
          await chrome.storage.local
            .set({ soloNotePending: !1 })
            .catch(() => {}));
      }),
    $("#soloNoteMore") &&
      ($("#soloNoteMore").onclick = () => openProModal(null)),
    chrome.storage.local
      .get("soloNotePending")
      .then((e) => {
        e.soloNotePending && $("#soloNote") && ($("#soloNote").hidden = !1);
      })
      .catch(() => {}),
    chrome.storage.onChanged.addListener((e, t) => {
      ("local" === t &&
        (e.license || e.snagly_credits_v2 || e.adModeEnabled || e.bulk_jobs) &&
        refreshPro(),
        "session" === t &&
          e.pendingProModal &&
          e.pendingProModal.newValue &&
          checkPendingProModal());
    }),
    checkPendingProModal(),
    refreshPro());
}
async function checkPendingProModal() {
  try {
    const { pendingProModal: e } =
      await chrome.storage.session.get("pendingProModal");
    if (!e || !e.at || Date.now() - e.at > 2e4) return;
    (await chrome.storage.session.remove("pendingProModal").catch(() => {}),
      $("#proModal") && openProModal(e));
  } catch {}
}
async function sha256(e) {
  const t = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("cs:" + e),
  );
  return Array.from(new Uint8Array(t))
    .map((e) => e.toString(16).padStart(2, "0"))
    .join("");
}
function applyTheme(e) {
  ((appTheme = e || "system"),
    "system" === appTheme
      ? document.documentElement.removeAttribute("data-theme")
      : document.documentElement.setAttribute("data-theme", appTheme),
    document
      .querySelectorAll("#themeSeg button")
      .forEach((e) => e.classList.toggle("on", e.dataset.theme === appTheme)),
    document
      .querySelectorAll("#themeSeg button")
      .forEach((e) =>
        e.setAttribute("aria-checked", String(e.dataset.theme === appTheme)),
      ));
}
function updatePrivacyReport() {}
function applyTranslations() {
  (globalThis.CSI18n &&
    (CSI18n.setLang(appLang),
    document.querySelectorAll("[data-i18n]").forEach((e) => {
      const t = CSI18n.t(e.getAttribute("data-i18n"));
      t && (e.textContent = t);
    })),
    updatePrivacyReport());
}
function setDlSubView(e) {
  dlSubView = "bookmarks" === e ? "bookmarks" : "downloads";
  const t = "bookmarks" === dlSubView;
  ($("#dlMainPane") && ($("#dlMainPane").hidden = t),
    $("#bmPane") && ($("#bmPane").hidden = !t),
    $("#dlSubDlBtn") &&
      ($("#dlSubDlBtn").classList.toggle("on", !t),
      $("#dlSubDlBtn").setAttribute("aria-selected", String(!t))),
    $("#dlShowBookmarksBtn") &&
      ($("#dlShowBookmarksBtn").classList.toggle("on", t),
      $("#dlShowBookmarksBtn").setAttribute("aria-selected", String(t))),
    t && !privacyOn
      ? ((bmActiveCategory = null),
        (bmSearchQuery = ""),
        refreshSavedOrg().catch(() => {}),
        renderBookmarksView())
      : t || privacyOn || (renderJobs(), renderStorageMeter().catch(() => {})));
}
function show(e) {
  ((curView = e),
    document.querySelectorAll(".view").forEach((t) => (t.hidden = t.id !== e)),
    document.querySelectorAll("#tabs button").forEach((t) => {
      const a = t.dataset.v === e;
      (t.classList.toggle("on", a), t.setAttribute("aria-selected", a));
    }),
    "vDl" !== e ||
      privacyOn ||
      (setDlSubView(dlSubView),
      refreshSavedOrg().catch(() => {}),
      renderStorageMeter().catch(() => {})));
}
initProUi();
let savePrefs = { ...SavePrefs.DEFAULT };
function showSaveStatus(e, t) {
  const a = $("#saveStatusMsg");
  a &&
    ((a.hidden = !e),
    (a.textContent = e || ""),
    (a.style.color = t ? "var(--bad)" : "var(--ok)"));
}
function paintPcLocUI() {
  const e = pcDirHandle
    ? "PC Folder: " + pcDirHandle.name
    : "Downloads / " + (savePrefs.folder || "Snagly");
  ($("#setPcLocLbl") && ($("#setPcLocLbl").textContent = e),
    $("#dlPcLocLbl") && ($("#dlPcLocLbl").textContent = e),
    $("#setClearDirBtn") && ($("#setClearDirBtn").hidden = !pcDirHandle),
    $("#dlClearDirBtn") && ($("#dlClearDirBtn").hidden = !pcDirHandle));
}
async function choosePcFolder() {
  if (window.showDirectoryPicker)
    try {
      const e = await window.showDirectoryPicker({
        id: "snagly-pc",
        mode: "readwrite",
      });
      return (
        (pcDirHandle = e),
        "undefined" != typeof CSDB &&
          (await CSDB.put("pcExportDir", e).catch(() => {})),
        await chrome.storage.local
          .set({ pcFolderLabel: e.name, pcFolderUpdatedAt: Date.now() })
          .catch(() => {}),
        paintPcLocUI(),
        showSaveStatus(
          'Download folder set to "' +
            e.name +
            '". Save to PC will write directly there.',
        ),
        e
      );
    } catch (e) {
      if (e && "AbortError" === e.name) return null;
    }
  try {
    (await chrome.tabs.create({ url: chrome.runtime.getURL("p3.html") }),
      showSaveStatus(
        "Opened folder picker tab. Select your PC folder once there.",
      ));
  } catch (e) {
    showSaveStatus(
      "Could not open folder picker: " + ((e && e.message) || e),
      !0,
    );
  }
  return null;
}
async function clearPcFolder() {
  ((pcDirHandle = null),
    "undefined" != typeof CSDB &&
      (await CSDB.del("pcExportDir").catch(() => {})),
    await chrome.storage.local
      .remove(["pcFolderLabel", "pcFolderUpdatedAt"])
      .catch(() => {}),
    paintPcLocUI(),
    showSaveStatus(
      "Reset to Downloads/" + (savePrefs.folder || "Snagly") + ".",
    ));
}
async function uniqueNameInDir(e, t) {
  const a =
      SavePrefs.cleanFile(t || "video.mp4").replace(/^\.+/, "") || "video.mp4",
    s = a.lastIndexOf("."),
    n = s > 0 ? a.slice(0, s) : a,
    o = s > 0 ? a.slice(s) : ".mp4";
  let r = n + o;
  for (let t = 1; t <= 99; t++)
    try {
      (await e.getFileHandle(r, { create: !1 }), (r = `${n} (${t})${o}`));
    } catch {
      return r;
    }
  return `${n}-${Date.now()}${o}`;
}
async function exportVaultFile(e, t) {
  showSaveStatus("");
  const a = await navigator.storage.getDirectory(),
    s = await a.getDirectoryHandle("vault", { create: !0 });
  let n;
  try {
    const t = await s.getFileHandle(e);
    n = await t.getFile();
  } catch {
    n = null;
  }
  if (!n || !n.size)
    return (
      showSaveStatus("Clip is empty or missing from Extension Vault.", !0),
      { ok: !1 }
    );
  const o = t || n.name,
    r = (n.name.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || "mp4",
    i =
      "undefined" != typeof SavePrefs && SavePrefs.cleanFileKeepExt
        ? SavePrefs.cleanFileKeepExt(o, r)
        : SavePrefs.cleanFile(o).replace(/^\.+/, "") || "video." + r;
  if (!pcDirHandle && "undefined" != typeof CSDB)
    try {
      pcDirHandle = await CSDB.get("pcExportDir");
    } catch {}
  if (pcDirHandle)
    try {
      let e = "granted";
      if (
        (pcDirHandle.queryPermission &&
          ((e = await pcDirHandle.queryPermission({ mode: "readwrite" })),
          "granted" !== e &&
            pcDirHandle.requestPermission &&
            (e = await pcDirHandle.requestPermission({ mode: "readwrite" }))),
        "granted" === e)
      ) {
        const e = await uniqueNameInDir(pcDirHandle, i),
          t = await pcDirHandle.getFileHandle(e, { create: !0 }),
          a = await t.createWritable(),
          s = n.stream().getReader();
        try {
          for (;;) {
            const { done: e, value: t } = await s.read();
            if (e) break;
            t && t.byteLength && (await a.write(t));
          }
          await a.close();
        } catch (e) {
          try {
            await a.abort();
          } catch {}
          throw e;
        }
        return (
          showSaveStatus(`Saved "${e}" to PC folder "${pcDirHandle.name}".`),
          { ok: !0, dest: pcDirHandle.name }
        );
      }
    } catch (e) {
      if (e && "AbortError" === e.name) return { ok: !1, cancelled: !0 };
      showSaveStatus(
        "Folder permission expired, falling back to Chrome Downloads.",
        !0,
      );
    }
  const l = URL.createObjectURL(n);
  try {
    const e = await SavePrefs.target(i, (tab && tab.url) || "");
    await registerBlobDownload(l, e.filename);
    const t = await chrome.downloads.download({
      url: l,
      filename: e.filename,
      saveAs: !!e.saveAs,
      conflictAction: "uniquify",
    });
    return await new Promise((a) => {
      let s = !1;
      const n = (e) => {
          s ||
            ((s = !0),
            chrome.downloads.onChanged.removeListener(r),
            clearInterval(i),
            clearTimeout(o),
            setTimeout(() => {
              try {
                URL.revokeObjectURL(l);
              } catch {}
            }, 1500),
            a(e));
        },
        o = setTimeout(() => n({ ok: !0 }), 9e5),
        r = (a) => {
          if (
            a.id === t &&
            a.state &&
            ("complete" === a.state.current ||
              "interrupted" === a.state.current)
          )
            if ("complete" === a.state.current)
              (showSaveStatus(`Saved to Downloads/${e.filename}.`),
                n({ ok: !0, dest: "Downloads/" + e.filename }));
            else {
              const e = (a.error && a.error.current) || "cancelled";
              (showSaveStatus("Download interrupted (" + e + ").", !0),
                n({ ok: !1, cancelled: "USER_CANCELED" === e }));
            }
        },
        i = setInterval(async () => {
          try {
            const [a] = await chrome.downloads.search({ id: t });
            if (a && "complete" === a.state)
              (showSaveStatus(`Saved to Downloads/${e.filename}.`),
                n({ ok: !0, dest: "Downloads/" + e.filename }));
            else if (a && "interrupted" === a.state) {
              const e = a.error || "cancelled";
              (showSaveStatus("Download interrupted (" + e + ").", !0),
                n({ ok: !1, cancelled: "USER_CANCELED" === e }));
            }
          } catch {}
        }, 1e3);
      chrome.downloads.onChanged.addListener(r);
    });
  } catch (e) {
    try {
      URL.revokeObjectURL(l);
    } catch {}
    return (
      showSaveStatus("Could not save to PC: " + ((e && e.message) || e), !0),
      { ok: !1 }
    );
  }
}
function resetAutoLockTimer() {
  (clearTimeout(autoLockTimer),
    privacyOn ||
      !autoLockMin ||
      autoLockMin <= 0 ||
      (autoLockTimer = setTimeout(() => {
        triggerPanicLock(!1);
      }, 6e4 * autoLockMin)));
}
async function triggerPanicLock(e) {
  if (
    (clearTimeout(autoLockTimer),
    (privacyOn = !0),
    await chrome.storage.local.set({ privacyMode: !0 }),
    send({ type: "panicLock", closePanel: !!e }).catch(() => {}),
    updatePrivacyUI(),
    e)
  )
    try {
      window.close();
    } catch {}
}
((globalThis.__csExportVault = exportVaultFile),
  (globalThis.__csChoosePcFolder = choosePcFolder),
  (globalThis.__csRefreshStorageMeter = renderStorageMeter),
  ["mousemove", "mousedown", "keydown", "touchstart", "scroll"].forEach((e) => {
    window.addEventListener(e, () => resetAutoLockTimer(), { passive: !0 });
  }));
let recordingTarget = null;
function paintShortcutUI() {
  const e = SavePrefs.normShortcut(
      savePrefs.panicShortcut,
      SavePrefs.DEFAULT_SHORTCUT,
    ),
    t = SavePrefs.normShortcut(
      savePrefs.openShortcut,
      SavePrefs.DEFAULT_OPEN_SHORTCUT,
    ),
    a = SavePrefs.normShortcut(
      savePrefs.bulkShortcut,
      SavePrefs.DEFAULT_BULK_SHORTCUT,
    );
  ($("#setShortcutKbd") &&
    (($("#setShortcutKbd").textContent =
      "panic" === recordingTarget ? "Press keys…" : e.label),
    $("#setShortcutKbd").classList.toggle("rec", "panic" === recordingTarget)),
    $("#setEditShortcut") &&
      ($("#setEditShortcut").textContent =
        "panic" === recordingTarget ? "Cancel" : "Edit"),
    $("#autoLockHint") &&
      ($("#autoLockHint").textContent =
        `Lock after inactivity (Panic shortcut: ${e.label})`),
    $("#setOpenShortcutKbd") &&
      (($("#setOpenShortcutKbd").textContent =
        "open" === recordingTarget ? "Press keys…" : t.label),
      $("#setOpenShortcutKbd").classList.toggle(
        "rec",
        "open" === recordingTarget,
      )),
    $("#setEditOpenShortcut") &&
      ($("#setEditOpenShortcut").textContent =
        "open" === recordingTarget ? "Cancel" : "Edit"),
    $("#setBulkShortcutKbd") &&
      (($("#setBulkShortcutKbd").textContent =
        "bulk" === recordingTarget ? "Press keys…" : a.label),
      $("#setBulkShortcutKbd").classList.toggle(
        "rec",
        "bulk" === recordingTarget,
      )),
    $("#setEditBulkShortcut") &&
      ($("#setEditBulkShortcut").textContent =
        "bulk" === recordingTarget ? "Cancel" : "Edit"));
}
function askModalConfirm({
  title: e = "Confirm action",
  message: t = "",
  confirmText: a = "Continue",
  cancelText: s = "Cancel",
  danger: n = !1,
} = {}) {
  return new Promise((o) => {
    const r = $("#confirmActionModal");
    if (!r) return o(!1);
    (($("#confirmModalTitle").textContent = e),
      ($("#confirmModalMsg").textContent = t));
    const i = $("#confirmModalYes"),
      l = $("#confirmModalNo"),
      d = $("#confirmModalCancel");
    ((i.textContent = a),
      (i.className = n ? "mini danger-btn" : "mini solid"),
      (l.textContent = s),
      (r.hidden = !1));
    const c = (e) => {
        ((r.hidden = !0),
          (i.onclick = null),
          (l.onclick = null),
          (d.onclick = null),
          (r.onclick = null),
          window.removeEventListener("keydown", u, !0),
          o(e));
      },
      u = (e) => {
        "Escape" === e.key && (e.preventDefault(), c(!1));
      };
    ((i.onclick = () => c(!0)),
      (l.onclick = () => c(!1)),
      (d.onclick = () => c(!1)),
      (r.onclick = (e) => {
        e.target === r && c(!1);
      }),
      window.addEventListener("keydown", u, !0));
  });
}
function paintUiModeSeg(e) {
  const t = "side" === e ? "side" : "popup";
  document.querySelectorAll("#uiModeSeg button[data-uimode]").forEach((e) => {
    const a = e.dataset.uimode === t;
    (e.classList.toggle("on", a), e.setAttribute("aria-pressed", String(a)));
  });
}
function updatePrivacyUI() {
  const e = $("#privacyBtn");
  (e && e.classList.toggle("on", privacyOn),
    $("#privIc use") &&
      $("#privIc use").setAttribute(
        "href",
        privacyOn ? "#i-eye-off" : "#i-eye",
      ),
    $("#privLbl") &&
      ($("#privLbl").textContent = tKey(privacyOn ? "hiddenBtn" : "hideBtn")),
    $("#pinBtn") && $("#pinBtn").classList.toggle("on", privacyOn),
    privacyOn
      ? (($("#settingsPanel").hidden = !0),
        $("#settingsBtn").classList.remove("on"),
        $("#pcSaveLocCard") && ($("#pcSaveLocCard").hidden = !0),
        ($("#dlOrgBar").hidden = !0),
        ($("#storageCard").hidden = !0),
        (dlSubView = "downloads"),
        clearTimeout(autoLockTimer),
        "function" == typeof closeSendToPhoneModal && closeSendToPhoneModal(!0))
      : (resetAutoLockTimer(),
        paintPcLocUI(),
        "vDl" === curView && renderStorageMeter().catch(() => {})),
    ($("#globalShield").hidden = !privacyOn),
    ($("#settingsBtn").hidden = privacyOn));
  const t = !$("#settingsPanel").hidden;
  ($("#adModeBar") && ($("#adModeBar").hidden = privacyOn || t || isPro()),
    ($("#tabs").hidden = privacyOn || t),
    ($("#main").hidden = privacyOn || t),
    renderJobs(),
    renderBookmarksView(),
    window.dispatchEvent(
      new CustomEvent("cs-privacy", {
        detail: { privacyOn, decoy: decoyMode },
      }),
    ));
}
async function requestUnlockUi() {
  privacyOn &&
    (pinHash
      ? (($("#unlockErr").textContent = ""),
        ($("#unlockInput").value = ""),
        ($("#unlockPanel").hidden = !1),
        $("#unlockInput").focus())
      : ((privacyOn = !1),
        (decoyMode = !1),
        await chrome.storage.local.set({ privacyMode: !1 }),
        updatePrivacyUI()));
}
(window.addEventListener(
  "keydown",
  async (e) => {
    if (recordingTarget) {
      if (["Control", "Alt", "Shift", "Meta", "OS"].includes(e.key)) return;
      (e.preventDefault(), e.stopPropagation());
      const t = recordingTarget,
        a =
          "open" === t
            ? "#setOpenShortcutHint"
            : "bulk" === t
              ? "#setBulkShortcutHint"
              : "#setShortcutHint";
      if ("Escape" === e.key)
        return ((recordingTarget = null), void paintShortcutUI());
      if (!(
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        /^F([1-9]|1[0-2])$/.test(e.key)
      ))
        return void (
          $(a) && ($(a).textContent = "Include Alt, Ctrl, or Meta with a key.")
        );
      const s =
          "open" === t
            ? SavePrefs.DEFAULT_OPEN_SHORTCUT
            : "bulk" === t
              ? SavePrefs.DEFAULT_BULK_SHORTCUT
              : SavePrefs.DEFAULT_SHORTCUT,
        n = SavePrefs.normShortcut(
          {
            altKey: e.altKey,
            ctrlKey: e.ctrlKey,
            shiftKey: e.shiftKey,
            metaKey: e.metaKey,
            key: e.key.toLowerCase(),
          },
          s,
        );
      recordingTarget = null;
      const o =
        "open" === t
          ? { openShortcut: n }
          : "bulk" === t
            ? { bulkShortcut: n }
            : { panicShortcut: n };
      return (
        (savePrefs = await SavePrefs.set(o)),
        paintShortcutUI(),
        void ($(a) && ($(a).textContent = `Saved shortcut: ${n.label}`))
      );
    }
    if (
      SavePrefs.matchShortcut(
        e,
        savePrefs.panicShortcut,
        SavePrefs.DEFAULT_SHORTCUT,
      )
    )
      return (e.preventDefault(), void triggerPanicLock(!1));
    if (
      SavePrefs.matchShortcut(
        e,
        savePrefs.bulkShortcut,
        SavePrefs.DEFAULT_BULK_SHORTCUT,
      )
    ) {
      e.preventDefault();
      const t = await send({ type: "toggleBulkBar" });
      t && t.ok
        ? showToast(
            t.enabled
              ? `Bulk selection window opened on ${t.host}`
              : `Bulk selection window closed on ${t.host}`,
          )
        : t && t.error && showToast(t.error);
    }
  },
  !0,
),
  $("#privacyBtn") &&
    ($("#privacyBtn").onclick = async () => {
      privacyOn ? await requestUnlockUi() : await triggerPanicLock(!1);
    }),
  $("#globalUnlockBtn") &&
    ($("#globalUnlockBtn").onclick = () => requestUnlockUi()),
  ($("#unlockCancel").onclick = () => {
    $("#unlockPanel").hidden = !0;
  }),
  ($("#unlockGo").onclick = async () => {
    const e = $("#unlockInput").value.trim(),
      t = await sha256(e),
      a = !!decoyHash && t === decoyHash;
    t === pinHash || a
      ? (($("#unlockPanel").hidden = !0),
        (decoyMode = a),
        await chrome.storage.session.set({ decoyMode: a }),
        (privacyOn = !1),
        await chrome.storage.local.set({ privacyMode: !1 }),
        updatePrivacyUI())
      : ($("#unlockErr").textContent = "Incorrect PIN.");
  }));
const activePinHash = () => (decoyMode ? decoyHash : pinHash);
function syncPinPanelMode() {
  const e = !!activePinHash();
  ($("#setPinSummary") &&
    ($("#setPinSummary").textContent = e ? "On" : "Not set"),
    $("#decoyWrap") &&
      (($("#decoyWrap").hidden = decoyMode || !e),
      $("#decoyClear") && ($("#decoyClear").hidden = !decoyHash),
      $("#decoySave") &&
        ($("#decoySave").textContent = decoyHash
          ? "Change decoy"
          : "Save decoy")),
    $("#pinCurWrap") && ($("#pinCurWrap").hidden = !e),
    $("#pinCurInput") && ($("#pinCurInput").value = ""),
    ($("#pinInput").value = ""),
    ($("#pinInput").placeholder = e
      ? "New 4-digit PIN (or Delete)"
      : "4-digit PIN"),
    ($("#pinSave").textContent = e ? "Update PIN" : "Save PIN"),
    ($("#pinClear").hidden = !e),
    ($("#pinTitle").textContent = e
      ? "Verify current PIN to change or delete"
      : "Set optional 4-digit unlock PIN"));
}
function pinSaved(e) {
  syncPinPanelMode();
  const t = $("#pinMsg");
  ((t.className = "pin-msg ok"), (t.textContent = e));
}
async function checkCurrentPin() {
  const e = activePinHash(),
    t = ($("#pinCurInput") ? $("#pinCurInput").value : "").trim();
  return /^\d{4}$/.test(t) && (await sha256(t)) === e;
}
function updateSettingsSummaries() {
  const e = $("#settingsPanel");
  if (!e) return;
  const t =
      ($("#setSubfolderInp") && $("#setSubfolderInp").value.trim()) || "Snagly",
    a = $("#setTempDefault") && $("#setTempDefault").checked;
  if (
    ($("#setSaveLocSummary") &&
      ($("#setSaveLocSummary").textContent = a ? `${t} · Temp` : t),
    $("#setFormatSummary"))
  ) {
    const e = !$("#setAutoConvertMp4") || $("#setAutoConvertMp4").checked,
      t = $("#setAutoTranslateSubs") && $("#setAutoTranslateSubs").checked;
    $("#setFormatSummary").textContent = t
      ? (e ? "MP4" : "Original") + " · SRT"
      : e
        ? "MP4"
        : "Original";
  }
  if ($("#setOrgSummary")) {
    const e = $("#setAutoCategorize") && $("#setAutoCategorize").checked,
      t = $("#setAutoTag") && $("#setAutoTag").checked;
    $("#setOrgSummary").textContent =
      e && t ? "Folders + Tags" : e ? "Folders" : t ? "Tags On" : "Off";
  }
  if ($("#setWmSummary")) {
    const e = $("#setWmEnabled") && $("#setWmEnabled").checked,
      t = $("#setWmText") && $("#setWmText").value.trim();
    $("#setWmSummary").textContent = e ? t || "Enabled" : "Off";
  }
  if ($("#setLookSummary")) {
    const t = e.querySelector(
        "#themeSeg button[aria-checked='true'], #themeSeg button.on",
      ),
      a = t ? t.textContent.trim() : "System",
      s = $("#langSel"),
      n = (s && s.selectedIndex >= 0 && s.options[s.selectedIndex].text) || "";
    $("#setLookSummary").textContent = n ? `${a} · ${n.split(" ")[0]}` : a;
  }
  if (
    ($("#setNamingSummary") &&
      $("#tplInput") &&
      ($("#setNamingSummary").textContent = (
        $("#tplInput").value || "{title}"
      ).trim()),
    $("#setSpeedSummary"))
  ) {
    const e =
        $("#concSel") && "0" === $("#concSel").value
          ? "∞"
          : ($("#concSel") && $("#concSel").value) || "10",
      t = $("#speedSel"),
      a =
        t && "custom" === t.value
          ? `${($("#speedCustom") && $("#speedCustom").value) || "?"} MB/s`
          : t && t.selectedIndex >= 0
            ? t.options[t.selectedIndex].text
            : "Unlimited";
    $("#setSpeedSummary").textContent = `${e}x · ${a}`;
  }
  if ($("#setSchedSummary")) {
    const t = e.querySelector("#schedModeSeg button[aria-checked='true']");
    $("#setSchedSummary").textContent = t ? t.textContent.trim() : "Immediate";
  }
  if ($("#setQualSummary") && $("#defQualitySel")) {
    const e = $("#defQualitySel").value,
      t = $("#instantChk") && $("#instantChk").checked,
      a = "ask" === e ? "Ask" : "best" === e ? "Best" : `${e}p`;
    $("#setQualSummary").textContent = t ? `${a} · Instant` : a;
  }
  if ($("#setPrivSummary") && $("#autoLockSel")) {
    const e = $("#autoLockSel").value;
    $("#setPrivSummary").textContent =
      "0" === e ? "Lock: Never" : `Lock: ${e}m`;
  }
}
function toggleSettings(e) {
  if (privacyOn) return;
  const t = void 0 !== e ? e : $("#settingsPanel").hidden;
  (($("#settingsPanel").hidden = !t),
    $("#settingsBtn").classList.toggle("on", t),
    ($("#tabs").hidden = t),
    ($("#main").hidden = t),
    t &&
      (($("#pinMsg").textContent = ""),
      syncPinPanelMode(),
      loadCrashPreview(),
      renderReplaceRules(),
      renderRememberedSites()
        .catch(() => {})
        .then(() => updateSettingsSummaries()),
      updateSettingsSummaries()));
}
function updateTplPreview() {
  const e =
      ($("#tplInput") && $("#tplInput").value) || SavePrefs.DEFAULT.template,
    t = (tab && hostOf(tab.url)) || "media-lab.org",
    a = SavePrefs.formatName(
      e,
      {
        title: (tab && tab.title) || "Oceanic Acoustics [1080p]",
        resolution: "1080p",
        quality: "1080p",
        codec: "H.264+AAC",
        host: t,
        site: t,
        ext: "mp4",
        url: (tab && tab.url) || "https://media-lab.org/watch/oceanic-stream",
      },
      savePrefs,
    );
  $("#tplPreview") && ($("#tplPreview").textContent = "Preview: " + a + ".mp4");
}
function renderReplaceRules() {
  const e = $("#ruleList");
  if (!e) return;
  const t = Array.isArray(savePrefs.replaceRules) ? savePrefs.replaceRules : [];
  e.innerHTML = t
    .map(
      (e, t) =>
        `<div class="rule-row" data-ridx="${t}">\n    <input type="text" class="r-find" value="${esc(e.find || "")}" placeholder="Find">\n    <input type="text" class="r-rep" value="${esc(e.replace || "")}" placeholder="Replace">\n    <label style="display:inline-flex;align-items:center;gap:2px;font-size:10.5px;white-space:nowrap"><input type="checkbox" class="r-rx" ${e.regex ? "checked" : ""}>Re</label>\n    <button type="button" class="mini bad r-del" title="Remove">×</button>\n  </div>`,
    )
    .join("");
}
async function saveRulesFromDOM() {
  const e = [...document.querySelectorAll("#ruleList .rule-row")].map((e) => ({
    find: e.querySelector(".r-find").value,
    replace: e.querySelector(".r-rep").value,
    regex: e.querySelector(".r-rx").checked,
  }));
  ((savePrefs = await SavePrefs.set({ replaceRules: e })), updateTplPreview());
}
async function loadCrashPreview() {
  if (
    (updatePrivacyReport(),
    ($("#crashLogWrap").hidden = !crashOptIn),
    !crashOptIn)
  )
    return;
  const { crash_log: e = [] } = await chrome.storage.local.get("crash_log");
  (($("#crashCount").textContent = e.length + " entries"),
    ($("#crashPre").textContent = e.length
      ? JSON.stringify(e.slice(0, 5), null, 2)
      : "No error logs recorded."));
}
(($("#pinBtn").onclick = () => {
  privacyOn ? requestUnlockUi() : triggerPanicLock(!1);
}),
  ($("#pinSave").onclick = async () => {
    const e = $("#pinMsg");
    e.className = "pin-msg err";
    const t = activePinHash();
    if (t) {
      const a = ($("#pinCurInput") ? $("#pinCurInput").value : "").trim();
      if (!/^\d{4}$/.test(a) || (await sha256(a)) !== t)
        return (
          (e.textContent = "Current PIN is incorrect."),
          void ($("#pinCurInput") && $("#pinCurInput").focus())
        );
    }
    const a = $("#pinInput").value.trim();
    if (!/^\d{4}$/.test(a))
      return void (e.textContent = "Enter exactly 4 digits for the new PIN.");
    const s = await sha256(a);
    if (decoyMode) {
      if (pinHash && s === pinHash)
        return void (e.textContent = "Choose a different 4-digit PIN.");
      ((decoyHash = s),
        await chrome.storage.local.set({ decoyPinHash: decoyHash }));
    } else
      ((pinHash = s),
        await chrome.storage.local.set({ privacyPinHash: pinHash }));
    pinSaved("PIN saved.");
  }),
  ($("#pinClear").onclick = async () => {
    const e = $("#pinMsg");
    e.className = "pin-msg err";
    const t = activePinHash();
    if (t) {
      const a = ($("#pinCurInput") ? $("#pinCurInput").value : "").trim();
      if (!/^\d{4}$/.test(a) || (await sha256(a)) !== t)
        return (
          (e.textContent = "Enter your current 4-digit PIN to delete it."),
          void ($("#pinCurInput") && $("#pinCurInput").focus())
        );
    }
    (decoyMode
      ? ((decoyHash = ""), await chrome.storage.local.remove("decoyPinHash"))
      : ((pinHash = ""),
        (decoyHash = ""),
        (decoyMode = !1),
        await chrome.storage.local.remove(["privacyPinHash", "decoyPinHash"]),
        await chrome.storage.session.set({ decoyMode: !1 })),
      pinSaved("PIN deleted."));
  }),
  $("#decoySave") &&
    ($("#decoySave").onclick = async () => {
      const e = $("#pinMsg");
      if (((e.className = "pin-msg err"), !(await checkCurrentPin())))
        return void (e.textContent =
          "Enter your current real PIN above to change the decoy PIN.");
      const t = $("#decoyInput").value.trim();
      /^\d{4}$/.test(t)
        ? (await sha256(t)) !== pinHash
          ? ((decoyHash = await sha256(t)),
            await chrome.storage.local.set({ decoyPinHash: decoyHash }),
            ($("#decoyInput").value = ""),
            (e.className = "pin-msg ok"),
            (e.textContent = "Decoy PIN saved."),
            syncPinPanelMode())
          : (e.textContent = "Decoy PIN must be different from your real PIN.")
        : (e.textContent = "Decoy PIN must be exactly 4 digits.");
    }),
  $("#decoyClear") &&
    ($("#decoyClear").onclick = async () => {
      const e = $("#pinMsg");
      ((e.className = "pin-msg err"),
        (await checkCurrentPin())
          ? ((decoyHash = ""),
            await chrome.storage.local.remove("decoyPinHash"),
            (e.className = "pin-msg ok"),
            (e.textContent = "Decoy PIN removed."),
            syncPinPanelMode())
          : (e.textContent =
              "Enter your current real PIN above to remove the decoy PIN."));
    }),
  (function () {
    const e = $("#settingsPanel");
    e &&
      "1" !== e.dataset.accBound &&
      ((e.dataset.accBound = "1"),
      e.querySelectorAll(".bk-acc-toggle").forEach((e) => {
        const t = e.getAttribute("aria-controls"),
          a = t ? document.getElementById(t) : null;
        a &&
          e.addEventListener("click", () => {
            const t = a.hidden;
            ((a.hidden = !t),
              e.setAttribute("aria-expanded", String(t)),
              t &&
                "remSitesToggle" === e.id &&
                renderRememberedSites().catch(() => {}));
          });
      }),
      e.addEventListener("change", () =>
        setTimeout(updateSettingsSummaries, 30),
      ),
      e.addEventListener("input", () =>
        setTimeout(updateSettingsSummaries, 30),
      ),
      e.addEventListener("click", (e) => {
        e.target.closest(".fb-seg button, .tok, .mini") &&
          setTimeout(updateSettingsSummaries, 30);
      }));
  })(),
  ($("#settingsBtn").onclick = () => toggleSettings()),
  ($("#settingsClose").onclick = () => toggleSettings(!1)));
const OB_STEPS = [
  {
    t: "1. Download, Trim & Bulk",
    d: "Free every day: 25 downloads, unlimited subtitles and 4K, with bulk selection up to 10 videos at a time. Go Pro for no limits, and downloads that stay safe even if your PC shuts down.",
  },
  {
    t: "2. Live Recording & Subtitles",
    d: "Record active live videos in real time, choose audio tracks, and download or translate subtitles (free and unlimited).",
  },
  {
    t: "3. Private Vault & Privacy Lock",
    d: "Save files privately inside Extension Vault, extract audio-only .m4a, schedule downloads, organize with folders & tags, or hide everything with Panic Lock (Alt+Shift+H) & Decoy PIN.",
  },
  {
    t: "4. Smart Naming & Save to PC",
    d: "Customize filenames, pick a PC save folder once, or send videos to your phone (counts toward your 25 free downloads a day).",
  },
];
let obStep = 0;
function renderOnboarding(e) {
  if ((($("#onboardCard").hidden = !e), !e)) return;
  const t = OB_STEPS[obStep];
  (($("#obStepLbl").textContent = `Step ${obStep + 1} of ${OB_STEPS.length}`),
    ($("#obTitle").textContent = t.t),
    ($("#obDesc").textContent = t.d),
    ($("#obDots").innerHTML = OB_STEPS.map(
      (e, t) => `<span class="${t === obStep ? "on" : ""}"></span>`,
    ).join("")),
    ($("#obNext").textContent =
      obStep === OB_STEPS.length - 1
        ? tKey("onboardDone")
        : tKey("onboardNext")));
}
function hideStates() {
  ["scanPrompt", "busy", "empty", "blocked", "list"].forEach((e) => {
    const t = $("#" + e);
    t && (t.hidden = !0);
  });
}
function setEmpty(e, t) {
  (hideStates(),
    ($("#newBanner").hidden = !0),
    $("#videoFilterBar") && ($("#videoFilterBar").hidden = !0),
    ($("#empty").hidden = !1),
    ($("#emptyT").textContent = e),
    ($("#emptyS").textContent = t),
    (shownEntries = []),
    (shownKeys = new Set()));
}
function showBlocked() {
  (scanTok++,
    hideStates(),
    ($("#toolbar").hidden = !0),
    $("#siteControlBar") && ($("#siteControlBar").hidden = !0),
    $("#videoFilterBar") && ($("#videoFilterBar").hidden = !0),
    ($("#newBanner").hidden = !0),
    ($("#blocked").hidden = !1));
}
function showScanPrompt(e, t) {
  (scanTok++,
    hideStates(),
    (entries = []),
    (shownEntries = []),
    (shownKeys = new Set()),
    (pageSubtitles = []),
    (pending = 0),
    (lastSig = ""),
    ($("#newBanner").hidden = !0),
    $("#adWaitBadge") && ($("#adWaitBadge").hidden = !0),
    $("#videoFilterBar") && ($("#videoFilterBar").hidden = !0),
    $("#siteControlBar") && ($("#siteControlBar").hidden = !0),
    $("#scanHostLbl") && ($("#scanHostLbl").textContent = e || "this site"),
    $("#scanRememberChk") && ($("#scanRememberChk").checked = !!t),
    $("#scanPrompt") && ($("#scanPrompt").hidden = !1));
}
function syncSiteControlBar(e) {
  const t = $("#siteControlBar");
  t &&
    (e && e.isWeb && !e.blocked && e.scanAllowed
      ? ((t.hidden = !1),
        $("#siteBarHost") &&
          ($("#siteBarHost").textContent =
            e.host || hostOf(tab && tab.url) || ""),
        $("#siteBarBadge") &&
          (($("#siteBarBadge").textContent = e.remembered
            ? tKey("autoDetectOn")
            : tKey("scannedOnceBadge")),
          $("#siteBarBadge").classList.toggle("on", !!e.remembered)),
        $("#siteRememberToggle") &&
          ($("#siteRememberToggle").checked = !!e.remembered))
      : (t.hidden = !0));
}
async function renderRememberedSites() {
  const e = $("#remSitesList");
  if (!e) return;
  const t = await send({ type: "getRememberedSites" }).catch(() => ({
      sites: [],
    })),
    a = Array.isArray(t && t.sites) ? t.sites : [];
  ($("#remSitesCount") &&
    ($("#remSitesCount").textContent =
      `${a.length} ${1 === a.length ? "site" : "sites"}`),
    $("#remSitesClearBtn") && ($("#remSitesClearBtn").hidden = 0 === a.length),
    a.length
      ? (e.innerHTML = a
          .map(
            (e) =>
              `<div class="rem-site-row">\n    <div class="rem-site-info">\n      <b>${esc(e.host || e.origin)}</b>\n      <small>${esc(e.origin)}</small>\n    </div>\n    <button type="button" class="mini bad" data-rem-origin="${esc(e.origin)}">Remove</button>\n  </div>`,
          )
          .join(""))
      : (e.innerHTML =
          '<p class="hint" style="margin:0">No remembered sites yet. Choose &ldquo;Remember this site&rdquo; when scanning a page.</p>'));
}
function pageProbe() {
  const e = [],
    t = [],
    a = [],
    s = [],
    n = new Set(),
    o = new Set(),
    r = (e) => {
      const t = String(e || "").trim();
      if (!t || /^(data:image\/svg|javascript:)/i.test(t)) return null;
      if (/^data:image\//i.test(t)) return t;
      if (/^(data|blob):/i.test(t)) return null;
      try {
        const e = new URL(t, location.href).href;
        return /(?:^|\/)(?:spacer|blank|pixel|transparent|1x1)\.(?:gif|png)(?:\?|#|$)/i.test(
          e,
        ) || /\.svg(?:\?|#|$)/i.test(e)
          ? null
          : e;
      } catch {
        return null;
      }
    },
    i =
      /(^|[\/._-])(preview|thumb|thumbnail|hover|teaser|trailer|promo|intro|outro|sample|mediabook|storyboard|sprite|mosaic|gif)([\/._-]|$)/i,
    l =
      "[class*='ad-playing'],[class*='ad-showing'],[class*='is-ad'],[class*='vjs-ad'],[class*='jw-flag-ads'],[data-ad-playing='true'],[class*='ima-'],[class*='vast']",
    d =
      "a[href], [class*='thumb'], [class*='preview'], [class*='hover'], [class*='related'], [class*='recommend']",
    c = /(?:2160|1440|1080|720|480|360|240|144|4k|2k|uhd|qhd|fhd|hd|sd)/i,
    u = (() => {
      const e = [
        'meta[property="og:image:secure_url"]',
        'meta[property="og:image:url"]',
        'meta[property="og:image"]',
        'meta[name="twitter:image"]',
        'meta[name="twitter:image:src"]',
        'meta[itemprop="thumbnailUrl"]',
        'meta[name="thumbnail"]',
        'link[rel="image_src"]',
        '[itemprop="thumbnailUrl"][content],[itemprop="thumbnailUrl"][href],[itemprop="thumbnailUrl"][src]',
      ];
      for (const t of e)
        for (const e of document.querySelectorAll(t)) {
          const t = r(
            e.getAttribute("content") ||
              e.getAttribute("href") ||
              e.getAttribute("src") ||
              "",
          );
          if (t) return t;
        }
      for (const e of document.querySelectorAll(
        'script[type="application/ld+json"]',
      ))
        try {
          const t = JSON.parse(e.textContent || ""),
            a = Array.isArray(t) ? [...t] : [t];
          for (; a.length;) {
            const e = a.shift();
            if (!e || "object" != typeof e) continue;
            const t =
                e.thumbnailUrl ||
                (e.thumbnail &&
                  ("string" == typeof e.thumbnail
                    ? e.thumbnail
                    : e.thumbnail.url || e.thumbnail.contentUrl)),
              s = Array.isArray(t)
                ? t[0]
                : t && "object" == typeof t
                  ? t.url || t.contentUrl
                  : t,
              n = r(s);
            if (n) return n;
            Array.isArray(e["@graph"]) && a.push(...e["@graph"]);
          }
        } catch {}
      return "";
    })(),
    p = (e) => {
      if (!e) return "";
      const t = (e) => {
          if (!e || "none" === e) return "";
          const t = /url\(\s*["']?([^"')]+)["']?\s*\)/i.exec(e);
          return (t && r(t[1])) || "";
        },
        a =
          e.style && e.style.backgroundImage ? t(e.style.backgroundImage) : "";
      if (a) return a;
      try {
        return t(getComputedStyle(e).backgroundImage);
      } catch {
        return "";
      }
    },
    m = (e) => {
      if (!e) return "";
      const t = r(
        e.getAttribute("data-poster") ||
          e.getAttribute("data-thumb") ||
          e.getAttribute("data-thumbnail") ||
          e.getAttribute("data-bg") ||
          e.getAttribute("data-background") ||
          e.getAttribute("data-image") ||
          e.getAttribute("data-cover") ||
          e.getAttribute("poster") ||
          "",
      );
      if (t) return t;
      const a = p(e);
      if (a) return a;
      for (const t of e.querySelectorAll(
        ".vjs-poster,.jw-preview,.plyr__poster,[data-poster],[data-thumb],[data-thumbnail],[class*='poster'],[class*='preview']",
      )) {
        const e = r(
          t.getAttribute("data-poster") ||
            t.getAttribute("data-thumb") ||
            t.getAttribute("data-thumbnail") ||
            t.getAttribute("data-bg") ||
            t.getAttribute("poster") ||
            "",
        );
        if (e) return e;
        const a = p(t);
        if (a) return a;
      }
      for (const t of e.querySelectorAll("img")) {
        if (
          (1 === t.naturalWidth && 1 === t.naturalHeight) ||
          (1 === t.width && 1 === t.height)
        )
          continue;
        const e = r(
          t.currentSrc ||
            t.src ||
            t.getAttribute("data-src") ||
            t.getAttribute("data-lazy-src") ||
            t.getAttribute("data-original") ||
            "",
        );
        if (e) return e;
      }
      return "";
    },
    h = (e) => {
      let t = e && e.parentElement;
      for (
        let e = 0;
        e < 4 && t && t !== document.body && t !== document.documentElement;
        e++, t = t.parentElement
      ) {
        const e = m(t);
        if (e) return e;
      }
      return "";
    },
    g = (e, a, s, o, r, l) => {
      if (!e || i.test(e)) return;
      const d = e.split("#")[0];
      n.has(d) ||
        (n.add(d),
        t.push({
          url: e,
          hintLabel: a || "",
          dur: s || 0,
          fromPlayer: !!o,
          fromCluster: !!r,
          thumb: l || "",
        }));
    },
    f = (e) => {
      const t = r(e.poster || e.getAttribute("poster") || "");
      if (t) return t;
      if (e.paused || (0 | e.readyState) < 2) {
        const t = h(e);
        if (t) return t;
      }
      const a = ((e) => {
        if (
          (0 | e.readyState) < 2 ||
          (0 | e.videoWidth) <= 0 ||
          (0 | e.videoHeight) <= 0
        )
          return "";
        try {
          const t = document.createElement("canvas");
          ((t.width = 160), (t.height = 90));
          const a = t.getContext("2d", { willReadFrequently: !0 });
          if (!a) return "";
          a.drawImage(e, 0, 0, 160, 90);
          const s = a.getImageData(0, 0, 160, 90).data;
          let n = 0,
            o = 255,
            r = 0,
            i = 255,
            l = 0,
            d = 255,
            c = 0;
          for (let e = 4; e < 90; e += 8)
            for (let t = 4; t < 160; t += 8) {
              const a = 4 * (160 * e + t);
              if (s[a + 3] < 24) continue;
              n++;
              const u = s[a],
                p = s[a + 1],
                m = s[a + 2];
              (u < o && (o = u),
                u > r && (r = u),
                p < i && (i = p),
                p > l && (l = p),
                m < d && (d = m),
                m > c && (c = m));
            }
          return n < 8 || Math.max(r - o, l - i, c - d) < 14
            ? ""
            : t.toDataURL("image/jpeg", 0.7);
        } catch {
          return "";
        }
      })(e);
      return a || h(e) || u || "";
    },
    b = new Map(),
    v = (e) => {
      const t = String(e || "").trim();
      return (
        !t ||
        /^(?:subtitle|sub|caption|track|cc|sdh|auto|data[-_]|https?:)/i.test(t)
      );
    },
    y = (e, t, s) => {
      const n = r(e);
      if (!n) return;
      const o = n.split("#")[0],
        i = String(t || "").trim(),
        l = String(s || "").trim(),
        d = b.get(o);
      if (d)
        return (
          i && !d.lang && (d.lang = i),
          void (l && v(d.name) && !v(l) && (d.name = l))
        );
      const c = { url: n, lang: i, name: l, format: "srt" };
      (b.set(o, c), a.push(c));
    };
  for (const t of document.querySelectorAll("video")) {
    if (t.closest(l)) continue;
    const a = t.getBoundingClientRect(),
      s = /(^|\.)instagram\.com$/i.test(location.hostname);
    if (
      !!(t.closest(d) || (!s && t.loop && t.muted)) ||
      (a.width > 0 && a.height > 0 && a.width < 120 && a.height < 90)
    )
      continue;
    const n = 0 | t.videoWidth,
      o = 0 | t.videoHeight,
      c = isFinite(t.duration) ? t.duration : 0,
      u = !t.paused && !t.ended && t.readyState > 2,
      p = Math.round(Math.max(0, a.width) * Math.max(0, a.height)),
      m = r(t.currentSrc || t.src || ""),
      h = f(t);
    m &&
      !i.test(m) &&
      e.push({ src: m, w: n, h: o, dur: c, playing: u, area: p, thumb: h });
    for (const e of t.querySelectorAll("source")) {
      const t = r(e.src || e.getAttribute("src"));
      if (!t) continue;
      g(
        t,
        e.getAttribute("label") ||
          e.getAttribute("title") ||
          e.getAttribute("size") ||
          e.getAttribute("res") ||
          e.getAttribute("data-res") ||
          e.getAttribute("data-quality") ||
          "",
        c,
        !0,
        !0,
        h,
      );
    }
    for (const e of t.querySelectorAll("track")) {
      const t =
          (e.track && e.track.language) ||
          e.srclang ||
          e.getAttribute("srclang") ||
          "",
        a =
          (e.track && e.track.label) ||
          e.label ||
          e.getAttribute("label") ||
          e.getAttribute("title") ||
          "";
      y(e.src || e.getAttribute("src"), t, a);
    }
  }
  for (const e of document.querySelectorAll("track")) {
    const t =
        (e.track && e.track.language) ||
        e.srclang ||
        e.getAttribute("srclang") ||
        "",
      a =
        (e.track && e.track.label) ||
        e.label ||
        e.getAttribute("label") ||
        e.getAttribute("title") ||
        "";
    y(e.src || e.getAttribute("src"), t, a);
  }
  const S = e.map((e) => e.src).filter(Boolean);
  try {
    for (const e of document.querySelectorAll(
      "[data-src],[data-url],[data-file],[data-video],[data-mp4],[data-hls],[data-mpd],[data-hd-src],[data-sd-src],[data-config],[data-player],[data-sources],[data-setup],[data-sub],[data-subtitle],[data-subtitles],[data-captions],[data-tracks],a[href*='.mp4'],a[href*='.m3u8'],a[href*='.mpd'],a[href*='.srt'],a[href*='.vtt'],a[href*='.ass'],a[href*='.ssa'],a[href*='.ttml']",
    )) {
      if (e.closest(l) || e.closest(d)) continue;
      const t =
          e.getAttribute("data-res") ||
          e.getAttribute("data-quality") ||
          e.getAttribute("label") ||
          e.getAttribute("title") ||
          (e.textContent || "").trim().slice(0, 20),
        a = m(e) || u;
      for (const s of e.attributes || []) {
        if (!/^(href|src|data-.*)$/i.test(s.name)) continue;
        const n = String(s.value || "")
          .replace(/\\u0026/gi, "&")
          .replace(/\\u002F/gi, "/")
          .replace(/\\\//g, "/")
          .replace(/&amp;/g, "&");
        if (/\.(srt|vtt|ass|ssa|ttml)/i.test(n))
          for (const a of n.matchAll(
            /(?:https?:)?\/\/[^\s"'<>\\()]+?\.(?:srt|vtt|ass|ssa|ttml)(?![a-z0-9])(?:\?[^\s"'<>\\()]*)?/gi,
          )) {
            const o = n.slice(
                Math.max(0, a.index - 140),
                Math.min(n.length, a.index + a[0].length + 140),
              ),
              r =
                /(?:label|name|title)["']?\s*[:=]\s*["']([^"']{2,40})["']/i.exec(
                  o,
                ),
              i =
                /(?:srclang|lang|language|code)["']?\s*[:=]\s*["']([a-z]{2,3}(?:-[a-z0-9]{2,4})?)["']/i.exec(
                  o,
                );
            y(
              a[0].startsWith("//") ? "https:" + a[0] : a[0],
              (i && i[1]) ||
                e.getAttribute("srclang") ||
                e.getAttribute("hreflang") ||
                "",
              (r && r[1]) || (/^data-/i.test(s.name) ? "" : t),
            );
          }
        if (/^\s*[{\[]/.test(n) && /\.(mp4|m4v|webm|mov|m3u8|mpd)/i.test(n)) {
          for (const e of n.matchAll(
            /(?:https?:)?\/\/[^\s"'<>\\()]+?\.(?:mp4|m4v|webm|mov|m3u8|mpd)(?![a-z0-9])(?:\?[^\s"'<>\\()]*)?/gi,
          )) {
            const n = r(e[0].startsWith("//") ? "https:" + e[0] : e[0]);
            n && g(n, t || s.name, 0, !0, !0, a);
          }
          continue;
        }
        const o = r(s.value);
        o && /\.(srt|vtt|ass|ssa|ttml)(\?|#|$)/i.test(o)
          ? y(
              o,
              e.getAttribute("srclang") || e.getAttribute("hreflang") || "",
              t || "",
            )
          : o &&
            /\.(mp4|m4v|webm|mov|m3u8|mpd)(\?|#|$)/i.test(o) &&
            g(o, t || s.name, 0, !0, !0, a);
      }
    }
  } catch {}
  try {
    for (const e of performance.getEntriesByType("resource"))
      /\.(srt|vtt|ass|ssa|ttml)(\?|#|$)/i.test(e.name)
        ? y(e.name, "", "")
        : /\.(mp4|m4v|webm|mov|m3u8|mpd)(\?|#|$)/i.test(e.name) &&
          !i.test(e.name) &&
          g(e.name, "", 0, !1, !0, u);
  } catch {}
  try {
    for (const e of document.querySelectorAll("script:not([src])")) {
      const t = (e.textContent || "")
        .replace(/\\u0026/gi, "&")
        .replace(/\\u002F/gi, "/")
        .replace(/\\x2F/gi, "/")
        .replace(/\\\//g, "/")
        .replace(/&amp;/g, "&");
      if (!t || t.length > 5e5) continue;
      if (/\.(srt|vtt|ass|ssa|ttml)/i.test(t))
        for (const e of t.matchAll(
          /(?:https?:)?\/\/[^\s"'<>\\()]+?\.(?:srt|vtt|ass|ssa|ttml)(?![a-z0-9])(?:\?[^\s"'<>\\()]*)?/gi,
        )) {
          const a = t.slice(
              Math.max(0, e.index - 180),
              Math.min(t.length, e.index + e[0].length + 180),
            ),
            s =
              /(?:label|name|title|language_name|lang_name)["']?\s*[:=]\s*["']([^"',}\]]{2,40})["']/i.exec(
                a,
              ),
            n =
              /(?:srclang|lang|language|lang_code|code)["']?\s*[:=]\s*["']([a-z]{2,3}(?:-[a-z0-9]{2,4})?)["']/i.exec(
                a,
              );
          y(
            e[0].startsWith("//") ? "https:" + e[0] : e[0],
            n ? n[1] : "",
            s ? s[1] : "",
          );
        }
      if (!/\.(mp4|m4v|webm|mov|m3u8|mpd)/i.test(t)) continue;
      const a = [
          ...t.matchAll(
            /(?:https?:)?\/\/[^\s"'<>\\()]+?\.(?:mp4|m4v|webm|mov|m3u8|mpd)(?![a-z0-9])(?:\?[^\s"'<>\\()]*)?/gi,
          ),
        ].map((e) => ({ raw: e[0], index: e.index })),
        s = S.some((e) => t.includes(e.split("?")[0]));
      for (const e of a) {
        const n = r(e.raw.startsWith("//") ? "https:" + e.raw : e.raw);
        if (!n) continue;
        const o = t.slice(
          Math.max(0, e.index - 160),
          Math.min(t.length, e.index + e.raw.length + 160),
        );
        if (i.test(o)) continue;
        const l =
            /(?:label|quality|res|height|size|file|src|url)["']?\s*[:=]\s*["']?([^"',}\]]{2,20})/i.exec(
              o,
            ),
          d = l ? l[1] : "",
          p = a.some(
            (t) =>
              t !== e &&
              Math.abs(t.index - e.index) <= 1500 &&
              (c.test(t.raw) || c.test(n) || !!l),
          );
        g(n, d, 0, !1, s || p, u);
      }
    }
  } catch {}
  try {
    const e = (e, t, a, n) => {
        if (!e || !/^\d{5,14}$/.test(String(e))) return;
        const r = String(t || "").trim(),
          i = e + "|" + r,
          l = s.find((e) => e.id + "|" + (e.hash || "") === i),
          d = r ? "?h=" + encodeURIComponent(r) : "",
          c = a || "https://player.vimeo.com/video/" + e + "/config" + d,
          u = "https://player.vimeo.com/video/" + e + d;
        if (l)
          n &&
            !l.explicitConfig &&
            ((l.configUrl = c), (l.explicitConfig = !0));
        else if (r || !s.some((t) => t.id === String(e) && t.hash)) {
          if (r) {
            const t = s.findIndex((t) => t.id === String(e) && !t.hash);
            t >= 0 && s.splice(t, 1);
          }
          (o.add(i),
            s.push({
              id: String(e),
              hash: r,
              configUrl: c,
              embedUrl: u,
              explicitConfig: !!n,
            }));
        }
      },
      t = (t) => {
        try {
          const a = String(t || "").trim();
          if (!a || !/vimeo\.com/i.test(a)) return;
          const s = new URL(
            a.startsWith("//") ? "https:" + a : a,
            location.href,
          );
          if (!/(^|\.)vimeo\.com$/i.test(s.hostname)) return;
          const n = s.pathname.replace(/\/+$/, "");
          let o = s.searchParams.get("h") || "",
            r = "";
          const i =
            /^\/video\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?(?:\/config)?$/i.exec(
              n,
            );
          if (
            (i && ((r = i[1]), !o && i[2] && (o = i[2])),
            !r && !/^player\./i.test(s.hostname))
          ) {
            const e =
              /^\/(?:manage\/videos|video|review)\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(
                n,
              ) ||
              /^\/channels\/[^/]+\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(
                n,
              ) ||
              /^\/groups\/[^/]+\/videos\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(
                n,
              ) ||
              /^\/(?:album|showcase)\/\d+\/video\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(
                n,
              ) ||
              /^\/event\/(\d{5,14})(?:\/videos\/(\d{5,14}))?$/i.exec(n) ||
              /^\/ondemand\/[^/]+\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(
                n,
              ) ||
              /^\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(n);
            if (e) {
              r = e[2] && /^\d{5,14}$/.test(e[2]) ? e[2] : e[1];
              const t = e[2] && !/^\d{5,14}$/.test(e[2]) ? e[2] : "";
              o ||
                !t ||
                /^(embed|review|settings|analytics|download|stats|comments|edit|likes|videos|about)$/i.test(
                  t,
                ) ||
                (o = t);
            }
          }
          if (!r) {
            const e =
              s.searchParams.get("clip_id") ||
              s.searchParams.get("video_id") ||
              "";
            /^\d{5,14}$/.test(e) && (r = e);
          }
          if (!r) return;
          const l =
            (/^player\.vimeo\.com$/i.test(s.hostname) &&
              /^\/video\/\d{5,14}(?:\/[a-z0-9_-]{6,32})?\/config$/i.test(n)) ||
            /\/config$/i.test(n) ||
            /clip_page_config/i.test(n);
          e(r, o, l ? s.origin + s.pathname + s.search : "", l);
        } catch {}
      };
    t(location.href);
    for (const a of document.querySelectorAll(
      "iframe[src*='vimeo.com'], iframe[data-src*='vimeo.com'], iframe[data-lazy-src*='vimeo.com'], iframe[data-litespeed-src*='vimeo.com'], iframe[data-orig-src*='vimeo.com'], iframe[data-iframe-src*='vimeo.com'], [data-vimeo-id], [data-config-url*='vimeo'], [data-vimeo-config-url]",
    )) {
      const s = a.getAttribute("data-vimeo-id");
      s && e(s, a.getAttribute("data-vimeo-hash") || "", "", !1);
      for (const e of [
        "src",
        "data-src",
        "data-lazy-src",
        "data-litespeed-src",
        "data-orig-src",
        "data-iframe-src",
        "data-config-url",
        "data-vimeo-config-url",
        "data-vimeo-url",
      ]) {
        const s = a.getAttribute(e) || "";
        s && t(s);
      }
    }
    for (const e of document.querySelectorAll("script:not([src])")) {
      const a = e.textContent || "";
      if (
        !a ||
        a.length > 15e5 ||
        !/(?:player\.vimeo\.com\/video\/|vimeo\.com\/\d+|config_url|clip_page_config|playerConfig)/i.test(
          a,
        )
      )
        continue;
      const s = a
        .replace(/\\u0026|\\x26/gi, "&")
        .replace(/\\u002F|\\x2F/gi, "/")
        .replace(/\\u003A|\\x3A/gi, ":")
        .replace(/\\u003F|\\x3F/gi, "?")
        .replace(/\\u003D|\\x3D/gi, "=")
        .replace(/\\\//g, "/")
        .replace(/&amp;/gi, "&");
      for (const e of s.matchAll(
        /https?:\/\/(?:player\.vimeo\.com\/video|vimeo\.com)\/\d{5,14}(?:\/[a-z0-9_-]{6,32})?\/config(?:\?[^"'\s<>\\()]*)?/gi,
      ))
        t(e[0]);
      for (const e of s.matchAll(
        /https?:\/\/player\.vimeo\.com\/video\/\d{5,14}(?:\/[a-z0-9_-]{6,32})?(?:\?[^"'\s<>\\()]*)?/gi,
      ))
        t(e[0]);
      for (const e of s.matchAll(/"config_url"\s*:\s*"(https?:\/\/[^"]+)"/gi))
        t(e[1]);
    }
  } catch {}
  return {
    players: e,
    sources: t,
    tracks: a,
    pageThumb: u,
    vimeoRefs: s,
    channel: (() => {
      const e = [
        'meta[name="author"]',
        'meta[property="article:author"]',
        '[itemprop="author"] [itemprop="name"]',
        "ytd-channel-name a",
        "#channel-name a",
        '[data-testid="User-Name"] span',
        'a[rel="author"]',
      ];
      for (const t of e) {
        const e = document.querySelector(t);
        if (!e) continue;
        const a = (e.getAttribute("content") || e.textContent || "").trim();
        if (a && a.length <= 60) return a;
      }
      return "";
    })(),
  };
}
async function pageVideos() {
  try {
    const e = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: !0 },
        func: pageProbe,
      }),
      t = e
        .flatMap((e) => (e.result && e.result.players) || [])
        .filter((e) => e.w > 0 && e.h > 0)
        .sort((e, t) => t.playing - e.playing || t.area - e.area),
      a = e.flatMap((e) => (e.result && e.result.sources) || []),
      s = e.flatMap((e) => (e.result && e.result.tracks) || []),
      n = e.map((e) => e.result && e.result.pageThumb).find(Boolean) || "",
      o = e.map((e) => e.result && e.result.channel).find(Boolean) || "",
      r = [],
      i = new Map();
    for (const t of e)
      for (const e of (t.result && t.result.vimeoRefs) || []) {
        if (!e || !e.id) continue;
        const t = e.id + "|" + (e.hash || ""),
          a = i.get(t);
        if (a) {
          e.explicitConfig &&
            !a.explicitConfig &&
            ((a.configUrl = e.configUrl), (a.explicitConfig = !0));
          continue;
        }
        if (!e.hash && r.some((t) => t.id === e.id && t.hash)) continue;
        if (e.hash) {
          const t = r.findIndex((t) => t.id === e.id && !t.hash);
          if (t >= 0) {
            const [e] = r.splice(t, 1);
            i.delete(e.id + "|");
          }
        }
        const s = { ...e };
        (i.set(t, s), r.push(s));
      }
    return {
      players: t,
      sources: a,
      tracks: s,
      pageThumb: n,
      vimeoRefs: r,
      channel: o,
    };
  } catch {
    return {
      players: [],
      sources: [],
      tracks: [],
      pageThumb: "",
      vimeoRefs: [],
      channel: "",
    };
  }
}
(($("#obNext").onclick = async () => {
  obStep < OB_STEPS.length - 1
    ? (obStep++, renderOnboarding(!0))
    : (renderOnboarding(!1), await chrome.storage.local.set({ onboarded: !0 }));
}),
  ($("#obSkip").onclick = async () => {
    (renderOnboarding(!1), await chrome.storage.local.set({ onboarded: !0 }));
  }),
  ($("#replayOnboardBtn").onclick = () => {
    ((obStep = 0), toggleSettings(!1), renderOnboarding(!0));
  }));
const masterFinderCache = new Map();
function findMasterFor(e) {
  if (masterFinderCache.has(e)) return masterFinderCache.get(e);
  const t = (async () => {
    let t;
    try {
      t = new URL(e);
    } catch {
      return null;
    }
    const a = t.pathname.split("/");
    a.pop();
    const s = [a.join("/") + "/"];
    a.length > 1 && s.push(a.slice(0, -1).join("/") + "/");
    const n = [];
    for (const e of s)
      for (const a of [
        "master.m3u8",
        "playlist.m3u8",
        "index.m3u8",
        "hls.m3u8",
        "manifest.m3u8",
      ]) {
        const s = t.origin + e + a + t.search;
        new URL(s).pathname === t.pathname || n.includes(s) || n.push(s);
      }
    const o = await Promise.all(
      n.map((e) =>
        HLS.fetchText(e, { tries: 1, signal: AbortSignal.timeout(5e3) }).catch(
          () => "",
        ),
      ),
    );
    for (let e = 0; e < n.length; e++) {
      const a = o[e];
      if (!a || !/#EXT-X-STREAM-INF/i.test(a)) continue;
      const s = HLS.parseMaster(a, n[e]);
      if (!s || !s.variants || s.variants.length < 2) continue;
      if (
        s.variants.some((e) => {
          try {
            const a = new URL(e.url);
            return a.host === t.host && a.pathname === t.pathname;
          } catch {
            return !1;
          }
        })
      )
        return { url: n[e], text: a };
    }
    return null;
  })().catch(() => null);
  return (masterFinderCache.set(e, t), t);
}
async function analyze(e, t) {
  const a = t.players[0] || null,
    s = t.tracks || [],
    n = {
      v: e,
      key: e.url,
      kind: e.kind || "hls",
      ext: e.ext || "mp4",
      audio: !!e.audio,
      fromDom: !!e.fromDom,
      fromNet: !!e.fromNet,
      fromCluster: !!e.fromCluster,
      reqHeaders: e.reqHeaders || null,
      docUrl: e.docUrl || "",
      thumb: e.thumb || (a && a.thumb) || t.pageThumb || "",
      title: e.title || "",
    };
  if ("file" === n.kind) {
    const o = e.url.split("#")[0],
      r = t.players.find((e) => e.src && e.src.split("#")[0] === o);
    let i = (r ? r.w : 0) || e.w || 0,
      l = (r ? r.h : 0) || e.h || 0,
      d = (r ? r.dur : 0) || e.dur || (a ? a.dur : 0),
      c = e.size || 0;
    const u = await HLS.probeFile(e.url, { signal: AbortSignal.timeout(12e3) });
    if (u.dead) return null;
    u.size > c && (c = u.size);
    const p = "undefined" != typeof SocialFix && SocialFix.isIgTrack(e);
    if (!p && !e.manual && c > 0 && c < (CONFIG.MIN_FILE_BYTES || 307200))
      return null;
    if (!(u.ok || (c > 0 && e.fromNet) || (r && r.playing) || !!e.manual))
      return null;
    if (!(c || r || e.fromNet || e.manual)) return null;
    l || n.audio || (l = Detect.inferRes(e.url, e.hintLabel || ""));
    let m = null,
      h = null;
    if ((!l && !n.audio) || !d || p)
      try {
        const t = await HLS.fetchPrefix(e.url, 524288, {
          signal: AbortSignal.timeout(1e4),
        });
        p && (m = SocialFix.trackKinds(t));
        const a = !(!m || !m.audio || m.video);
        if (!l && !n.audio && !a) {
          const a = Detect.probeDims(t, e.ext);
          a && ((i = a.w), (l = a.h));
        }
        if (!d && Detect.probeDur) {
          const a = Detect.probeDur(t, e.ext);
          a > 1 && (d = a);
        }
      } catch {}
    p &&
      !r &&
      d > 0 &&
      ((h =
        (t.players || []).find(
          (e) =>
            e.src &&
            /^blob:/i.test(e.src) &&
            e.dur > 0 &&
            Math.abs(e.dur - d) <= 0.8,
        ) || null),
      h && !l && m && m.video && ((i = i || h.w), (l = l || h.h)));
    const g = m ? m.audio && !m.video : n.audio,
      f = !!(m && m.audio && m.video);
    return {
      ...n,
      audio: p ? g : n.audio,
      igMuxed: f,
      igAsset: (e && e.igAsset) || "",
      size: c,
      w: i,
      h: l,
      dur: d,
      codecs: "",
      bw: 0,
      fps: 0,
      isLive: !1,
      allAudio: [],
      thumb: (r && r.thumb) || (h && h.thumb) || n.thumb,
      finalUrl: u.finalUrl || e.url,
      stem: Detect.stemKey(e.url),
      activePlayer: !(!r && !h),
      preview: Detect.isPreview(e.url),
      subs: s,
    };
  }
  if ("dash" === n.kind) {
    let t;
    try {
      t = await HLS.fetchText(e.url, {
        tries: 2,
        signal: AbortSignal.timeout(12e3),
      });
    } catch (o) {
      if (e.fromNet && (!o || (404 !== o.status && 410 !== o.status))) {
        await send({
          type: "setProbeReferer",
          pageUrl: tab?.url || "",
          streamUrl: e.url,
          reqHeaders: e.reqHeaders || null,
        }).catch(() => {});
        try {
          t = await HLS.fetchText(e.url, {
            tries: 2,
            signal: AbortSignal.timeout(12e3),
          });
        } catch {
          t = "";
        }
      }
      if (!t)
        return e.fromNet && o && (401 === o.status || 403 === o.status)
          ? {
              ...n,
              q: [
                {
                  url: e.url,
                  w: a ? a.w : 0,
                  h: a ? a.h : 0,
                  bw: 0,
                  fps: 0,
                  codecs: "",
                  size: 0,
                },
              ],
              dur: 0,
              isLive: !1,
              codecs: "",
              bw: 0,
              fps: 0,
              allAudio: [],
              drm: !1,
              aes: !1,
              size: 0,
              w: a ? a.w : 0,
              h: a ? a.h : 0,
              preview: !1,
              subs: s,
            }
          : null;
    }
    const o = DASH.parseMpd(t, e.url);
    if (!o || !o.variants.length) return null;
    const r = o.audio && o.audio[0] ? o.audio[0] : null,
      i = o.live ? 0 : o.dur || (o.variants[0] && o.variants[0].dur) || 0,
      l = o.variants.map((t, a) => ({
        url: e.url,
        w: t.width,
        h: t.height,
        bw: t.bandwidth,
        fps: t.fps,
        codecs: t.codecs || "",
        liveVariantIdx: a,
        dashSegs: t.segs,
        dashAudioSegs: r ? r.segs : null,
        size: !o.live && i ? ((t.bandwidth + ((r && r.bw) || 0)) * i) / 8 : 0,
      })),
      d = [...(o.subs || []), ...s],
      c = [l[0]?.codecs, r?.codecs].filter(Boolean).join(",");
    return {
      ...n,
      q: l,
      dur: i,
      isLive: !!o.live,
      codecs: c,
      bw: l[0]?.bw || 0,
      fps: l[0]?.fps || 0,
      allAudio: o.audio || [],
      drm: !!o.drm,
      aes: !1,
      size: l[0]?.size || 0,
      w: l[0]?.w || 0,
      h: l[0]?.h || 0,
      preview: !1,
      subs: d,
    };
  }
  let o = "";
  try {
    o = await HLS.fetchText(e.url, {
      tries: 2,
      signal: AbortSignal.timeout(12e3),
    });
  } catch (t) {
    if (!t || (404 !== t.status && 410 !== t.status)) {
      await send({
        type: "setProbeReferer",
        pageUrl: tab?.url || "",
        streamUrl: e.url,
        reqHeaders: e.reqHeaders || null,
      }).catch(() => {});
      try {
        o = await HLS.fetchText(e.url, {
          tries: 2,
          signal: AbortSignal.timeout(12e3),
        });
      } catch (e) {
        t = e;
      }
    }
    if (!o) {
      if (e.drm) {
        const t = [
          {
            url: e.url,
            audioUrl: null,
            w: e.w || (a ? a.w : 0),
            h: e.h || (a ? a.h : 0),
            bw: 0,
            fps: 0,
            codecs: "",
            size: 0,
          },
        ];
        return {
          ...n,
          opts: t,
          q: t,
          dur: e.dur || 0,
          isLive: !1,
          codecs: "",
          bw: 0,
          fps: 0,
          allAudio: [],
          drm: !0,
          aes: !1,
          size: 0,
          w: t[0].w,
          h: t[0].h,
          preview: !1,
          subs: s,
        };
      }
      if (e.fromNet && t && 404 !== t.status && 410 !== t.status) {
        const t =
            Detect.inferRes(e.url, e.hintLabel || "") ||
            0 ||
            (e.h > 0 ? e.h : 0) ||
            (a ? a.h : 0),
          o = [
            {
              url: e.url,
              audioUrl: null,
              w: a ? a.w : 0,
              h: t,
              bw: 0,
              fps: 0,
              codecs: "",
              size: 0,
            },
          ];
        return {
          ...n,
          opts: o,
          q: o,
          dur: 0,
          isLive: !1,
          codecs: "",
          bw: 0,
          fps: 0,
          allAudio: [],
          drm: !1,
          aes: !1,
          size: 0,
          w: a ? a.w : 0,
          h: t,
          preview: !1,
          subs: s,
        };
      }
      return null;
    }
  }
  let r = e.url;
  if (!/#EXT-X-STREAM-INF/i.test(o) && /#EXTINF/i.test(o)) {
    const t = await findMasterFor(e.url);
    t && ((o = t.text), (r = t.url));
  }
  const i = HLS.parseMaster(o, r);
  let l = e.dur || 0,
    d = !!e.drm,
    c = !1,
    u = !1,
    p = [],
    m = !1,
    h = [...s],
    g = [];
  if (i && i.variants.length) {
    ((d = d || !!i.drm),
      (g = i.allAudio || []),
      i.subtitles && i.subtitles.length && (h = [...i.subtitles, ...s]));
    for (const e of i.variants.slice(0, 3))
      try {
        const t = HLS.parseMedia(
          await HLS.fetchText(e.url, {
            tries: 2,
            signal: AbortSignal.timeout(12e3),
          }),
          e.url,
        );
        if (!t.segments.length) continue;
        if (!d && !t.drm) {
          if (
            (
              await HLS.probeFile(t.segments[0].url, {
                signal: AbortSignal.timeout(8e3),
              })
            ).dead
          )
            continue;
        }
        ((u = !t.endlist),
          (l = u ? 0 : t.total),
          (d = d || t.drm),
          (c = t.aes),
          (m = !0));
        break;
      } catch {}
    if (!m && !d) return null;
    const e = new Set(),
      t = [];
    for (const a of i.variants) {
      const s = a.height + "-" + a.bandwidth;
      e.has(s) || (e.add(s), t.push(a));
    }
    const a = await Promise.all(
      t.map(async (e) => {
        const t = e.audioGroup && i.audio[e.audioGroup],
          a = t ? t.find((e) => e.def) || t[0] : null;
        let s = !u && e.bandwidth && l ? (e.bandwidth * l) / 8 : 0;
        if (!u && !s && !d && l)
          try {
            const t = HLS.parseMedia(
              await HLS.fetchText(e.url, {
                tries: 2,
                signal: AbortSignal.timeout(12e3),
              }),
              e.url,
            );
            if (t.segments.length) {
              const e = t.segments[0],
                a = await HLS.sizeOf(e.url, {
                  signal: AbortSignal.timeout(8e3),
                });
              a && e.dur && (s = (a / e.dur) * l);
            }
          } catch {}
        return {
          url: e.url,
          audioUrl: a ? a.url : null,
          audioGroup: e.audioGroup || "",
          w: e.width,
          h: e.height,
          bw: e.bandwidth,
          fps: e.fps || 0,
          codecs: e.codecs || "",
          size: s,
        };
      }),
    );
    p.push(...a);
  } else {
    const t = HLS.parseMedia(o, e.url);
    if (
      ((u = !t.endlist),
      (l = u ? 0 : t.total),
      (d = t.drm),
      (c = t.aes),
      !t.segments.length)
    )
      return null;
    let s = 0;
    if (!d && !u) {
      const e = t.segments[0],
        a = await HLS.probeFile(e.url, { signal: AbortSignal.timeout(8e3) });
      if (a.dead) return null;
      a.size && e.dur && l && (s = (a.size / e.dur) * l);
    }
    const n = Detect.inferRes(e.url, e.hintLabel || "") || 0,
      r = n || (e.h > 0 ? e.h : 0) || (a ? a.h : 0),
      i =
        n && a && a.h && a.w
          ? Math.round(a.w * (n / a.h))
          : e.w || (a ? a.w : 0),
      m = l > 0 && s > 0 ? Math.round((8 * s) / l) : 0;
    p = [
      {
        url: e.url,
        audioUrl: null,
        w: i,
        h: r,
        bw: m,
        fps: 0,
        codecs: "",
        size: s,
      },
    ];
  }
  "undefined" != typeof VimeoFix && VimeoFix.sortOpts && VimeoFix.sortOpts(p);
  const f = [],
    b = new Set();
  for (const e of p) {
    const t = e.h || "x" + f.length;
    b.has(t) || (b.add(t), f.push(e));
  }
  return (
    f.sort((e, t) => (t.h || 0) - (e.h || 0)),
    {
      ...n,
      opts: p,
      q: f,
      dur: l,
      isLive: u,
      codecs: f[0]?.codecs || "",
      bw: f[0]?.bw || 0,
      fps: f[0]?.fps || 0,
      allAudio: g,
      drm: d,
      aes: c,
      size: f[0]?.size || 0,
      w: f[0]?.w || 0,
      h: f[0]?.h || 0,
      preview: Detect.isPreview(e.url),
      subs: h,
    }
  );
}
function groupFileEntries(e, t) {
  if ("undefined" != typeof SocialFix) {
    const t = e.filter(
        (e) => "file" === e.kind && e.audio && SocialFix.isIgTrack(e),
      ),
      a = e.filter(
        (e) =>
          "file" === e.kind && !e.audio && !e.igMuxed && SocialFix.isIgTrack(e),
      );
    if (t.length && a.length) {
      for (const e of a) {
        const a = SocialFix.pickAudio(
          { igAsset: e.igAsset, dur: e.dur },
          t.map((e) => ({
            url: e.key,
            igAsset: e.igAsset,
            dur: e.dur,
            size: e.size,
            t: e.v && e.v.t,
          })),
        );
        a && (e.pairAudioUrl = a.url);
      }
      e = e.filter((e) => !t.includes(e));
    }
  }
  const a = (e) => {
      try {
        const t = new URL(e);
        return t.hostname.toLowerCase() + t.pathname;
      } catch {
        return e;
      }
    },
    s = e.some(
      (e) =>
        !e.audio &&
        !e.preview &&
        (e.isLive ||
          e.dur >= 40 ||
          (e.size || 0) >= 5e6 ||
          e.activePlayer ||
          e.fromCluster),
    )
      ? e.filter(
          (e) =>
            !e.preview &&
            (e.isLive ||
              (e.audio && (e.size || 0) >= 1e6) ||
              e.activePlayer ||
              e.fromCluster ||
              e.fromDom ||
              (e.dur >= 30 && (e.size || 0) >= 1e6) ||
              (e.size || 0) >= 5e6 ||
              e.v?.manual),
        )
      : e.filter((e) => !e.preview),
    n = s
      .filter((e) => "hls" === e.kind || "dash" === e.kind)
      .sort((e, t) => t.q.length - e.q.length || (t.size || 0) - (e.size || 0)),
    o = [];
  for (const e of n) {
    const t = a(e.key),
      s = e.dur ? Math.round(e.dur) + "|" + e.q.map((e) => e.h).join(",") : "",
      n = o.find(
        (n) =>
          n.kind === e.kind &&
          (a(n.key) === t ||
            (s &&
              n.dur &&
              Math.abs(n.dur - e.dur) <= 2 &&
              n.q.map((e) => e.h).join(",") === e.q.map((e) => e.h).join(","))),
      );
    n
      ? (e.q.length > n.q.length || (e.size || 0) > (n.size || 0)) &&
        Object.assign(n, e)
      : o.push(e);
  }
  const r = s.filter((e) => "file" === e.kind && e.audio),
    i = s.filter((e) => "file" === e.kind && !e.audio),
    l = (t.players || []).length <= 1,
    d = [];
  for (const e of i) {
    const t = Detect.rootHost(hostOf(e.key));
    let a = d.find(
      (a) =>
        a.stem === e.stem ||
        ((!e.dur || !a.dur || Math.abs(e.dur - a.dur) <= 2) &&
          (Detect.rootHost(a.host) === t
            ? l || (e.fromDom && a.hasDom) || (e.fromCluster && a.hasCluster)
            : l &&
              (e.fromDom || e.fromCluster || e.activePlayer) &&
              (a.hasDom || a.hasCluster || a.hasActive))),
    );
    (a ||
      ((a = {
        stem: e.stem,
        host: hostOf(e.key),
        dur: e.dur,
        hasDom: !!e.fromDom,
        hasCluster: !!e.fromCluster,
        hasActive: !!e.activePlayer,
        items: [],
      }),
      d.push(a)),
      e.fromDom && (a.hasDom = !0),
      e.fromCluster && (a.hasCluster = !0),
      e.activePlayer && (a.hasActive = !0),
      !a.dur && e.dur && (a.dur = e.dur),
      a.items.some((t) => t.key === e.key) || a.items.push(e));
  }
  const c = d.map((e) => {
      const s = [...e.items].sort(
          (e, t) =>
            (t.h || 0) - (e.h || 0) ||
            (t.size > 0 ? 1 : 0) - (e.size > 0 ? 1 : 0) ||
            (t.fromNet ? 1 : 0) - (e.fromNet ? 1 : 0) ||
            (t.size || 0) - (e.size || 0),
        ),
        n = [],
        o = new Set();
      for (const e of s) {
        const t = e.h ? String(e.h) : a(e.key);
        o.has(t) ||
          (o.add(t),
          n.push({
            url: e.key,
            finalUrl: e.finalUrl || e.key,
            audioUrl: e.pairAudioUrl || null,
            w: e.w || 0,
            h: e.h || 0,
            ext: e.ext,
            size: e.size || 0,
          }));
      }
      const r = n.filter((e) => e.h > 0),
        i = r.length
          ? n.filter(
              (e) =>
                e.h > 0 ||
                (e.size > 0 &&
                  !r.some(
                    (t) =>
                      t.size > 0 &&
                      Math.abs(t.size - e.size) <=
                        Math.max(1024, 0.02 * t.size),
                  )),
            )
          : n,
        l = s[0],
        d =
          l.thumb || s.find((e) => e.thumb)?.thumb || (t && t.pageThumb) || "";
      return {
        ...l,
        thumb: d,
        q: i,
        size: i[0] ? i[0].size : l.size,
        h: i[0] ? i[0].h : l.h,
        w: i[0] ? i[0].w : l.w,
      };
    }),
    u = [...o, ...c],
    p = u.some((e) => e.q && e.q.length > 1),
    m = Math.max(0, ...u.map((e) => e.size || 0));
  let h = u;
  l &&
    (p || m >= 15e6) &&
    ((h = u.filter(
      (e) =>
        e.isLive ||
        (e.q && e.q.length > 1) ||
        e.activePlayer ||
        e.v?.manual ||
        (e.size || 0) >= Math.max(1e7, 0.25 * m),
    )),
    h.length || (h = u.slice(0, 1)));
  const g = h.filter((e) => e.isLive);
  if (g.length > 1) {
    g.sort(
      (e, t) =>
        (t.activePlayer ? 1 : 0) - (e.activePlayer ? 1 : 0) ||
        ("hls" === t.kind ? 1 : 0) - ("hls" === e.kind ? 1 : 0) ||
        (t.q?.length || 0) - (e.q?.length || 0) ||
        (t.h || 0) - (e.h || 0) ||
        (t.bw || 0) - (e.bw || 0) ||
        (t.v?.t || 0) - (e.v?.t || 0),
    );
    const e = { ...g[0] },
      t = [...(e.q || [])],
      a = new Set(t.map((e) => (e.h || 0) + "|" + (e.bw || 0)));
    for (const s of g.slice(1)) {
      for (const e of s.q || []) {
        const s = (e.h || 0) + "|" + (e.bw || 0);
        a.has(s) ||
          (e.h && t.some((t) => t.h === e.h)) ||
          (a.add(s), t.push(e));
      }
      ((e.subs && e.subs.length) ||
        !s.subs ||
        !s.subs.length ||
        (e.subs = s.subs),
        (e.allAudio && e.allAudio.length) ||
          !s.allAudio ||
          !s.allAudio.length ||
          (e.allAudio = s.allAudio),
        !e.thumb && s.thumb && (e.thumb = s.thumb));
    }
    (t.sort((e, t) => (t.h || 0) - (e.h || 0) || (t.bw || 0) - (e.bw || 0)),
      (e.q = t),
      t[0] &&
        ((e.h = t[0].h || e.h),
        (e.w = t[0].w || e.w),
        (e.bw = t[0].bw || e.bw),
        (e.fps = t[0].fps || e.fps),
        (e.codecs = t[0].codecs || e.codecs)),
      (h = [e, ...h.filter((e) => !e.isLive)]));
  }
  return [...h, ...r];
}
const bySize = (e, t) =>
    (t.q ? t.q.length : 1) - (e.q ? e.q.length : 1) ||
    (t.size || 0) - (e.size || 0) ||
    t.v.t - e.v.t,
  manualUrls = [],
  kvsTabCache = new Map();
async function kvsVariantsForTab(e) {
  if (kvsTabCache.has(e)) return kvsTabCache.get(e);
  let t = [];
  try {
    const a = await fetch(e, {
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(8e3),
    });
    a.ok && (t = kvsParse((await a.text()).slice(0, 3e6), e) || []);
  } catch {}
  return (
    kvsTabCache.set(e, t),
    kvsTabCache.size > 20 &&
      kvsTabCache.delete(kvsTabCache.keys().next().value),
    t
  );
}
async function scan(e, t) {
  if (!tab) return;
  const a = BlockedSites.evaluate({ tabUrl: tab.url });
  if (((pageBlocked = a.blocked && "service" === a.reason), pageBlocked))
    return showBlocked();
  const s = (await send({ type: "getVideos", tabId: tab.id })) || {};
  if (s.blocked) return ((pageBlocked = !0), showBlocked());
  const n = void 0 !== s.isWeb ? !!s.isWeb : !a.blocked,
    o = !!s.scanAllowed;
  if ((syncSiteControlBar(s), !n && !manualUrls.length))
    return (
      ($("#toolbar").hidden = !0),
      setEmpty(
        "Open a webpage with a video",
        "Play a video on any regular webpage or paste a stream URL above.",
      )
    );
  if (n && !o && !manualUrls.length)
    return (
      ($("#toolbar").hidden = !0),
      showScanPrompt(s.host || hostOf(tab.url), !!s.remembered)
    );
  (($("#toolbar").hidden = !1),
    $("#scanPrompt") && ($("#scanPrompt").hidden = !0));
  const r = (o && s.siteHint) || null,
    i = o
      ? (s.videos || [])
          .filter((e) => !Detect.isPreview(e.url))
          .map((e) => ({ ...e, fromNet: !0 }))
      : [],
    l =
      o && "undefined" != typeof VimeoFix
        ? VimeoFix.extractIdAndHash(tab.url)
        : null,
    d = (e, t) =>
      send({
        type: "setProbeReferer",
        pageUrl: e || tab.url,
        streamUrl: t || "",
        reqHeaders: e
          ? {
              referer: e,
              origin: (() => {
                try {
                  return new URL(e).origin;
                } catch {
                  return "";
                }
              })(),
            }
          : null,
      }),
    c = o && r && r.hasKvs ? kvsVariantsForTab(tab.url).catch(() => []) : null,
    u =
      o && l && l.id && ((r && r.hasVimeo) || VimeoFix.isVimeoUrl(tab.url))
        ? VimeoFix.fetchConfig(l, tab.url, d, { force: e }).catch(() => null)
        : null,
    p = o
      ? await pageVideos()
      : {
          players: [],
          sources: [],
          tracks: [],
          pageThumb: "",
          vimeoRefs: [],
          channel: "",
        },
    m = new Map(i.map((e) => [e.url, e]));
  for (const e of manualUrls) m.set(e.url, e);
  const h = new Set([
      ...i.map((e) => Detect.stemKey(e.url)),
      ...p.players.map((e) => Detect.stemKey(e.src)),
      ...p.sources
        .filter((e) => e.fromPlayer)
        .map((e) => Detect.stemKey(e.url)),
    ]),
    g = h.size > 0;
  for (const e of p.sources) {
    if (BlockedSites.evaluate({ tabUrl: tab.url, streamUrl: e.url }).blocked)
      continue;
    if (Detect.isJunk(e.url, tab.url) || Detect.isPreview(e.url)) continue;
    if (!e.fromPlayer && g && !h.has(Detect.stemKey(e.url)) && !e.fromCluster)
      continue;
    const t = Detect.classify(e.url, "");
    if (!t || ("file" === t.kind && t.audio)) continue;
    const a = m.get(e.url);
    a
      ? (e.hintLabel && !a.hintLabel && (a.hintLabel = e.hintLabel),
        e.thumb && !a.thumb && (a.thumb = e.thumb),
        e.fromPlayer && (a.fromDom = !0),
        e.fromCluster && (a.fromCluster = !0),
        e.dur && !a.dur && (a.dur = e.dur))
      : m.set(e.url, {
          url: e.url,
          kind: t.kind,
          ext: t.ext || "mp4",
          audio: !!t.audio,
          size: 0,
          t: Date.now(),
          hintLabel: e.hintLabel || "",
          thumb: e.thumb || "",
          dur: e.dur || 0,
          fromDom: !!e.fromPlayer,
          fromCluster: !!e.fromCluster,
        });
  }
  const f =
    o &&
    !!(
      c ||
      [...m.values()].some((e) => /\/get_file\//i.test(e.url)) ||
      p.players.some((e) => /\/get_file\//i.test(e.src || ""))
    );
  if (f)
    try {
      for (const e of await (c || kvsVariantsForTab(tab.url))) {
        if (
          BlockedSites.evaluate({ tabUrl: tab.url, streamUrl: e.url }).blocked
        )
          continue;
        const t = m.get(e.url);
        t
          ? ((t.hintLabel =
              t.hintLabel || e.label || (e.tier ? e.tier + "p" : "")),
            (t.fromDom = !0),
            (t.fromCluster = !0))
          : m.set(e.url, {
              url: e.url,
              kind: "file",
              ext: "mp4",
              audio: !1,
              size: 0,
              t: Date.now(),
              hintLabel: e.label || (e.tier ? e.tier + "p" : ""),
              dur: 0,
              fromDom: !0,
              fromCluster: !0,
              manual: !0,
            });
      }
    } catch {}
  const b = [],
    v =
      o &&
      "undefined" != typeof VimeoFix &&
      (VimeoFix.isVimeoUrl(tab.url) ||
        !(!r || !r.hasVimeo) ||
        (p.vimeoRefs && p.vimeoRefs.length > 0) ||
        (Array.isArray(s.vimeo) && s.vimeo.length > 0) ||
        [...m.values()].some((e) => VimeoFix.isVimeoCdnUrl(e.url)));
  if (v)
    try {
      const t = VimeoFix.extractIdAndHash(tab.url),
        a = new Set((p.vimeoRefs || []).map((e) => e.id));
      t && t.id && a.add(t.id);
      const n = (e, t, a) => {
          if (!e) return;
          const s = t || tab.url;
          for (const t of e.progressive || []) {
            if (
              BlockedSites.evaluate({ tabUrl: tab.url, streamUrl: t.url })
                .blocked
            )
              continue;
            const n = m.get(t.url);
            n
              ? (t.w && !n.w && (n.w = t.w),
                t.h && !n.h && (n.h = t.h),
                t.label && !n.hintLabel && (n.hintLabel = t.label),
                e.dur && !n.dur && (n.dur = e.dur),
                e.thumb && !n.thumb && (n.thumb = e.thumb),
                e.title && !n.title && (n.title = e.title),
                (n.fromDom = !0),
                (n.fromCluster = !0))
              : m.set(t.url, {
                  url: t.url,
                  kind: "file",
                  ext: "mp4",
                  audio: !1,
                  size: t.size || 0,
                  t: Date.now(),
                  w: t.w || 0,
                  h: t.h || 0,
                  hintLabel: t.label || (t.h ? t.h + "p" : ""),
                  thumb: e.thumb || "",
                  title: e.title || "",
                  dur: e.dur || 0,
                  vimeoId: e.id || "",
                  reqHeaders: a || null,
                  docUrl: s,
                  fromDom: !0,
                  fromCluster: !0,
                  manual: !0,
                });
          }
          for (const t of e.hls || []) {
            if (
              BlockedSites.evaluate({ tabUrl: tab.url, streamUrl: t.url })
                .blocked
            )
              continue;
            const n = m.get(t.url);
            n
              ? (e.dur && !n.dur && (n.dur = e.dur),
                e.thumb && !n.thumb && (n.thumb = e.thumb),
                e.title && !n.title && (n.title = e.title),
                (t.drm || e.drm) && (n.drm = !0),
                (n.fromDom = !0),
                (n.fromCluster = !0))
              : m.set(t.url, {
                  url: t.url,
                  kind: "hls",
                  ext: "mp4",
                  audio: !1,
                  size: 0,
                  t: Date.now(),
                  w: 0,
                  h: 0,
                  hintLabel: "",
                  thumb: e.thumb || "",
                  title: e.title || "",
                  dur: e.dur || 0,
                  drm: !(!t.drm && !e.drm),
                  vimeoId: e.id || "",
                  reqHeaders: a || null,
                  docUrl: s,
                  fromDom: !0,
                  fromCluster: !0,
                  manual: !0,
                });
          }
          for (const t of e.subs || []) t && t.url && b.push(t);
        },
        o = new Set();
      for (const e of s.vimeo || [])
        (e.id && a.size && !a.has(e.id)) ||
          (e.id && o.add(e.id),
          n(e, e.pageUrl || tab.url, e.reqHeaders || null));
      const r = u ? await u : null;
      if (r && r.parsed) {
        r.parsed.id && o.add(r.parsed.id);
        const e = r.usedReferer
          ? {
              referer: r.usedReferer,
              origin: (() => {
                try {
                  return new URL(r.usedReferer).origin;
                } catch {
                  return "";
                }
              })(),
            }
          : null;
        n(r.parsed, r.usedReferer || tab.url, e);
      }
      const i = [...(p.vimeoRefs || [])];
      t &&
        !i.some((e) => e.id === t.id && (e.hash || "") === (t.hash || "")) &&
        i.unshift(t);
      const l = i.filter((e) => e.id && !o.has(e.id)).slice(0, 6);
      if (l.length) {
        const t = await Promise.all(
          l.map((t) =>
            VimeoFix.fetchConfig(t, tab.url, d, { force: e }).catch(() => null),
          ),
        );
        for (const e of t) {
          if (!e || !e.parsed) continue;
          const t = e.usedReferer
            ? {
                referer: e.usedReferer,
                origin: (() => {
                  try {
                    return new URL(e.usedReferer).origin;
                  } catch {
                    return "";
                  }
                })(),
              }
            : null;
          n(e.parsed, e.usedReferer || tab.url, t);
        }
      }
    } catch {}
  const y = (...e) => {
      const t = [],
        a = new Map();
      for (const s of e)
        for (const e of s || []) {
          if (!e || !e.url) continue;
          const s = e.url.split("#")[0],
            n = subLangProbeCache.get(e.url) || subLangProbeCache.get(s),
            o = n
              ? { code: n.code, label: n.label, unknown: !1 }
              : HLS.resolveSubtitleLanguage
                ? HLS.resolveSubtitleLanguage(e, t.length)
                : {
                    code: e.lang || "",
                    label: e.name || e.lang || `Subtitle Track ${t.length + 1}`,
                    unknown: !e.lang,
                  },
            r = a.get(s);
          if (r) {
            (o.code && !r.lang && (r.lang = o.code),
              !o.unknown &&
                o.label &&
                HLS.isGenericSubName &&
                HLS.isGenericSubName(r.name) &&
                (r.name = o.label));
            continue;
          }
          const i = {
            url: e.url,
            lang: o.code || "",
            name: o.label,
            unknownLang: !!o.unknown,
            format: "srt",
          };
          (a.set(s, i), t.push(i));
        }
      return t;
    },
    S = s.subtitles || [];
  ((p.tracks = y(p.tracks, S, b)), (pageSubtitles = p.tracks));
  const w = [...m.values()].slice(0, 30),
    k =
      tab.id +
      "|" +
      w.map((e) => e.url + (e.size || 0)).join(",") +
      "|sub:" +
      pageSubtitles.map((e) => e.url).join(",");
  if (!e && k === lastSig) return;
  if (((lastSig = k), (pending = 0), ($("#newBanner").hidden = !0), !w.length))
    return (
      (entries = []),
      pageSubtitles.length
        ? void render()
        : setEmpty(tKey("emptyTitle"), tKey("emptySub"))
    );
  const M = ++scanTok;
  ((t && shownEntries.length) || (hideStates(), ($("#busy").hidden = !1)),
    await send({
      type: "prepareProbeHeaders",
      pageUrl: tab.url,
      streams: w.map((e) => ({
        url: e.url,
        reqHeaders: e.reqHeaders || null,
        docUrl: e.docUrl || "",
      })),
    }));
  const C = new Array(w.length).fill(null);
  let x = null,
    P = !1;
  const T = () => {
      const e = groupFileEntries(C.filter(Boolean), p),
        t = e.some((e) => (e.dur || 0) >= 60);
      ((entries = e
        .map((e) => {
          const a = Detect.scoreCandidate(e, { tabUrl: tab?.url, hasLong: t }),
            s =
              "undefined" != typeof Detect && Detect.categorizeMedia
                ? Detect.categorizeMedia({
                    title: e.title || (tab && tab.title) || "",
                    pageUrl: (tab && tab.url) || e.docUrl || "",
                    url: e.key || "",
                    channel: p.channel || "",
                    dur: e.dur || 0,
                    audio: !!e.audio,
                  })
                : null;
          return {
            ...e,
            channel: p.channel || "",
            catMeta: s,
            _score: a.score,
            _excluded: a.excluded,
          };
        })
        .filter((e) => !e._excluded)
        .sort((e, t) => t._score - e._score || bySize(e, t))),
        (pageSubtitles = y(
          pageSubtitles,
          ...entries.map((e) => e.subs || []),
        )));
    },
    L = () => {
      try {
        if (
          !tab ||
          !Number.isInteger(tab.id) ||
          tab.id < 0 ||
          !/^https?:\/\//i.test(tab.url || "")
        )
          return;
        const e = (entries || [])
          .slice(0, 12)
          .map((e) => ({
            key: e.key,
            kind: e.kind,
            ext: e.ext || "mp4",
            audio: !!e.audio,
            isLive: !!e.isLive,
            drm: !!e.drm,
            dur: Number(e.dur) || 0,
            w: Number(e.w) || 0,
            h: Number(e.h) || 0,
            size: Number(e.size) || 0,
            title: e.title || "",
            docUrl: e.docUrl || "",
            pairAudioUrl: e.pairAudioUrl || null,
            reqHeaders: e.reqHeaders || null,
            activePlayer: !!e.activePlayer,
            _score: Number(e._score) || 0,
            q: Array.isArray(e.q)
              ? e.q.map((t) => ({
                  url: t.url,
                  finalUrl: t.finalUrl || t.url,
                  audioUrl: t.audioUrl || e.pairAudioUrl || null,
                  w: Number(t.w) || 0,
                  h: Number(t.h) || 0,
                  bw: Number(t.bw) || 0,
                  fps: Number(t.fps) || 0,
                  codecs: t.codecs || "",
                  size: Number(t.size) || 0,
                  ext: t.ext || e.ext || "mp4",
                  dashSegs: Array.isArray(t.dashSegs) ? t.dashSegs : null,
                  dashAudioSegs: Array.isArray(t.dashAudioSegs)
                    ? t.dashAudioSegs
                    : null,
                  liveVariantIdx: Number(t.liveVariantIdx) || 0,
                }))
              : [],
          }));
        chrome.runtime
          .sendMessage({
            type: "cacheOverlayEntries",
            tabId: tab.id,
            tabUrl: tab.url,
            entries: e,
          })
          .catch(() => {});
      } catch {}
    },
    B = () => {
      ((x = null),
        M === scanTok && (T(), entries.length && (L(), render(), (P = !0))));
    };
  if (
    (await Promise.all(
      w.map(async (t, a) => {
        const s = t.url + "|" + (t.size || 0);
        (e && cache.delete(s),
          cache.has(s) ||
            cache.set(
              s,
              analyze(t, p).catch(() => null),
            ));
        const n = await cache.get(s);
        return (
          (C[a] = n),
          n && M === scanTok && !x && (x = setTimeout(B, P ? 350 : 0)),
          n
        );
      }),
    ),
    x && (clearTimeout(x), (x = null)),
    M === scanTok)
  )
    if ((T(), L(), entries.length)) {
      if (
        (render(),
        probeUnknownSubLanguages().catch(() => {}),
        maybeInstantDownload().catch(() => {}),
        !privacyOn && !decoyMode && /^https?:/i.test(tab.url || ""))
      ) {
        const e = entries[0],
          t = hostOf(tab.url),
          a =
            ("undefined" != typeof Detect &&
              Detect.rootHost &&
              Detect.rootHost(t)) ||
            t;
        a &&
          chrome.storage.local
            .get("snagly_site_cache")
            .then(({ snagly_site_cache: t = {} }) => {
              const s = t[a] || {};
              t[a] = {
                strategy:
                  "file" === e.kind ? "mp4" : e.kind || s.strategy || "mp4",
                hasKvs: !(!f && !s.hasKvs),
                hasVimeo: !(!v && !s.hasVimeo),
                hasSubs: !!(pageSubtitles.length > 0 || s.hasSubs),
                hitCount: (s.hitCount || 0) + 1,
                updatedAt: Date.now(),
              };
              const n = Object.keys(t);
              if (n.length > 150) {
                n.sort((e, a) => (t[e].updatedAt || 0) - (t[a].updatedAt || 0));
                for (let e = 0; e < n.length - 150; e++) delete t[n[e]];
              }
              chrome.storage.local
                .set({ snagly_site_cache: t })
                .catch(() => {});
            })
            .catch(() => {});
      }
    } else {
      if (pageSubtitles.length)
        return (render(), void probeUnknownSubLanguages().catch(() => {}));
      setEmpty(
        tKey("emptyTitle"),
        "Play the main video on the page, or paste a direct stream link above.",
      );
    }
}
function getTrim(e) {
  const t = Math.max(1, Math.round(e.dur || 60));
  trimState.has(e.key) ||
    trimState.set(e.key, { on: !1, start: 0, end: t, dur: t });
  const a = trimState.get(e.key);
  return (
    e.dur > 1 &&
      a.dur !== t &&
      ((a.on && a.end !== a.dur) || (a.end = t),
      (a.dur = t),
      (a.start = Math.max(0, Math.min(a.start, Math.max(0, t - 1)))),
      (a.end = Math.max(a.start + 1, Math.min(a.end, t)))),
    a
  );
}
const fmtRes = (e, t, a) =>
  t
    ? a
      ? a.toUpperCase()
      : "Audio"
    : e
      ? e >= 2160
        ? "4K (2160p)"
        : e + "p"
      : "Video";
function getEditedName(e) {
  if (customNames.has(e.key)) return customNames.get(e.key);
  const t = (e.q && e.q[0]) || e,
    a = t.h ? (t.h >= 2160 ? "4K" : t.h + "p") : "",
    s = Detect.formatCodec ? Detect.formatCodec(t.codecs || e.codecs) : "",
    n = hostOf((tab && tab.url) || e.key);
  return SavePrefs.formatName(
    savePrefs.template,
    {
      title: e.title || (tab && tab.title) || "video",
      resolution: a,
      quality: a,
      codec: s,
      host: n,
      site: n,
      ext: e.ext || "mp4",
      url: e.key,
    },
    savePrefs,
  );
}
function askInlineConfirm(e, t) {
  return new Promise((a) => {
    const s = $("#confirmBar");
    ((s.innerHTML = `<div>${esc(e)}</div><div class="confirm-acts"><button type="button" class="mini" id="cfCancel">${esc(tKey("cancelBtn"))}</button><button type="button" class="mini solid" id="cfOk">${esc(t)}</button></div>`),
      (s.hidden = !1),
      s.scrollIntoView({ block: "nearest" }));
    const n = (e) => {
      ((s.hidden = !0), (s.innerHTML = ""), a(e));
    };
    (($("#cfOk").onclick = () => n(!0)),
      ($("#cfCancel").onclick = () => n(!1)));
  });
}
function visibleQualities(e, t) {
  const a = e.map((e, t) => ({ o: e, k: t }));
  if (t.audio || "ask" === defQuality || e.length < 2 || expandedQ.has(t.key))
    return a;
  const s = a.filter((e) => e.o.h > 0);
  if (!s.length) return a;
  if ("best" === defQuality) return [a[0]];
  const n = +defQuality,
    o = s.find((e) => kvsSnap(e.o.h) === n);
  if (o) return [o];
  const r = [
    s.filter((e) => kvsSnap(e.o.h) > n).sort((e, t) => e.o.h - t.o.h)[0],
    s.filter((e) => kvsSnap(e.o.h) < n).sort((e, t) => t.o.h - e.o.h)[0],
  ]
    .filter(Boolean)
    .sort((e, t) => e.k - t.k);
  return r.length ? r : a;
}
async function maybeInstantDownload() {
  if (
    !instantArmed ||
    !instantDl ||
    "ask" === defQuality ||
    privacyOn ||
    decoyMode ||
    !shownEntries.length
  )
    return;
  const e = shownEntries.findIndex((e) => !e.audio && !e.drm && !e.isLive);
  if (e < 0) return;
  instantArmed = !1;
  const t = shownEntries[e],
    a = t.q && t.q.length ? t.q : null,
    s = visibleQualities(a || [{ h: t.h, url: t.key }], t);
  let n = s.length ? s[0].k : 0;
  if (a && isLockedQ(a[n])) {
    const e = a.findIndex((e) => !isLockedQ(e));
    n = e >= 0 ? e : n;
  }
  const o = document.querySelectorAll("#list .vcard")[e] || null;
  (showToast("Instant download started"),
    onDownload(t, a ? a[n] : null, o, null, {}));
}
function card(e, t, a) {
  const s = "hls" === e.kind,
    n = "dash" === e.kind,
    o = s || n,
    r =
      e.q && e.q.length
        ? e.q
        : [
            {
              url: e.key,
              w: e.w,
              h: e.h,
              size: e.size,
              ext: e.ext,
              codecs: e.codecs,
              bw: e.bw,
              fps: e.fps,
            },
          ],
    i = r[0]?.h || e.h || 0,
    l = r.length > 1 ? r[r.length - 1].h : 0,
    d =
      (e.audio ? e.ext.toUpperCase() : s || n || e.ext.toUpperCase(),
      !e.audio && !e.isLive && e.dur > 1),
    c = d ? getTrim(e) : null,
    u = c && c.on ? Math.max(1, c.end - c.start) : e.dur,
    p = (t) => (t ? (c && c.on && e.dur > 0 ? t * (u / e.dur) : t) : 0),
    m =
      (p(r[0] ? r[0].size : e.size),
      e.audio || i || e.isLive,
      `<div class="qlist">${r
        .map((e, t) => ({ o: e, k: t }))
        .map(({ o: a, k: s }) => {
          const n = p(a.size),
            r = fmtRes(a.h, e.audio, a.ext || e.ext),
            i = e.isLive
              ? "Live capture"
              : n
                ? (o ? "~" : "") + fmtSize(n) + (c && c.on ? " (clip)" : "")
                : "Size varies",
            l = e.drm
              ? "DRM"
              : e.isLive
                ? tKey("liveRecordBtn")
                : c && c.on
                  ? tKey("downloadClipBtn")
                  : tKey("downloadBtn");
          return `<div class="qitem ${0 === s ? "top" : ""}">\n      <div class="qmeta"><span class="qres">${esc(r)}</span><span class="qsize">${esc(i)}</span></div>\n      <div class="qitem-acts">\n        <button type="button" class="qdl go ${e.isLive ? "live" : ""} ${isLockedQ(a) && !e.audio ? "locked" : ""}" data-i="${t}" data-k="${s}" ${e.drm ? "disabled" : ""}>${isLockedQ(a) && !e.audio ? "🔒 Pro" : icon("down") + esc(l)}</button>\n      </div>\n    </div>`;
        })
        .join("")}</div>`),
    h = r[0] || e,
    g =
      (h.w || e.w || 0) > 0 ? h.w || e.w : i ? Math.round((16 * i) / 9) : 1920,
    f = (h.h || e.h || 0) > 0 ? h.h || e.h : i || 1080,
    b = cardRotateMap.get(e.key) || 0,
    v = cardFlipSet.has(e.key),
    y = cardSplitSet.has(e.key),
    S = cardWatermarkMap.has(e.key)
      ? cardWatermarkMap.get(e.key)
      : savePrefs.watermarkPrefs || null,
    w =
      (!S || !S.enabled || (!S.text && S.logoDataUrl),
      90 === b || 270 === b ? f : g),
    k = 90 === b || 270 === b ? g : f,
    M = cardRatioMap.get(e.key) || "original",
    C = cardCropPan.get(e.key) || { x: 0.5, y: 0.5 },
    x =
      "undefined" != typeof Muxer && Muxer.computeAspectCrop
        ? Muxer.computeAspectCrop(w, k, M, C.x, C.y)
        : {
            ratio: M,
            srcW: w,
            srcH: k,
            outW: w,
            outH: k,
            cropX: 0,
            cropY: 0,
            panX: C.x,
            panY: C.y,
          },
    P =
      "original" === M
        ? `${x.srcW}×${x.srcH} (Original)`
        : `${x.srcW}×${x.srcH} → ${x.outW}×${x.outH}`,
    T = x.srcW ? Math.min(100, (x.outW / x.srcW) * 100) : 100,
    L = x.srcH ? Math.min(100, (x.outH / x.srcH) * 100) : 100,
    B = (100 - T) * x.panX,
    A = (100 - L) * x.panY,
    D = `<div class="crop-warn-note" ${!e.audio && "9:16" === M && u > 300 ? "" : "hidden"}>Cropping a video over 5 minutes to vertical may take a long time.</div>`,
    I = e.thumb
      ? isDirectSafeThumb(e.thumb)
        ? e.thumb
        : thumbBlobCache.get(e.thumb) || ""
      : "",
    U = !e.audio && ("original" !== M || 0 !== b || v),
    F =
      w >= k
        ? `width:100%;max-width:${Math.max(140, Math.round((w / k) * 220))}px;aspect-ratio:${w}/${k}`
        : `width:${Math.max(88, Math.round((w / k) * 220))}px;max-width:100%;aspect-ratio:${w}/${k}`,
    R = v ? "scaleX(-1) " : "",
    E = 90 === b || 270 === b,
    H = E
      ? `translate(-50%,-50%) ${R}rotate(${b}deg)`
      : `${R}${b ? `rotate(${b}deg)` : ""}`.trim(),
    O = E
      ? `position:absolute;left:50%;top:50%;width:${((k / w) * 100).toFixed(3)}%;height:${((w / k) * 100).toFixed(3)}%;max-width:none;max-height:none;object-fit:contain;transform:${H};${I ? "" : "display:none"}`
      : `width:100%;height:100%;object-fit:contain;${H ? `transform:${H};` : ""}${I ? "" : "display:none"}`,
    q = E
      ? `position:absolute;left:50%;top:50%;width:44px;height:72px;max-width:none;max-height:none;object-fit:contain;transform:${H};${I ? "" : "display:none"}`
      : `width:100%;height:100%;object-fit:cover;${H ? `transform:${H};` : ""}${I ? "" : "display:none"}`,
    K = U
      ? `<div class="crop-stage-wrap">\n    <div class="crop-stage" style="${F}">\n      ${e.thumb ? `<img class="crop-preview-img" data-thumb-src="${esc(e.thumb)}" ${I ? `src="${esc(I)}"` : ""} style="${O}" alt=""><div class="crop-stage-empty" ${I ? 'style="display:none"' : ""}>${x.srcW}×${x.srcH} preview</div>` : `<div class="crop-stage-empty">${x.srcW}×${x.srcH} preview</div>`}\n      ${"original" !== M ? `<div class="crop-box" style="left:${B.toFixed(2)}%;top:${A.toFixed(2)}%;width:${T.toFixed(2)}%;height:${L.toFixed(2)}%">\n        <span class="crop-handle">${esc(M)} · ${x.outW}×${x.outH}</span>\n      </div>` : ""}\n    </div>\n    ${"original" !== M && T < 99.5 ? `<div class="crop-bar"><span>Pan X</span><input type="range" class="crop-pan-x" data-i="${t}" min="0" max="100" value="${Math.round(100 * C.x)}"></div>` : ""}\n    ${"original" !== M && L < 99.5 ? `<div class="crop-bar"><span>Pan Y</span><input type="range" class="crop-pan-y" data-i="${t}" min="0" max="100" value="${Math.round(100 * C.y)}"></div>` : ""}\n    ${D}\n  </div>`
      : "",
    N = (e.subs || []).map((e, t) =>
      ((e, t) => {
        if (!e)
          return {
            url: "",
            lang: "",
            name: `Subtitle Track ${t + 1}`,
            unknown: !0,
          };
        const a = (e.url || "").split("#")[0],
          s = subLangProbeCache.get(e.url) || subLangProbeCache.get(a);
        if (s) return { ...e, lang: s.code, name: s.label, unknown: !1 };
        const n =
          "undefined" != typeof HLS && HLS.resolveSubtitleLanguage
            ? HLS.resolveSubtitleLanguage(e, t)
            : {
                code: e.lang || "",
                label: e.name || e.lang || `Subtitle Track ${t + 1}`,
                unknown: !e.lang,
              };
        return { ...e, lang: n.code, name: n.label, unknown: !!n.unknown };
      })(e, t),
    ),
    W = Math.min(
      Math.max(0, subSelMap.get(e.key) ?? 0),
      Math.max(0, N.length - 1),
    ),
    _ = N[W] || null,
    V = savePrefs.autoTranslateSubs ? savePrefs.nativeSubLang || "en" : "",
    z = subTransLang.has(e.key) ? subTransLang.get(e.key) : V,
    j =
      z && "undefined" != typeof HLS
        ? HLS.SUB_LANG_MAP[z] ||
          (HLS.TRANSLATION_LANGS.find((e) => e.code === z) || {}).name ||
          z.toUpperCase()
        : "",
    Q = burnSubMap.has(e.key),
    G = _ ? `${_.name}${j ? ` → ${j}` : ""}` : "",
    J =
      e.audio || e.isLive || !N.length
        ? ""
        : `<div class="trim-sub-quick">\n    <label class="sub-embed-lbl"><input type="checkbox" class="sub-burn" data-i="${t}" ${Q ? "checked" : ""}><span>Burn subtitle on video</span></label>\n    <span class="trim-sub-chip" data-sub-chip="${t}" title="${esc(G)}">${esc(G)}</span>\n    <button type="button" class="link-mini" data-go-subs="${t}">Language / Translate</button>\n    <button type="button" class="link-mini" data-subprev="${t}">Preview</button>\n  </div>${subPreviewHtml(e.key, subPreviewSig(_, z, subClipRange(e, null)))}`,
    Y = e.audio
      ? ""
      : `<div class="card-xform-row">\n      <button type="button" class="mini ${b ? "on" : ""}" data-rot="${t}" title="Rotate 90° clockwise">↻ ${b ? b + "°" : "Rotate"}</button>\n      <button type="button" class="mini ${v ? "on" : ""}" data-flip="${t}" title="Mirror horizontally">↔ Flip</button>\n      ${e.isLive ? "" : `<button type="button" class="mini ${y ? "on" : ""}" data-split30="${t}" title="Split into 30s WhatsApp Status clips">✂ 30s Split</button>`}\n    </div>`,
    X =
      !e.audio && ((d && c && c.on) || "original" !== M || 0 !== b || v || y)
        ? '<div class="trim-local-note">Trimming &amp; editing locally on your device — speed depends on your device. Please keep calm, it may take some time, and don\'t close your browser.</div>'
        : "",
    Z = `<div class="trim-bar">\n      ${d ? `<button type="button" class="trim-toggle ${c.on ? "on" : ""}" data-trim="${t}">${icon("cut")}${esc(c.on ? tKey("trimmingClip") : tKey("cutClip"))}</button>` : `<span class="trim-meta">${e.isLive ? "Live stream" : "Full file"}</span>`}\n      <span class="dim-pill" data-dim-lbl="${t}">${esc(P)}</span>\n    </div>\n    ${d && c.on ? `<div class="trim-panel" data-tp="${t}">\n      <div class="trim-inputs">\n        <div class="trim-field"><label>Start</label><input type="text" class="t-start" data-i="${t}" value="${fmtDur(c.start)}"></div>\n        <span style="color:var(--mute);padding-top:14px">→</span>\n        <div class="trim-field"><label>End</label><input type="text" class="t-end" data-i="${t}" value="${fmtDur(c.end)}"></div>\n      </div>\n      <div class="trim-sliders">\n        <input type="range" class="r-start" data-i="${t}" min="0" max="${Math.round(e.dur)}" value="${Math.round(c.start)}">\n        <input type="range" class="r-end" data-i="${t}" min="1" max="${Math.round(e.dur)}" value="${Math.round(c.end)}">\n      </div>\n      <p class="approx-note">${esc(tKey("approxTrim"))}</p>\n    </div>` : ""}\n    ${J}\n    ${e.audio ? "" : `<div class="ratio-seg" role="radiogroup" aria-label="Trim aspect ratio">\n      <button type="button" data-ratio="original" data-i="${t}" aria-checked="${"original" === M}">Original</button>\n      <button type="button" data-ratio="16:9" data-i="${t}" aria-checked="${"16:9" === M}">16:9</button>\n      <button type="button" data-ratio="9:16" data-i="${t}" aria-checked="${"9:16" === M}">9:16</button>\n      <button type="button" data-ratio="1:1" data-i="${t}" aria-checked="${"1:1" === M}">1:1</button>\n    </div>${K}${Y}`}${X}`,
    ee = cardRemoveAudio.has(e.key),
    te = Array.isArray(e.allAudio) ? e.allAudio : [],
    ae =
      audioTracksSel.get(e.key) ||
      new Set(te.filter((e) => e.def).map((e, t) => t)),
    se =
      !ee && te.length > 1
        ? `<div class="aud-tracks-box">\n    <span class="aud-tracks-lbl">Audio tracks (${te.length}): select tracks to keep</span>\n    <div class="aud-track-list">${te.map((e, a) => `<label class="aud-track-chk"><input type="checkbox" class="aud-trk" data-i="${t}" data-ai="${a}" ${ae.has(a) ? "checked" : ""}><span>${esc(e.name || e.lang || "Track " + (a + 1))}</span></label>`).join("")}</div>\n  </div>`
        : "",
    ne = `${e.audio ? "" : `<label class="mini-check-row"><input type="checkbox" class="c-remove-audio" data-i="${t}" ${ee ? "checked" : ""}><span>Mute video (download without audio)</span></label>`}\n    ${se}\n    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">\n      ${e.audio || e.isLive ? "" : `<button type="button" class="mini" data-audio="${t}" title="Save audio-only file">${esc(tKey("audioOnlyBtn"))}</button>`}\n    </div>\n    <span class="trim-meta">Auto-convert to universal MP4: <b>${!1 !== savePrefs.autoConvertMp4 ? "ON" : "OFF"}</b></span>`,
    oe =
      "undefined" != typeof HLS && Array.isArray(HLS.TRANSLATION_LANGS)
        ? HLS.TRANSLATION_LANGS.map(
            (e) =>
              `<option value="${esc(e.code)}" ${z === e.code ? "selected" : ""}>Translate → ${esc(e.name)}</option>`,
          ).join("")
        : `<option value="en" ${"en" === z ? "selected" : ""}>Translate → English</option>`,
    re = N.length
      ? `<div class="sub-bar">\n    <div class="sub-row">\n      <span class="sub-lbl">Track</span>\n      <select class="sub-sel" data-i="${t}" aria-label="Subtitle language track">${N.map((e, t) => `<option value="${t}" data-sub-url="${esc(e.url)}" ${t === W ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</select>\n      <button type="button" class="mini solid" data-subdl="${t}">SRT</button>\n      <button type="button" class="mini" data-subprev="${t}">Preview</button>\n    </div>\n    ${d && c.on ? `<label class="sub-embed-lbl"><input type="checkbox" class="sub-trimsync" data-i="${t}" ${subTrimSyncOff.has(e.key) ? "" : "checked"}><span>SRT only for trimmed length (${esc(subClipRange(e, null) ? subClipRange(e, null).label : "full length")})</span></label>` : ""}\n    <div class="sub-row">\n      <span class="sub-lbl">Translate</span>\n      <select class="sub-trans-sel" data-i="${t}" aria-label="Translate subtitle before saving or burning">\n        <option value="" ${z ? "" : "selected"}>No translation (keep original)</option>\n        ${oe}\n      </select>\n    </div>\n    ${e.audio || e.isLive ? "" : `<label class="sub-embed-lbl"><input type="checkbox" class="sub-burn" data-i="${t}" ${Q ? "checked" : ""}><span>Burn subtitle on video</span></label>`}\n    ${Q ? `<div class="sub-status-note"><span>Burn subtitle on video:</span> <b class="sub-active-lbl" data-i="${t}">${esc(G)}</b>${c && c.on ? " · synced to trim" : ""}</div>` : ""}\n    ${subPreviewHtml(e.key, subPreviewSig(_, z, subClipRange(e, null)))}\n  </div>`
      : '<span class="trim-meta">No captions detected for this video yet. Play the video with CC enabled if available.</span>',
    ie =
      savePrefs.autoCategorize &&
      e.catMeta &&
      "undefined" != typeof SavePrefs &&
      SavePrefs.computeCategoryPath
        ? SavePrefs.computeCategoryPath(savePrefs, e.catMeta)
        : "General",
    le =
      !1 !== savePrefs.autoTag &&
      e.catMeta &&
      Array.isArray(e.catMeta.suggestedTags)
        ? e.catMeta.suggestedTags.join(", ")
        : "",
    de = cardFoldersTouched.has(e.key)
      ? cardFolders.get(e.key) || "General"
      : cardFolders.get(e.key) || ie || "General",
    ce = cardTagsTouched.has(e.key)
      ? cardTags.get(e.key) || ""
      : (cardTags.get(e.key) ?? le),
    ue = [...new Set(["General", ...foldersList, de].filter(Boolean))],
    pe = `<div class="card-org">\n    <select class="c-folder" data-i="${t}" aria-label="Folder">${ue.map((e) => `<option value="${esc(e)}" ${e === de ? "selected" : ""}>${esc(e)}</option>`).join("")}</select>\n    <input type="text" class="c-tags" data-i="${t}" value="${esc(ce)}" placeholder="Tags: Work, Reels">\n  </div>`,
    me = cardTempMap.has(e.key)
      ? cardTempMap.get(e.key)
      : !!savePrefs.tempAutoDeleteDefault,
    he =
      cardTempHoursMap.get(e.key) ||
      Number(savePrefs.tempAutoDeleteHours) ||
      48,
    ge = `<label class="mini-check-row">\n      <span style="display:inline-flex;align-items:center;gap:6px"><input type="checkbox" class="c-temp-chk" data-i="${t}" ${me ? "checked" : ""}><span>Auto-destruct temp video</span></span>\n      <select class="c-temp-hrs" data-i="${t}" aria-label="Auto-delete timer">${[
      [1, "1h"],
      [6, "6h"],
      [12, "12h"],
      [24, "24h"],
      [48, "48h (Default)"],
      [72, "72h"],
      [168, "7d"],
    ]
      .map(
        ([e, t]) =>
          `<option value="${e}" ${he === e ? "selected" : ""}>${t}</option>`,
      )
      .join(
        "",
      )}</select>\n    </label>\n    <div class="vault-save-row">\n      <button type="button" class="vault-save-btn" data-vault="${t}" ${e.drm ? "disabled" : ""}>${icon("lock")}<span>Save to Private Vault</span></button>\n    </div>\n    ${pe}`,
    fe = cardTabMap.get(e.key) || (e.audio ? "audio" : "trim"),
    be = "audio" === fe ? ne : "subs" === fe ? re : "vault" === fe ? ge : Z,
    ve = `<div class="card-drawer-tabs" role="tablist">\n    <button type="button" class="cd-tab ${"trim" === fe ? "on" : ""}" data-cdtab="trim" data-i="${t}">✂ Trim</button>\n    <button type="button" class="cd-tab ${"audio" === fe ? "on" : ""}" data-cdtab="audio" data-i="${t}">🔊 Audio</button>\n    <button type="button" class="cd-tab ${"subs" === fe ? "on" : ""}" data-cdtab="subs" data-i="${t}">💬 SRT${N.length ? ` (${N.length})` : ""}</button>\n    <button type="button" class="cd-tab ${"vault" === fe ? "on" : ""}" data-cdtab="vault" data-i="${t}">🔒 Vault</button>\n  </div>\n  <div class="cd-panel">${be}</div>`,
    ye = `<div class="vthumb-wrap">${e.thumb ? `<img class="vthumb" data-thumb-src="${esc(e.thumb)}" ${I ? `src="${esc(I)}"` : ""} style="${q}" alt=""><div class="vthumb-ph" ${I ? 'style="display:none"' : ""} aria-hidden="true">${icon(e.audio ? "down" : "mark")}</div>` : `<div class="vthumb-ph" aria-hidden="true">${icon(e.audio ? "down" : "mark")}</div>`}${e.isLive || e.dur > 0 ? `<span class="vdur-badge">${esc(e.isLive ? "LIVE" : fmtDur(e.dur))}</span>` : ""}</div>`,
    Se = foldersList
      .map(
        (e) =>
          `<option value="${esc(e)}" ${e === de ? "selected" : ""}>${esc(e)}</option>`,
      )
      .join(""),
    $e = `<div class="bm-quick-row">\n    <span class="bm-quick-lbl">🔖 Bookmark</span>\n    <select class="bm-folder-sel" data-i="${t}" aria-label="Bookmark folder">${Se}</select>\n    <button type="button" class="mini solid" data-bookmark="${t}">Save</button>\n  </div>`;
  return `<div class="vcard ${a ? "main-card" : ""}" data-i="${t}">\n    <div class="vhead">\n      ${ye}\n      <div class="vinfo">\n        <input type="text" class="vname-inp" data-rename="${t}" value="${esc(getEditedName(e))}" aria-label="File name">\n        <div class="vname-acts"><button type="button" class="vrename-btn" data-rename-btn="${t}">Rename</button></div>\n      </div>\n    </div>\n    ${m}
    <div class="err" role="alert"></div>\n  </div>`;
}
function filterAndSortEntries() {
  const e = vidSearch.trim().toLowerCase();
  let t = entries.filter((t) => {
    if ("video" === vidTypeFilter && (t.audio || t.isLive)) return !1;
    if ("audio" === vidTypeFilter && !t.audio) return !1;
    if ("live" === vidTypeFilter && !t.isLive) return !1;
    if (e) {
      if (
        ![
          getEditedName(t),
          hostOf(t.key),
          t.codecs || "",
          t.kind || "",
          ...(t.q || []).map((e) => e.codecs || ""),
        ]
          .join(" ")
          .toLowerCase()
          .includes(e)
      )
        return !1;
    }
    return !0;
  });
  return (
    "res" === vidSort
      ? (t = [...t].sort(
          (e, t) => (t.h || 0) - (e.h || 0) || (t.size || 0) - (e.size || 0),
        ))
      : "size" === vidSort
        ? (t = [...t].sort((e, t) => (t.size || 0) - (e.size || 0)))
        : "dur" === vidSort &&
          (t = [...t].sort((e, t) => (t.dur || 0) - (e.dur || 0))),
    t
  );
}
const subPreviewMap = new Map(),
  subTrimSyncOff = new Set(),
  subPreviewSig = (e, t, a) =>
    [(e && e.url) || "", t || "", a ? a.start + "-" + a.end : ""].join("|");
function subClipRange(e, t) {
  if (!e || e.isLive || !(e.dur > 1)) return null;
  const a = getTrim(e);
  if (!a || !a.on || subTrimSyncOff.has(e.key)) return null;
  const s = Math.max(1, Math.round(e.dur));
  let n = a.start,
    o = a.end;
  const r = t && t.querySelector(".t-start"),
    i = t && t.querySelector(".t-end"),
    l = r ? parseTime(r.value) : null,
    d = i ? parseTime(i.value) : null;
  return (
    null != l && (n = l),
    null != d && (o = d),
    (n = Math.max(0, Math.min(n, s - 1))),
    (o = Math.min(s, Math.max(o, n + 1))),
    n <= 0 && o >= s
      ? null
      : { start: n, end: o, label: `${fmtDur(n)}–${fmtDur(o)}` }
  );
}
function cardSubSel(e, t) {
  const a = t && t.querySelector(".sub-sel"),
    s = a ? +a.value || 0 : (subSelMap.get(e.key) ?? 0),
    n = (e.subs || [])[s] || (e.subs || [])[0],
    o = t && t.querySelector(".sub-trans-sel"),
    r = savePrefs.autoTranslateSubs ? savePrefs.nativeSubLang || "en" : "",
    i = o
      ? o.value || ""
      : subTransLang.has(e.key)
        ? subTransLang.get(e.key)
        : r;
  return {
    sub: n,
    si: s,
    resLang: n ? resolveSubDisplay(n, s) : { code: "", label: "", unknown: !0 },
    transTo: i,
  };
}
async function runSubPreview(e, t, a, s, n, o) {
  if (!t || !t.url) return;
  const r = () => {
    if ("__page" === e) {
      const t = $("#pagePreviewBox");
      t && (t.innerHTML = subPreviewHtml(e, null));
    } else render();
  };
  (subPreviewMap.set(e, { sig: o, status: "loading" }), r());
  try {
    const r = await HLS.fetchSubtitleText(t.url);
    let i = HLS.convertSubtitle(r, "srt");
    n &&
      HLS.shiftAndClipSrt &&
      (i = HLS.shiftAndClipSrt(i, n.start, n.end - n.start));
    const l = HLS.parseSrtCues(i);
    if (!l.length) throw new Error(n ? "SUB_RANGE_EMPTY" : "EMPTY");
    const d = l.slice(0, 6),
      c = l.slice(0, 20);
    let u = d,
      p = HLS.detectLanguageFromText(c.map((e) => e.text).join("\n"));
    if (s && HLS.translateSrtText) {
      const e = await HLS.translateSrtText(HLS.serializeSrtCues(c), s, {
          sourceLang: a.code || "auto",
        }),
        t = HLS.parseSrtCues(e);
      t.length &&
        ((u = t.slice(0, 6)),
        (p = HLS.detectLanguageFromText(t.map((e) => e.text).join("\n"))));
    }
    const m = s || (a.unknown ? "" : a.code),
      h = (e) =>
        String(e || "")
          .toLowerCase()
          .split("-")[0],
      g = m
        ? HLS.SUB_LANG_MAP[m] ||
          (HLS.TRANSLATION_LANGS.find((e) => e.code === m) || {}).name ||
          a.label ||
          m.toUpperCase()
        : "",
      f = m && p && p.code ? h(p.code) === h(m) : null;
    subPreviewMap.set(e, {
      sig: o,
      status: "ok",
      total: l.length,
      clipLabel: n ? n.label : "",
      detLabel: p ? p.label || p.code : "",
      expLabel: g,
      match: f,
      rows: u.map((e, t) => ({
        time: (e.timeLine.split("--\x3e")[0] || "").trim().split(",")[0],
        text: e.text,
        orig: s && d[t] && d[t].text !== e.text ? d[t].text : "",
      })),
    });
  } catch (t) {
    subPreviewMap.set(e, {
      sig: o,
      status: "err",
      msg: HLS.explainError(t && t.message ? t.message : t),
    });
  }
  r();
}
function subPreviewHtml(e, t) {
  const a = subPreviewMap.get(e);
  if (!a || (null != t && a.sig !== t)) return "";
  if ("loading" === a.status)
    return '<div class="sub-preview"><span class="trim-meta">Loading subtitle preview…</span></div>';
  if ("err" === a.status)
    return `<div class="sub-preview sub-preview-bad">Preview failed: ${esc(a.msg)}</div>`;
  const s =
    !0 === a.match
      ? `<div class="sub-preview-verdict ok">✓ Language looks like ${esc(a.expLabel)}</div>`
      : !1 === a.match
        ? `<div class="sub-preview-verdict bad">⚠ Expected ${esc(a.expLabel)} but text looks like ${esc(a.detLabel)}</div>`
        : `<div class="sub-preview-verdict">${a.detLabel ? "Detected: " + esc(a.detLabel) : "Language could not be auto-detected"}${a.expLabel ? " · Expected: " + esc(a.expLabel) : ""}</div>`;
  return `<div class="sub-preview">\n    <div class="sub-preview-head"><b>SRT preview</b><span>${a.rows.length} of ${a.total} lines${a.clipLabel ? " · trim " + esc(a.clipLabel) : ""}</span></div>\n    ${s}\n    <div class="sub-preview-rows">${a.rows.map((e) => `<div class="sub-preview-row"><span class="sub-preview-t">${esc(e.time)}</span><span class="sub-preview-x">${esc(e.text).replace(/\n/g, "<br>")}${e.orig ? `<small>${esc(e.orig).replace(/\n/g, "<br>")}</small>` : ""}</span></div>`).join("")}</div>\n  </div>`;
}
function resolveSubDisplay(e, t) {
  if (!e) return { code: "", label: `Subtitle Track ${t + 1}`, unknown: !0 };
  const a = (e.url || "").split("#")[0],
    s = subLangProbeCache.get(e.url) || subLangProbeCache.get(a);
  return s
    ? { code: s.code, label: s.label, unknown: !1 }
    : "undefined" != typeof HLS && HLS.resolveSubtitleLanguage
      ? HLS.resolveSubtitleLanguage(e, t)
      : {
          code: e.lang || "",
          label: e.name || e.lang || `Subtitle Track ${t + 1}`,
          unknown: !e.lang,
        };
}
function liveUpdateSubOptionDom(e, t) {
  if (!e || !t) return;
  const a = e.split("#")[0];
  (document
    .querySelectorAll("#list option[data-sub-url], #list span[data-sub-url]")
    .forEach((s) => {
      const n = s.getAttribute("data-sub-url") || "";
      (n !== e && n.split("#")[0] !== a) || (s.textContent = t);
    }),
    shownEntries.forEach((s, n) => {
      const o = s.subs || [],
        r =
          o[
            Math.min(
              Math.max(0, subSelMap.get(s.key) ?? 0),
              Math.max(0, o.length - 1),
            )
          ];
      if (r && (r.url === e || (r.url || "").split("#")[0] === a)) {
        const e = savePrefs.autoTranslateSubs
            ? savePrefs.nativeSubLang || "en"
            : "",
          a = subTransLang.has(s.key) ? subTransLang.get(s.key) : e,
          o =
            a && "undefined" != typeof HLS
              ? HLS.SUB_LANG_MAP[a] ||
                (HLS.TRANSLATION_LANGS.find((e) => e.code === a) || {}).name ||
                a.toUpperCase()
              : "",
          r = `${t}${o ? ` → ${o}` : ""}`,
          i = document.querySelector(`[data-sub-chip="${n}"]`);
        i && ((i.textContent = r), (i.title = r));
        const l = document.querySelector(`.sub-active-lbl[data-i="${n}"]`);
        l && (l.textContent = r);
      }
    }));
}
async function probeUnknownSubLanguages() {
  if ("undefined" == typeof HLS || !HLS.detectLanguageFromText) return;
  const e = [],
    t = new Set(),
    a = (a) => {
      for (let s = 0; s < (a || []).length; s++) {
        const n = a[s];
        if (!n || !n.url) continue;
        const o = n.url.split("#")[0];
        if (t.has(o) || subLangProbeCache.has(o) || subLangProbeInFlight.has(o))
          continue;
        (HLS.resolveSubtitleLanguage
          ? HLS.resolveSubtitleLanguage(n, s)
          : { unknown: !n.lang }
        ).unknown && (t.add(o), e.push(n.url));
      }
    };
  for (const e of entries) a(e.subs);
  if ((a(pageSubtitles), !e.length)) return;
  let s = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, e.length) }, () =>
      (async () => {
        for (; s < e.length;) {
          const t = e[s++],
            a = t.split("#")[0];
          subLangProbeInFlight.add(a);
          try {
            let e = "";
            if (/\.m3u8(\?|#|$)/i.test(t)) {
              const a = await HLS.fetchText(t).catch(() => ""),
                s = a ? HLS.parseMedia(a, t) : null;
              if (s && s.segments && s.segments.length) {
                const t = s.segments[0].url,
                  a = HLS.fetchPrefix
                    ? await HLS.fetchPrefix(t, 4096).catch(() => null)
                    : null;
                e = a
                  ? new TextDecoder("utf-8", { fatal: !1 }).decode(a)
                  : await HLS.fetchText(t).catch(() => "");
              } else e = a;
            } else {
              const a = HLS.fetchPrefix
                ? await HLS.fetchPrefix(t, 4096).catch(() => null)
                : null;
              e = a
                ? new TextDecoder("utf-8", { fatal: !1 }).decode(a)
                : await HLS.fetchText(t).catch(() => "");
            }
            const s = HLS.detectLanguageFromText(e),
              n = s && s.code ? s.code : "";
            if (n) {
              const e =
                  s.label ||
                  HLS.SUB_LANG_MAP[n] ||
                  (HLS.TRANSLATION_LANGS.find((e) => e.code === n) || {})
                    .name ||
                  n.toUpperCase(),
                o = { code: n, label: e };
              (subLangProbeCache.set(t, o), subLangProbeCache.set(a, o));
              for (const s of entries)
                for (const o of s.subs || [])
                  o &&
                    o.url &&
                    (o.url === t || o.url.split("#")[0] === a) &&
                    ((o.lang = n), (o.name = e));
              for (const s of pageSubtitles)
                s &&
                  s.url &&
                  (s.url === t || s.url.split("#")[0] === a) &&
                  ((s.lang = n), (s.name = e));
              liveUpdateSubOptionDom(t, e);
            }
          } catch {
          } finally {
            subLangProbeInFlight.delete(a);
          }
        }
      })(),
    ),
  );
}
function renderPageSubtitlesCard() {
  if (!pageSubtitles.length) return "";
  const e = Math.min(
      Math.max(0, pageSubSelIdx),
      Math.max(0, pageSubtitles.length - 1),
    ),
    t =
      pageSubTransLang ||
      (savePrefs.autoTranslateSubs ? savePrefs.nativeSubLang || "en" : ""),
    a =
      "undefined" != typeof HLS && Array.isArray(HLS.TRANSLATION_LANGS)
        ? HLS.TRANSLATION_LANGS.map(
            (e) =>
              `<option value="${esc(e.code)}" ${t === e.code ? "selected" : ""}>Translate → ${esc(e.name)}</option>`,
          ).join("")
        : `<option value="en" ${"en" === t ? "selected" : ""}>Translate → English</option>`;
  return `<div class="sub-standalone-card" id="pageSubsCard">\n    <div class="sub-standalone-head">\n      <b>${esc(tKey("subtitlesLabel"))} (${pageSubtitles.length})</b>\n      <span class="sub-standalone-meta">SRT · Translated Captions</span>\n    </div>\n    <div class="sub-standalone-row">\n      <select id="pageSubSel">${pageSubtitles
    .map((t, a) => {
      const s = resolveSubDisplay(t, a);
      return `<option value="${a}" data-sub-url="${esc(t.url)}" ${a === e ? "selected" : ""}>${esc(s.label)}</option>`;
    })
    .join(
      "",
    )}</select>\n      <button type="button" class="mini solid" data-psubdl="1">Download .SRT</button>\n      <button type="button" class="mini" data-psubprev="1">Preview</button>\n    </div>\n    <div class="sub-standalone-row">\n      <select id="pageSubTransSel" aria-label="Auto-translate page subtitle target language">\n        <option value="" ${t ? "" : "selected"}>No translation (keep original)</option>\n        ${a}\n      </select>\n    </div>\n    <div id="pagePreviewBox">${subPreviewHtml("__page", null)}</div>\n  </div>`;
}
const thumbBlobCache = new Map(),
  thumbInFlight = new Map();
function isDirectSafeThumb(e) {
  return /^(data|blob|chrome-extension):/i.test(String(e || "").trim());
}
async function resolveSafeThumbUrl(e) {
  const t = String(e || "").trim();
  if (!t) return "";
  if (isDirectSafeThumb(t)) return t;
  if (!/^https?:/i.test(t)) return "";
  if (thumbBlobCache.has(t)) return thumbBlobCache.get(t) || "";
  if (thumbInFlight.has(t)) return thumbInFlight.get(t);
  const a = (async () => {
    try {
      let e = await fetch(t, {
        credentials: "include",
        signal: AbortSignal.timeout(8e3),
      }).catch(() => null);
      if (
        ((e && e.ok) ||
          (e = await fetch(t, {
            credentials: "omit",
            signal: AbortSignal.timeout(8e3),
          }).catch(() => null)),
        !e || !e.ok)
      )
        return (thumbBlobCache.set(t, ""), "");
      const a = (e.headers.get("content-type") || "").toLowerCase();
      if (
        a &&
        (a.includes("text/html") ||
          a.includes("application/json") ||
          a.includes("text/plain"))
      )
        return (thumbBlobCache.set(t, ""), "");
      const s = await e.blob();
      if (!s || s.size < 64) return (thumbBlobCache.set(t, ""), "");
      const n = URL.createObjectURL(s);
      if (thumbBlobCache.size > 80) {
        const e = thumbBlobCache.keys().next().value,
          t = thumbBlobCache.get(e);
        if ((thumbBlobCache.delete(e), t && t.startsWith("blob:")))
          try {
            URL.revokeObjectURL(t);
          } catch {}
      }
      return (thumbBlobCache.set(t, n), n);
    } catch {
      return (thumbBlobCache.set(t, ""), "");
    } finally {
      thumbInFlight.delete(t);
    }
  })();
  return (thumbInFlight.set(t, a), a);
}
function hydrateSafeThumbs(e) {
  e &&
    e.querySelectorAll("img.vthumb, img.crop-preview-img").forEach((e) => {
      const t = e.nextElementSibling,
        a =
          t &&
          (t.classList.contains("vthumb-ph") ||
            t.classList.contains("crop-stage-empty"))
            ? t
            : null,
        s = () => {
          (0 | e.naturalWidth) <= 0
            ? n()
            : ((e.style.display = "block"), a && (a.style.display = "none"));
        },
        n = () => {
          ((e.style.display = "none"), a && (a.style.display = "flex"));
        };
      (e.addEventListener("load", s, { once: !0 }),
        e.addEventListener("error", n, { once: !0 }));
      const o = e.getAttribute("data-thumb-src") || "";
      e.getAttribute("src") || ""
        ? e.complete && ((0 | e.naturalWidth) > 0 ? s() : n())
        : o
          ? resolveSafeThumbUrl(o).then((t) => {
              e.isConnected &&
                (t
                  ? ((e.src = t), e.complete && (0 | e.naturalWidth) > 0 && s())
                  : n());
            })
          : n();
    });
}
function render() {
  const e = filterAndSortEntries();
  ((shownEntries = e), (shownKeys = new Set()));
  for (const e of entries) {
    e.key && shownKeys.add(e.key);
    for (const t of e.q || []) t && t.url && shownKeys.add(t.url);
  }
  (hideStates(),
    ($("#toolbar").hidden = !1),
    $("#videoFilterBar") &&
      ($("#videoFilterBar").hidden = 0 === entries.length),
    ($("#list").hidden = !1));
  const t = renderPageSubtitlesCard();
  if (!e.length) {
    if (!entries.length && t) return void ($("#list").innerHTML = t);
    $("#list").innerHTML =
      `<div class="state" style="padding:20px 10px"><b>No ${esc("all" === vidTypeFilter ? "streams" : vidTypeFilter + " streams")} match your filter</b><p>Clear search or switch filter to All.</p><button type="button" class="mini solid" id="vidShowAllBtn">Show all (${entries.length})</button></div>${t}`;
    const e = $("#vidShowAllBtn");
    return void (
      e &&
      (e.onclick = () => {
        ((vidSearch = ""),
          $("#vidSearchInp") && ($("#vidSearchInp").value = ""),
          (vidTypeFilter = "all"),
          $("#vidTypeSel") && ($("#vidTypeSel").value = "all"),
          render());
      })
    );
  }
  const a = card(
      e[0],
      0,
      "best" === vidSort &&
        ("video" === vidTypeFilter || "all" === vidTypeFilter) &&
        !vidSearch &&
        (e[0]._score || 0) > 0,
    ),
    s =
      e.length > 1
        ? `<div class="sec other-sec"><span>${esc(tKey("otherMedia"))} (${e.length - 1})</span></div>` +
          e
            .slice(1)
            .map((e, t) => card(e, t + 1, !1))
            .join("")
        : "";
  (($("#list").innerHTML = a + s + t), hydrateSafeThumbs($("#list")));
}
async function onDownload(e, t, a, s, n = {}) {
  if (!takeDlCooldown(s, 500)) return;
  const o = a ? a.querySelector(".err") : null;
  if (
    (o && (o.textContent = ""),
    ("hls" === e.kind || "dash" === e.kind) && e.drm)
  )
    return;
  const r = t || (e.q && e.q[0]) || null,
    i = r ? r.h : e.h,
    l = r ? r.url : e.key;
  if (
    BlockedSites.evaluate({
      tabUrl: (tab && tab.url) || l,
      streamUrl: l,
      audioUrl: r && r.audioUrl,
    }).blocked
  )
    return ((pageBlocked = !0), showBlocked());
  const d = !!n.audioOnly,
    c = d ? "m4a" : "file" === e.kind ? (r && r.ext) || e.ext : "mp4",
    u = !d && !e.isLive && e.dur > 1 ? getTrim(e) : null;
  if (u && u.on && a) {
    const t = a.querySelector(".t-start"),
      s = a.querySelector(".t-end"),
      n = t ? parseTime(t.value) : null,
      o = s ? parseTime(s.value) : null,
      r = Math.max(1, Math.round(e.dur));
    (null != n && (u.start = Math.max(0, Math.min(n, Math.max(0, r - 1)))),
      null != o && (u.end = Math.min(r, Math.max(o, u.start + 1))),
      u.start >= u.end && (u.start = Math.max(0, u.end - 1)));
  }
  const p = Math.max(1, Math.round(e.dur || 0)),
    m = !!(u && u.on && u.end > u.start && (u.start > 0 || u.end < p)),
    h = !d && cardRemoveAudio.has(e.key),
    g = !d && !e.isLive && burnSubMap.has(e.key),
    f = savePrefs.autoTranslateSubs ? savePrefs.nativeSubLang || "en" : "",
    b = subTransLang.has(e.key) ? subTransLang.get(e.key) : f,
    v = d ? "original" : cardRatioMap.get(e.key) || "original",
    y = cardCropPan.get(e.key) || { x: 0.5, y: 0.5 },
    S = d ? 0 : cardRotateMap.get(e.key) || 0,
    w = !d && cardFlipSet.has(e.key),
    k = d || e.isLive || !cardSplitSet.has(e.key) ? 0 : 30,
    M = [],
    C =
      d || e.isLive
        ? null
        : cardWatermarkMap.has(e.key)
          ? cardWatermarkMap.get(e.key)
          : savePrefs.watermarkPrefs || null,
    x = C && C.enabled && (C.text || C.logoDataUrl) ? C : null,
    P =
      "9:16" === v
        ? " [9x16]"
        : "16:9" === v
          ? " [16x9]"
          : "1:1" === v
            ? " [1x1]"
            : "",
    T = m
      ? {
          start: u.start,
          end: u.end,
          label: `${fmtDur(u.start)}–${fmtDur(u.end)}`,
        }
      : null,
    L = T ? Math.max(1, T.end - T.start) : e.dur,
    B = (r && r.size) || ("file" === e.kind ? e.size : 0),
    A = T && e.dur > 0 && B > 0 ? Math.round(B * (L / e.dur)) : Math.round(B),
    D = e.isLive
      ? "LIVE"
      : d
        ? "Audio M4A"
        : i
          ? i >= 2160
            ? "4K"
            : i + "p"
          : e.audio
            ? "Audio"
            : "",
    I = T
      ? ` [${fmtDur(T.start).replace(/:/g, "m")}s-${fmtDur(T.end).replace(/:/g, "m")}s]`
      : "",
    U = customNames.get(e.key) || getEditedName(e),
    F = SavePrefs.cleanFile(
      U +
        (!i || d || U.includes(i + "p")
          ? ""
          : " " + (i >= 2160 ? "4K" : i + "p")) +
        I +
        P,
    ),
    R =
      savePrefs.autoCategorize &&
      e.catMeta &&
      "undefined" != typeof SavePrefs &&
      SavePrefs.computeCategoryPath
        ? SavePrefs.computeCategoryPath(savePrefs, e.catMeta)
        : "",
    E =
      (cardFoldersTouched.has(e.key)
        ? cardFolders.get(e.key) || "General"
        : cardFolders.get(e.key) || R || "General") || "General";
  "General" !== E &&
    "undefined" != typeof CSDB &&
    CSDB.addFolder &&
    !foldersList.includes(E) &&
    CSDB.addFolder(E)
      .then(async () => {
        ((foldersList = await CSDB.listFolders().catch(() => foldersList)),
          updateOrgSelectors());
      })
      .catch(() => {});
  const H =
      !1 !== savePrefs.autoTag &&
      e.catMeta &&
      Array.isArray(e.catMeta.suggestedTags)
        ? e.catMeta.suggestedTags.join(", ")
        : "",
    O = cardTagsTouched.has(e.key)
      ? cardTags.get(e.key) || ""
      : (cardTags.get(e.key) ?? H),
    q = String(O || "")
      .split(",")
      .map((e) => e.trim())
      .filter(Boolean);
  if (A > 0 && navigator.storage && navigator.storage.estimate)
    try {
      const e = await navigator.storage.estimate(),
        t = Math.max(0, (e.quota || 0) - (e.usage || 0));
      if (e.quota > 0 && 1.1 * A > t) {
        if (
          !(await askInlineConfirm(
            tKey("diskWarnMsg"),
            tKey("continueAnywayBtn"),
          ))
        )
          return;
      }
    } catch {}
  if (!e.isLive && !privacyOn && !decoyMode && historyList.length) {
    const e = Detect.fastHash(Detect.normUrlKey(l) + "|" + Math.round(A)),
      t = Detect.normUrlKey(l);
    if (
      historyList.some(
        (a) =>
          a.urlHash === e ||
          (a.url &&
            Detect.normUrlKey(a.url) === t &&
            (!A ||
              !a.size ||
              Math.abs(a.size - A) <= Math.max(1024, 0.05 * A))),
      )
    ) {
      if (
        !(await askInlineConfirm(tKey("dupWarnMsg"), tKey("downloadAgainBtn")))
      )
        return;
    }
  }
  const K = (r && r.w) || e.w || 0,
    N = (r && r.h) || e.h || 0,
    W = cardTempMap.has(e.key)
      ? cardTempMap.get(e.key)
      : !!savePrefs.tempAutoDeleteDefault,
    _ =
      cardTempHoursMap.get(e.key) ||
      Number(savePrefs.tempAutoDeleteHours) ||
      48;
  let V = null,
    z = "",
    j = [];
  if (!d && !e.isLive && g && e.subs && e.subs.length) {
    const t = a && a.querySelector(".sub-sel"),
      s = t ? +t.value || 0 : (subSelMap.get(e.key) ?? 0),
      n = e.subs[s] || e.subs[0];
    if (n && n.url) {
      const e = resolveSubDisplay(n, s);
      ((V = n.url), (z = e.code || ""), (j = [{ url: n.url, lang: z }]));
    }
  }
  let Q = [];
  const G = h ? null : (r && r.audioUrl) || null;
  if (
    !d &&
    !h &&
    !e.isLive &&
    Array.isArray(e.allAudio) &&
    e.allAudio.length > 1
  ) {
    const t = audioTracksSel.get(e.key);
    t &&
      t.size &&
      (Q = [...t].map((t) => e.allAudio[t]?.url).filter((e) => e && e !== G));
  }
  let J = n.forceImmediate
    ? "now"
    : n.forceSchedule && "now" === schedMode
      ? "time"
      : schedMode;
  e.isLive && (J = "now");
  let Y = 0;
  if ("time" === J) {
    const [e, t] = (schedTime || "23:00").split(":").map(Number),
      a = new Date();
    (a.setHours(e || 0, t || 0, 0, 0),
      a.getTime() <= Date.now() && a.setDate(a.getDate() + 1),
      (Y = a.getTime()));
  }
  s && (s.disabled = !0);
  try {
    const t = "j" + Date.now(),
      a =
        tab && /^https?:\/\//i.test(tab.url || "")
          ? tab.url
          : /^https?:\/\//i.test(e.docUrl || "")
            ? e.docUrl
            : "",
      i = await send({
        type: "startJob",
        tabId: tab ? tab.id : -1,
        srcUrl: a,
        scheduleMode: J,
        runAt: Y,
        job: {
          id: t,
          kind: e.kind,
          ext: c,
          size: A,
          url: l,
          finalUrl: (r && r.finalUrl) || e.finalUrl || l,
          audioUrl: G,
          extraAudioUrls: Q,
          audioOnly: d,
          expectedDur: Math.round(L || 0),
          isLive: !!e.isLive,
          liveVariantIdx: (r && r.liveVariantIdx) || 0,
          embedSubUrl: V,
          embedSubLang: z,
          embedSubList: j,
          forceVault: !(!n.forceVault && !W),
          removeAudio: h,
          burnSubs: g,
          translateSubTo: b,
          cropRatio: v,
          cropPan: y,
          rotateDeg: S,
          flipH: w,
          splitSec: k,
          blurBoxes: M,
          watermark: x,
          srcWidth: K,
          srcHeight: N,
          codecs: (r && r.codecs) || e.codecs || "",
          resolution: D,
          autoConvertMp4: !1 !== savePrefs.autoConvertMp4,
          cryptoManifest: !!savePrefs.cryptoManifest,
          isTemp: W,
          tempHours: _,
          channel: e.channel || "",
          catMeta: e.catMeta || null,
          noAutoTag: !1 === savePrefs.autoTag,
          dashSegs: (r && r.dashSegs) || null,
          dashAudioSegs: (r && r.dashAudioSegs) || null,
          reqHeaders: e.reqHeaders || null,
          docUrl: e.docUrl || "",
          title: U || e.title || (tab && tab.title) || "video",
          name: F + "." + c,
          fallbackName: F + "." + c,
          label: D,
          conc: queueConcurrency,
          clip: T,
          folder: E,
          tags: q,
          thumb: e.thumb || "",
        },
      });
    if ((s && "1" !== s.dataset.cooling && (s.disabled = !1), i && i.debounced))
      return;
    if (!i || !i.ok)
      return void (
        o && (o.textContent = HLS.explainError((i && i.error) || "unexpected"))
      );
    if (("function" == typeof n.onStarted && n.onStarted(t), i.adMode)) {
      showToast("Opened My Downloads tab.");
      try {
        window.close();
      } catch {}
    } else (setDlSubView("downloads"), show("vDl"));
  } catch (e) {
    (s && "1" !== s.dataset.cooling && (s.disabled = !1),
      o && (o.textContent = HLS.explainError(e && e.message ? e.message : e)));
  }
}
async function ensureBmCategory(e) {
  const t = String(e || "").trim();
  return t && "General" !== t
    ? (bmCategories.includes(t) ||
        ((bmCategories = [...bmCategories, t]),
        await chrome.storage.local
          .set({ bookmark_categories: bmCategories })
          .catch(() => {})),
      "undefined" != typeof CSDB &&
        CSDB.addFolder &&
        (await CSDB.addFolder(t).catch(() => {}),
        (foldersList = await CSDB.listFolders().catch(() => foldersList))),
      t)
    : t || "General";
}
async function loadBookmarkCategories() {
  const { bookmark_categories: e = [] } = await chrome.storage.local
      .get("bookmark_categories")
      .catch(() => ({})),
    t = Array.isArray(e) ? e.filter((e) => e && "General" !== e) : [];
  for (const e of bookmarksList)
    e.folder &&
      "General" !== e.folder &&
      !t.includes(e.folder) &&
      t.push(e.folder);
  bmCategories = [...new Set(t)];
}
function effectiveBookmarkCategories() {
  const e = new Set(bmCategories.filter((e) => e && "General" !== e));
  for (const t of bookmarksList)
    t.folder && "General" !== t.folder && e.add(t.folder);
  return [...e];
}
function renderBookmarksView() {
  const e = $("#bmRoot"),
    t = $("#bmCnt");
  if ((t && (t.hidden = !0), !e)) return;
  if (privacyOn) return void (e.innerHTML = "");
  if (decoyMode)
    return void (e.innerHTML =
      '<div class="state"><b>No bookmarks yet</b><p>Bookmarks you save will appear here.</p></div>');
  const a = effectiveBookmarkCategories(),
    s = a.length > 0,
    n = bmSearchQuery.trim().toLowerCase();
  if (s && null === bmActiveCategory && !n) {
    const t = ["General", ...a]
      .map(
        (e) =>
          `<button type="button" class="bm-cat-card" data-bma="open-cat" data-cat="${esc(e)}">\n        <b>📁 ${esc(e)}</b>\n        <span>Open folder</span>\n      </button>`,
      )
      .join("");
    return void (e.innerHTML = `<div class="bm-head">\n        <div class="bm-head-left"><h2 class="bm-head-title">Bookmark Categories</h2></div>\n        <div style="display:flex;gap:6px">\n          <button type="button" class="mini" data-bma="open-cat" data-cat="ALL">All</button>\n          <button type="button" class="mini solid" data-bma="toggle-new-cat">+ Category</button>\n        </div>\n      </div>\n      <div class="bm-cat-row-bar" id="bmNewCatWrap" hidden>\n        <input type="text" id="bmNewCatInp" maxlength="32" placeholder="Category name (e.g. Tutorials, Watch Later)">\n        <button type="button" class="mini solid" data-bma="create-cat">Create</button>\n      </div>\n      <div class="org-card" style="padding:8px">\n        <input type="search" id="bmSearchInp" class="org-search" style="width:100%" value="${esc(bmSearchQuery)}" placeholder="Search all bookmarks…">\n      </div>\n      <div class="bm-cat-grid">${t}</div>`);
  }
  const o = s ? bmActiveCategory : "ALL",
    r = bookmarksList.filter((e) => {
      if (o && "ALL" !== o && (e.folder || "General") !== o) return !1;
      if (n) {
        if (
          !`${e.title || ""} ${e.url || ""} ${e.pageUrl || ""} ${e.folder || ""}`
            .toLowerCase()
            .includes(n)
        )
          return !1;
      }
      return !0;
    }),
    i = [...new Set(["General", ...a, ...foldersList])],
    l = r.length
      ? r
          .map((e) => {
            const t = e.folder || "General",
              a = i
                .map(
                  (e) =>
                    `<option value="${esc(e)}" ${e === t ? "selected" : ""}>${esc(e)}</option>`,
                )
                .join(""),
              s = e.pageUrl || e.url || "",
              n = /^https?:\/\//i.test(s)
                ? `<a class="jurl" href="${esc(s)}" target="_blank" rel="noopener noreferrer" title="${esc(s)}">${esc(s)}</a>`
                : "";
            return `<div class="job">\n          <div class="jn">${esc(e.title || e.url)}</div>\n          ${n}\n          <div class="js">\n            <span><span class="folder-chip">${esc(t)}</span></span>\n            <span>${fmtWhen(e.created)}</span>\n          </div>\n          <div class="sv-move-row">\n            <select data-bm-cat="${esc(e.id)}" aria-label="Bookmark category">${a}</select>\n            <button type="button" class="mini solid" data-bma="dl" data-id="${esc(e.id)}">Download</button>\n            <button type="button" class="mini" data-bma="open" data-id="${esc(e.id)}">Open</button>\n            <button type="button" class="mini bad" data-bma="del" data-id="${esc(e.id)}">${esc(tKey("deleteBtn"))}</button>\n          </div>\n        </div>`;
          })
          .join("")
      : `<div class="state" style="padding:26px 12px"><b>${bookmarksList.length ? "No bookmarks in this category" : "No bookmarks yet"}</b><p>${bookmarksList.length ? "Try another category or clear search." : "Click Bookmark Save on any video card or in Bulk to save links here without cluttering Downloads."}</p></div>`;
  e.innerHTML = `<div class="bm-head">\n      <div class="bm-head-left">\n        ${s ? '<button type="button" class="mini" data-bma="back-cats">← Categories</button>' : ""}\n        <h2 class="bm-head-title">${esc(o && "ALL" !== o ? o : "Bookmarks")}</h2>\n      </div>\n      <button type="button" class="mini solid" data-bma="toggle-new-cat">+ Category</button>\n    </div>\n    <div class="bm-cat-row-bar" id="bmNewCatWrap" hidden>\n      <input type="text" id="bmNewCatInp" maxlength="32" placeholder="Category name (e.g. Tutorials, Watch Later)">\n      <button type="button" class="mini solid" data-bma="create-cat">Create</button>\n    </div>\n    <div class="org-card" style="padding:8px">\n      <input type="search" id="bmSearchInp" class="org-search" style="width:100%" value="${esc(bmSearchQuery)}" placeholder="Search bookmarks…">\n    </div>\n    ${l}`;
}
async function syncDoneJobsToIDB() {
  if ("undefined" != typeof CSDB)
    try {
      const e = await CSDB.listVideos(),
        t = new Map(e.map((e) => [e.id, e]));
      for (const e of Object.values(jobs))
        e.webOnly ||
          ("done" === e.status &&
            "vault" === e.saved &&
            e.vaultKey &&
            !t.has(e.id) &&
            (await CSDB.putVideo({
              id: e.id,
              jobId: e.id,
              title: e.name || e.title || "video",
              name: e.name || e.title || "video.mp4",
              label: e.label || "",
              bytes: e.bytes || 0,
              ext: (e.name || "").split(".").pop() || "mp4",
              vaultKey: e.vaultKey,
              audioVaultKey: e.audioVaultKey || null,
              created: e.finished || e.created || Date.now(),
              folder: e.folder || "General",
              tags: Array.isArray(e.tags) ? e.tags : [],
              verifyStatus: e.verifyStatus || "",
              verifyNote: e.verifyNote || "",
              clip: e.clip || "",
              thumb: e.thumb || "",
              isTemp: !!e.isTemp,
              tempExpiresAt: e.tempExpiresAt || 0,
              tempHours: e.tempHours || 0,
              sha256: e.sha256 || "",
              manifestJson: e.manifestJson || "",
            })));
      ((savedVideos = (await CSDB.listVideos()).filter(
        (e) => e && !e.webOnly && !(jobs[e.id] && jobs[e.id].webOnly),
      )),
        (bookmarksList = CSDB.listBookmarks ? await CSDB.listBookmarks() : []),
        (foldersList = await CSDB.listFolders()),
        await loadBookmarkCategories());
    } catch {}
}
function updateOrgSelectors() {
  const e = $("#clipFolderFilter"),
    t = $("#clipTagFilter");
  if (!e || !t) return;
  const a = clipFolderFilter;
  ((e.innerHTML =
    '<option value="ALL">All folders</option>' +
    foldersList
      .map((e) => `<option value="${esc(e)}">${esc(e)}</option>`)
      .join("")),
    (e.value = foldersList.includes(a) ? a : "ALL"),
    (clipFolderFilter = e.value));
  const s = [
      ...new Set(
        savedVideos.flatMap((e) => (Array.isArray(e.tags) ? e.tags : [])),
      ),
    ].sort(),
    n = clipTagFilter;
  ((t.innerHTML =
    '<option value="ALL">All tags</option>' +
    s.map((e) => `<option value="${esc(e)}">${esc(e)}</option>`).join("")),
    (t.value = s.includes(n) ? n : "ALL"),
    (clipTagFilter = t.value));
  const o = [...new Set(["General", ...foldersList, ...bmCategories])];
  "function" == typeof globalThis.__csRefreshBulkFolderSel &&
    globalThis.__csRefreshBulkFolderSel(o);
}
async function refreshSavedOrg() {
  (await syncDoneJobsToIDB(),
    updateOrgSelectors(),
    renderJobs(),
    renderBookmarksView());
}
async function renderStorageMeter() {
  const e = $("#storageCard"),
    t = $("#storageLabel"),
    a = $("#storageFill");
  if (e && t && a)
    if (privacyOn || decoyMode || hideStorageMeter) e.hidden = !0;
    else {
      e.hidden = !1;
      try {
        if (navigator.storage && navigator.storage.estimate) {
          const e = await navigator.storage.estimate(),
            s = Number(e.usage) || 0,
            n = Number(e.quota) || 65498251264,
            o = (e) =>
              e >= 1e9
                ? (e / 1e9).toFixed(1) + " GB"
                : Math.round(e / 1048576) + " MB",
            r = o(s),
            i = o(n);
          t.textContent = n ? `${r} / ${i} used` : `${r} used`;
          const l = n ? Math.min(100, (s / n) * 100) : 0;
          ((a.style.width =
            !n || s <= 0 || "0 MB" === r
              ? "0%"
              : Math.max(0.5, l).toFixed(2) + "%"),
            (a.style.background = ""),
            l >= 85 &&
              (t.textContent +=
                " · almost full, save clips to PC and delete from vault"));
        } else
          ((t.textContent = "0 MB / 61.0 GB used"),
            (a.style.width = "0%"),
            (a.style.background = ""));
      } catch {
        ((t.textContent = "0 MB / 61.0 GB used"),
          (a.style.width = "0%"),
          (a.style.background = ""));
      }
    }
}
function fmtTempLeft(e) {
  const t = Math.max(0, (+e || 0) - Date.now());
  if (t <= 0) return "Expiring now";
  const a = Math.floor(t / 6e4),
    s = Math.floor(a / 60),
    n = a % 60;
  if (s >= 24) {
    return `${Math.floor(s / 24)}d ${s % 24}h left`;
  }
  return s > 0 ? `${s}h ${n}m left` : `${Math.max(1, n)}m left`;
}
globalThis.__csRefreshBookmarkVault = () => refreshSavedOrg();
let tempCountdownTimer = null;
function ensureTempCountdownTimer() {
  tempCountdownTimer ||
    (tempCountdownTimer = setInterval(() => {
      document.querySelectorAll(".temp-countdown[data-exp]").forEach((e) => {
        const t = +e.dataset.exp || 0;
        t > 0 && (e.textContent = "⏳ " + fmtTempLeft(t));
      });
    }, 3e4));
}
function syncDlMultiBar() {
  const e = $("#dlMultiShareBar");
  e &&
    (privacyOn || decoyMode || !dlSelectedMap.size
      ? (e.hidden = !0)
      : ((e.hidden = !1),
        $("#dlMultiCountLbl") &&
          ($("#dlMultiCountLbl").innerHTML =
            `<b>${dlSelectedMap.size}</b> selected`)));
}
function renderJobs() {
  const e =
      document.activeElement &&
      document.activeElement.closest("#jobs .rename-row"),
    t = Object.values(jobs)
      .filter((e) => e && !e.webOnly)
      .sort((e, t) => t.created - e.created),
    a = t
      .filter((e) => "queued" === e.status)
      .sort(
        (e, t) => (e.queueOrder || e.created) - (t.queueOrder || t.created),
      ),
    s = t.filter((e) => "running" === e.status);
  if (
    (($("#cnt").hidden =
      privacyOn || decoyMode || !(s.length + a.length + scheduledList.length)),
    ($("#cnt").textContent = s.length + a.length + scheduledList.length),
    $("#dlQueueBar") && ($("#dlQueueBar").hidden = privacyOn || decoyMode),
    e)
  )
    return void (pendingJobsRender = !0);
  if (privacyOn)
    return (
      $("#pcSaveLocCard") && ($("#pcSaveLocCard").hidden = !0),
      ($("#dlOrgBar").hidden = !0),
      ($("#storageCard").hidden = !0),
      $("#dlMultiShareBar") && ($("#dlMultiShareBar").hidden = !0),
      void ($("#jobs").innerHTML = "")
    );
  if (decoyMode)
    return (
      $("#pcSaveLocCard") && ($("#pcSaveLocCard").hidden = !0),
      ($("#dlOrgBar").hidden = !0),
      ($("#storageCard").hidden = !0),
      $("#dlMultiShareBar") && ($("#dlMultiShareBar").hidden = !0),
      ($("#cnt").hidden = !0),
      $("#bmCnt") && ($("#bmCnt").hidden = !0),
      void ($("#jobs").innerHTML =
        '<div class="state"><b>No downloads yet</b><p>Videos you download will appear here.</p></div>')
    );
  ($("#pcSaveLocCard") && ($("#pcSaveLocCard").hidden = !1),
    ($("#dlOrgBar").hidden = !1),
    $("#storageCard") && ($("#storageCard").hidden = !!hideStorageMeter),
    paintPcLocUI());
  const n = `<div class="vault-bar">\n    <div><b>${esc(tKey("vaultTitle"))}</b><small>${esc(savePrefs.vault ? tKey("vaultSubOn") : tKey("vaultSubOff"))}</small></div>\n    <label class="switch"><input type="checkbox" id="dlVault" ${savePrefs.vault ? "checked" : ""}><span class="trk" aria-hidden="true"></span></label>\n  </div>`,
    o = scheduledList.length
      ? `<div class="sec"><span>${esc(tKey("scheduledTitle"))} (${scheduledList.length})</span></div>` +
        scheduledList
          .map(
            (e) =>
              `\n    <div class="job"><div class="jn">${esc(e.job.name)}</div>\n      <div class="js"><span>${"idle" === e.mode ? "Waiting for idle PC" : "At " + new Date(e.runAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span><span>${esc(e.job.label || "")}</span></div>\n      <div class="ja"><button class="mini solid" data-a="run-sched" data-id="${e.id}">Run now</button><button class="mini" data-a="rm-sched" data-id="${e.id}">Cancel</button></div>\n    </div>`,
          )
          .join("")
      : "",
    r = (e, t) =>
      renamingJobId === e
        ? `<div class="rename-row"><input type="text" class="rename-inp" data-rid="${esc(e)}" value="${esc(renamingJobDraft)}"><button class="mini solid" data-a="rename-save" data-id="${esc(e)}">Save</button><button class="mini" data-a="rename-cancel" data-id="${esc(e)}">Cancel</button></div>`
        : `<div class="jn">${esc(t)}</div>`,
    i = (e) =>
      `<button class="mini" data-a="rename" data-id="${esc(e)}">${esc(tKey("renameBtn"))}</button>`,
    l = (e) => {
      const t = e.label ? `<span class="bk-q">${esc(e.label)}</span>` : "",
        a = e.clip ? ` · Clip ${esc(e.clip)}` : "",
        s = e.src || "",
        n = /^https?:\/\//i.test(s)
          ? `<a class="jurl" href="${esc(s)}" target="_blank" rel="noopener noreferrer" title="${esc(s)}">${esc(s)}</a>`
          : "",
        o = e.req && ("hls" === e.req.kind || "dash" === e.req.kind),
        l =
          o && !e.isLive && e.done >= 3 && e.total > 0 && e.bytes > 0
            ? Math.round((e.bytes / e.done) * e.total)
            : 0,
        d = e.totalBytes || e.total || (e.req && e.req.size) || 0,
        c = o
          ? e.totalBytes || l || (e.req && e.req.size) || 0
          : d > 0
            ? Math.max(e.bytes || 0, d)
            : 0,
        u = e.bytes
          ? c && "running" === e.status && !e.isLive
            ? `${fmtSize(e.bytes)} / ~${fmtSize(c)}`
            : fmtSize(e.bytes)
          : c
            ? "~" + fmtSize(c)
            : "";
      if ("queued" === e.status) {
        const s =
          e.req && "page" === e.req.kind
            ? "Queued (detects on turn)"
            : tKey("queuedStatus");
        return `<div class="job q-item" draggable="true" data-qid="${esc(e.id)}">${r(e.id, e.name)}${n}\n        <div class="js"><span>${t}${t ? " · " : ""}${esc(s)}${a}</span><span>${esc(u)}</span></div>\n        <div class="ja">\n          ${i(e.id)}\n          <button class="mini" data-a="q-up" data-id="${e.id}">${esc(tKey("moveUp"))}</button>\n          <button class="mini" data-a="q-down" data-id="${e.id}">${esc(tKey("moveDown"))}</button>\n          <button class="mini" data-a="pause" data-id="${e.id}">${esc(tKey("pauseBtn"))}</button>\n          <button class="mini bad" data-a="cancel" data-id="${e.id}">${esc(tKey("cancelBtn"))}</button>\n        </div></div>`;
      }
      if ("running" === e.status) {
        if (e.isLive) {
          const t = fmtDur(e.liveSec || 0),
            a = e.speed ? (e.speed / 1048576).toFixed(1) + " MB/s" : "";
          return `<div class="job">${r(e.id, e.name)}${n}<div class="prog ind"><i></i></div>\n          <div class="js"><span><span class="live-badge">REC</span> · ${t}</span><span>${[u, a].filter(Boolean).join(" · ")}</span></div>\n          <div class="ja">${i(e.id)}<button class="mini rec-live" data-a="stop-live" data-id="${e.id}">${esc(tKey("liveStopBtn"))}</button><button class="mini bad" data-a="cancel" data-id="${e.id}">${esc(tKey("cancelBtn"))}</button></div></div>`;
        }
        const s = e.total
            ? Math.min(100, Math.round((e.done / e.total) * 100))
            : 0,
          o = !!e.resolving || !e.total,
          l = [
            u,
            e.speed ? (e.speed / 1048576).toFixed(1) + " MB/s" : "",
            e.etaSec ? fmtEta(e.etaSec) : "",
          ]
            .filter(Boolean)
            .join(" · "),
          d = e.resolving
            ? e.stage || "Getting resolutions, please wait…"
            : o
              ? e.stage || "Downloading…"
              : s + "%",
          c =
            !e.resolving &&
            e.req &&
            "sub" !== e.req.kind &&
            (!e.direct || e.vaultKey),
          p =
            !(!e.cropRatio || "original" === e.cropRatio) ||
            !!((Number(e.rotateDeg) || 0) % 360 || e.flipH),
          m = [];
        ((e.clip || p || e.processingLocal || "Studio" === e.label) &&
          m.push(
            "Trimming & editing locally on your device — speed depends on your device. Please keep calm, it may take some time, and don't close your browser.",
          ),
          e.burnSubs &&
            (s >= 90 || e.burningSubs) &&
            m.push(
              "Please hold on, burning subtitle is going on, it may take some time.",
            ));
        const h = m
          .map((e) => `<div class="job-stage-note">${esc(e)}</div>`)
          .join("");
        return `<div class="job">${r(e.id, e.name)}${n}<div class="prog ${o ? "ind" : ""}"><i style="width:${o ? "" : s + "%"}"></i></div>\n        <div class="js"><span>${t}${t ? " · " : ""}${esc(d)}${a}</span><span>${esc(l)}</span></div>\n        ${h}\n        <div class="ja">${i(e.id)}${c ? `<button class="mini" data-a="save-partial" data-id="${e.id}" title="Save downloaded portion to watch &amp; pause download">Save video</button>` : ""}<button class="mini" data-a="pause" data-id="${e.id}">${esc(tKey("pauseBtn"))}</button><button class="mini bad" data-a="cancel" data-id="${e.id}">${esc(tKey("cancelBtn"))}</button></div></div>`;
      }
      if (
        "paused" === e.status ||
        "failed" === e.status ||
        "cancelled" === e.status
      ) {
        const a = "paused" === e.status,
          s = "cancelled" === e.status,
          o =
            e.req &&
            !e.isLive &&
            "sub" !== e.req.kind &&
            (!e.direct || e.vaultKey) &&
            (e.bytes > 0 || e.done > 0 || e.vaultKey),
          l =
            e.total > 0 && e.done > 0
              ? Math.min(99, Math.round((e.done / e.total) * 100))
              : c > 0 && e.bytes > 0
                ? Math.min(99, Math.round((e.bytes / c) * 100))
                : 0,
          d = l > 0 ? ` (${l}%)` : "",
          u = a
            ? "Paused" + d
            : s
              ? "Cancelled" + d
              : e.systemCancelled
                ? "Cancelled by system, please retry"
                : "Failed",
          p =
            e.req && !e.isLive
              ? a || s
                ? `<button class="mini solid" data-a="resume" data-id="${e.id}">Resume${d}</button><button class="mini" data-a="retry" data-id="${e.id}">${icon("retry")}${esc(tKey("retryBtn"))}</button>`
                : `<button class="mini solid" data-a="retry" data-id="${e.id}">${icon("retry")}${esc(tKey("retryBtn"))}</button>`
              : "";
        return `<div class="job">${r(e.id, e.name)}${n}<div class="js"><span>${t}${t ? " · " : ""}<span class="${a ? "warn-tx" : "bad"}">${esc(u)}</span></span><span>${fmtWhen(e.finished)}</span></div>\n        ${e.error ? `<div class="jerr">${esc(HLS.explainError(e.error))}</div>` : ""}\n        <div class="ja">${p}${i(e.id)}${o ? `<button class="mini" data-a="save-partial" data-id="${e.id}" title="Save downloaded portion to watch">Save video</button>` : ""}<button class="mini bad" data-a="rm" data-id="${e.id}">${esc(tKey("removeBtn"))}</button></div></div>`;
      }
      const p = "vault" === e.saved && !!e.vaultKey,
        m =
          "verified" === e.verifyStatus
            ? `<span class="ver-ok">${esc(tKey("verifiedBadge"))}</span>`
            : "warn" === e.verifyStatus
              ? `<span class="ver-warn">${esc("no_audio" === e.verifyNote ? tKey("verifyNoAudio") : "duration_mismatch" === e.verifyNote ? tKey("verifyDurMismatch") : e.verifyNote || "")}</span>`
              : "",
        h = e.sha256
          ? `<div class="hash-badge" title="${esc(e.sha256)}">SHA-256: ${esc(e.sha256.slice(0, 16))}…</div>`
          : "",
        g = p
          ? `<label class="dl-sel-row" title="Select"><input type="checkbox" class="dl-sel-chk" data-dl-sel="${esc(e.id)}" ${dlSelectedMap.has(e.id) ? "checked" : ""}><span>Select</span></label>`
          : "";
      return `<div class="job">${r(e.id, e.name)}${n}<div class="js"><span>${t}${t ? " · " : ""}${p ? '<span class="vault-tag">In Extension Vault</span>' : '<span class="ok">Saved</span>'}${m}${a}</span><span>${esc(u)}${u ? " · " : ""}${fmtWhen(e.finished)}</span></div>\n      ${h}\n      <div class="ja">${g}${p ? `<button class="mini solid" data-a="export" data-id="${e.id}">${esc(tKey("saveToPc"))}</button>` : ""}${i(e.id)}${p && e.audioVaultKey ? `` : ""}${e.manifestJson ? `` : ""}<button class="mini" data-a="rm" data-id="${e.id}">${esc(tKey(p ? "deleteBtn" : "removeBtn"))}</button></div></div>`;
    },
    d = clipSearchQuery.trim().toLowerCase(),
    c = savedVideos.filter(
      (e) =>
        !(e.webOnly || (jobs[e.id] && jobs[e.id].webOnly)) &&
        ("ALL" === clipFolderFilter ||
          (e.folder || "General") === clipFolderFilter) &&
        !!(
          "ALL" === clipTagFilter ||
          (Array.isArray(e.tags) && e.tags.includes(clipTagFilter))
        ) &&
        !(d && !(e.name || e.title || "").toLowerCase().includes(d)),
    ),
    u = c.filter((e) => !!(e.isTemp || (jobs[e.id] && jobs[e.id].isTemp))),
    p = c.filter((e) => !(e.isTemp || (jobs[e.id] && jobs[e.id].isTemp)));
  u.length && ensureTempCountdownTimer();
  const m = u.length
      ? `<div class="sec"><span>Temp Auto-Destruct Vault (${u.length})</span></div>` +
        u
          .map((e) => {
            const t = jobs[e.id],
              a =
                e.tempExpiresAt ||
                (t && t.tempExpiresAt) ||
                Date.now() + 1728e5,
              s = e.sha256 || (t && t.sha256) || "",
              n = e.manifestJson || (t && t.manifestJson) || "";
            return `<div class="job temp-vault-card">\n      ${r(e.id, e.name || e.title)}\n      <div class="js">\n        <span><span class="temp-countdown" data-exp="${a}">⏳ ${esc(fmtTempLeft(a))}</span></span>\n        <span>${fmtSize(e.bytes)}${e.bytes ? " · " : ""}${fmtWhen(e.created)}</span>\n      </div>\n      ${s ? `<div class="hash-badge" title="${esc(s)}">SHA-256: ${esc(s.slice(0, 16))}…</div>` : ""}\n      <div class="ja">\n        <label class="dl-sel-row" title="Select"><input type="checkbox" class="dl-sel-chk" data-dl-sel="${esc(e.id)}" ${dlSelectedMap.has(e.id) ? "checked" : ""}><span>Select</span></label>\n        <button class="mini solid" data-a="temp-keep" data-id="${esc(e.id)}">Keep Forever</button>\n        ${i(e.id)}\n        <button class="mini" data-a="sv-export" data-id="${esc(e.id)}">${esc(tKey("saveToPc"))}</button>\n        \n        \n        ${n ? `` : ""}\n        <button class="mini bad" data-a="temp-del" data-id="${esc(e.id)}">Delete Now</button>\n      </div>\n    </div>`;
          })
          .join("")
      : "",
    h =
      (p.length ? `<div class="sec"><span>Saved Videos (${p.length})</span></div>` : "") +
      (p.length
        ? p
            .map((e) => {
              const t = (e.tags || []).join(", "),
                a = foldersList
                  .map(
                    (t) =>
                      `<option value="${esc(t)}" ${t === (e.folder || "General") ? "selected" : ""}>${esc(t)}</option>`,
                  )
                  .join(""),
                s = jobs[e.id],
                n = e.sha256 || (s && s.sha256) || "",
                o = e.manifestJson || (s && s.manifestJson) || "";
              return `<div class="job">\n        ${r(e.id, e.name || e.title)}\n        <div class="js">\n          <span><span class="folder-chip">${esc(e.folder || "General")}</span></span>\n          <span>${fmtSize(e.bytes)}${e.bytes ? " · " : ""}${fmtWhen(e.created)}</span>\n        </div>\n        ${n ? `<div class="hash-badge" title="${esc(n)}">SHA-256: ${esc(n.slice(0, 16))}…</div>` : ""}\n        ${e.tags && e.tags.length ? `<div class="tag-row">${e.tags.map((e) => `<span class="tag-chip">#${esc(e)}</span>`).join("")}</div>` : ""}\n        <div class="sv-move-row">\n          <select data-sv-folder="${esc(e.id)}" aria-label="Move folder">${a}</select>\n          <input type="text" data-sv-tags="${esc(e.id)}" value="${esc(t)}" placeholder="Tags: Work, Reels" style="flex:1;min-width:90px">\n        </div>\n        <div class="ja">\n          <label class="dl-sel-row" title="Select"><input type="checkbox" class="dl-sel-chk" data-dl-sel="${esc(e.id)}" ${dlSelectedMap.has(e.id) ? "checked" : ""}><span>Select</span></label>\n          <button class="mini solid" data-a="sv-export" data-id="${esc(e.id)}">${esc(tKey("saveToPc"))}</button>\n          \n          ${i(e.id)}\n          \n          ${o ? `` : ""}\n          <button class="mini bad" data-a="sv-del" data-id="${esc(e.id)}">${esc(tKey("deleteBtn"))}</button>\n        </div>\n      </div>`;
            })
            .join("")
        : `<p style="font-size:11.5px;color:var(--mute);margin:4px 0">${savedVideos.length ? "" : ""}</p>`),
    g = t.filter(
      (e) =>
        "paused" === e.status ||
        "cancelled" === e.status ||
        "failed" === e.status,
    ),
    f = t.filter(
      (e) => "done" === e.status && !("vault" === e.saved && e.vaultKey),
    ),
    b = (e, t) =>
      t.length
        ? `<div class="sec"><span>${e} (${t.length})</span></div>${t.map(l).join("")}`
        : "",
    v =
      `<div class="sec"><span>${esc(tKey("historyTitle"))} (${historyList.length})</span>${historyList.length ? `<button class="link" data-a="clear-hist" style="padding:0">${esc(tKey("clearHistory"))}</button>` : ""}</div>` +
      (historyList.length
        ? historyList
            .slice(0, 15)
            .map(
              (e) =>
                `<div class="hist-row"><div><b>${esc(e.title)}</b><small>${esc(e.label || e.kind)} · ${fmtSize(e.size)} · ${fmtWhen(e.t)}</small></div></div>`,
            )
            .join("")
        : `<p style="font-size:11.5px;color:var(--mute);margin:4px 0">${esc(tKey("noHistory"))}</p>`);
  if (
    (($("#jobs").innerHTML =
      n +
      o +
      b("Active", s) +
      b("Queue", a) +
      b("Attention", g) +
      m +
      h +
      b("Browser Downloads", f) +
      (g.length + f.length
        ? `<button class="link" data-a="clear">${esc(tKey("clearFinished"))}</button>`
        : "") +
      v),
    syncDlMultiBar(),
    renamingJobId)
  ) {
    const e = $(`#jobs .rename-inp[data-rid="${CSS.escape(renamingJobId)}"]`);
    e && document.activeElement !== e && (e.focus(), e.select());
  }
}
function normalizePastedUrl(e) {
  let t = String(e || "")
    .trim()
    .replace(/^["'`<\s]+|["'`>\s]+$/g, "");
  if (!t) return "";
  const a = /https?:\/\/[^\s"'<>]+/i.exec(t);
  a
    ? (t = a[0])
    : !/^[a-z][a-z0-9+.-]*:\/\//i.test(t) &&
      /^[a-z0-9.-]+\.[a-z]{2,}([:\/?#].*)?$/i.test(t) &&
      (t = "https://" + t);
  try {
    const e = new URL(t);
    return /^https?:$/i.test(e.protocol) ? e.href : "";
  } catch {
    return "";
  }
}
function originReqHeadersFor(e) {
  try {
    const t = new URL(e).origin;
    return { referer: t + "/", origin: t };
  } catch {
    return null;
  }
}
function extractMediaFromPastedHtml(e, t) {
  const a = [],
    s = new Set(),
    n = originReqHeadersFor(t),
    o =
      /<meta[^>]+(?:property=["']og:title["']|name=["']twitter:title["'])[^>]+content=["']([^"']+)["']/i.exec(
        e,
      ) || /<title[^>]*>([^<]+)<\/title>/i.exec(e),
    r = o ? o[1].replace(/\s+/g, " ").trim().slice(0, 120) : "",
    i =
      /<meta[^>]+(?:property=["']og:image["']|name=["']twitter:image["'])[^>]+content=["']([^"']+)["']/i.exec(
        e,
      );
  let l = "";
  if (i)
    try {
      l = new URL(i[1], t).href;
    } catch {}
  const d = (e, o = {}) => {
    if (!e || /^(?:data|blob|javascript):/i.test(e)) return;
    let i = "";
    try {
      i = new URL(e.startsWith("//") ? "https:" + e : e, t).href;
    } catch {
      return;
    }
    if (!/^https?:$/i.test(i) || s.has(i)) return;
    if ("undefined" != typeof BlockedSites && BlockedSites.matchUrl(i)) return;
    if (
      "undefined" != typeof Detect &&
      (Detect.isJunk(i, t) || Detect.isPreview(i, o.hintLabel || ""))
    )
      return;
    const d = ("undefined" != typeof Detect &&
      Detect.classify(i, o.ct || "")) || {
      kind: /\.m3u8(\?|#|$)/i.test(i)
        ? "hls"
        : /\.mpd(\?|#|$)/i.test(i)
          ? "dash"
          : "file",
      ext: "mp4",
      audio: !1,
    };
    (s.add(i),
      a.push({
        url: i,
        kind: o.kind || d.kind,
        ext: o.ext || d.ext || "mp4",
        audio: void 0 !== o.audio ? !!o.audio : !!d.audio,
        size: o.size || 0,
        w: o.w || 0,
        h: o.h || 0,
        hintLabel: o.hintLabel || "",
        title: o.title || r,
        thumb: o.thumb || l,
        docUrl: t,
        reqHeaders: n,
        fromDom: !0,
        fromCluster: !0,
        t: Date.now(),
        manual: !0,
      }));
  };
  if ("function" == typeof kvsParse)
    try {
      for (const a of kvsParse(e.slice(0, 3e6), t) || [])
        d(a.url, {
          kind: "file",
          ext: "mp4",
          hintLabel: a.label || (a.tier ? a.tier + "p" : ""),
        });
    } catch {}
  for (const t of e.matchAll(
    /<meta[^>]+(?:property|name)=["'](?:og:video(?::url|:secure_url)?|twitter:player:stream)["'][^>]+content=["']([^"']+)["']/gi,
  ))
    d(t[1]);
  for (const t of e.matchAll(
    /<(?:video|source)\b[^>]+(?:src|data-src)=["']([^"']+)["']([^>]*)>/gi,
  )) {
    const e =
      /(?:label|title|size|res|data-res|data-quality)=["']([^"']+)["']/i.exec(
        t[0],
      );
    d(t[1], { hintLabel: e ? e[1] : "" });
  }
  const c = e
    .replace(/\\u0026/gi, "&")
    .replace(/\\u002F/gi, "/")
    .replace(/\\x2F/gi, "/")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&");
  for (const e of c.matchAll(/"contentUrl"\s*:\s*"([^"]+)"/gi)) d(e[1]);
  for (const e of c.matchAll(
    /(?:https?:)?\/\/[^\s"'<>\\()]+?\.(?:m3u8|mpd|mp4|webm|m4v|mov|mp3|m4a)(?:\?[^\s"'<>\\()]*)?/gi,
  )) {
    const t = c.slice(Math.max(0, e.index - 120), e.index + 60);
    /(?:preroll|midroll|postroll|ad_?url|ad_?tag|vast|vmap|skip_?ad)/i.test(
      t,
    ) || d(e[0]);
  }
  return a;
}
async function resolvePastedUrl(e) {
  const t = originReqHeadersFor(e);
  await send({
    type: "setProbeReferer",
    pageUrl: e,
    streamUrl: e,
    reqHeaders: t,
  }).catch(() => {});
  const a = "undefined" != typeof Detect ? Detect.classify(e, "") : null;
  let s = "",
    n = "",
    o = 0,
    r = e,
    i = !1;
  for (const t of ["include", "omit"]) {
    const a = new AbortController(),
      l = setTimeout(() => a.abort(), 11e3);
    try {
      const l = await fetch(e, {
        credentials: t,
        cache: "no-store",
        signal: a.signal,
        headers: { Range: "bytes=0-262143" },
      });
      if (!l.ok && (401 === l.status || 403 === l.status)) {
        try {
          l.body?.cancel();
        } catch {}
        continue;
      }
      ((r = l.url || e),
        (s = (l.headers.get("content-type") || "")
          .toLowerCase()
          .split(";")[0]
          .trim()));
      const d = /\/(\d+)\s*$/.exec(l.headers.get("content-range") || "");
      o = (d ? +d[1] : +(l.headers.get("content-length") || 0)) || 0;
      const c =
        !s || /html|xhtml|mpegurl|dash\+xml|xml|json|text\/plain/.test(s);
      if (l.ok && c) n = (await l.text()).slice(0, 25e5);
      else
        try {
          l.body?.cancel();
        } catch {}
      if (l.ok) {
        i = !0;
        break;
      }
    } catch {
    } finally {
      clearTimeout(l);
    }
  }
  if ("undefined" != typeof BlockedSites && r !== e && BlockedSites.matchUrl(r))
    return { blocked: !0, items: [] };
  if (/mpegurl|m3u8/.test(s) || /^\s*#EXTM3U\b/m.test(n))
    return {
      items: [
        {
          url: r,
          kind: "hls",
          ext: "mp4",
          audio: !1,
          size: 0,
          docUrl: r,
          reqHeaders: originReqHeadersFor(r),
          t: Date.now(),
          manual: !0,
        },
      ],
    };
  if (/dash\+xml/.test(s) || /<MPD\b/i.test(n))
    return {
      items: [
        {
          url: r,
          kind: "dash",
          ext: "mp4",
          audio: !1,
          size: 0,
          docUrl: r,
          reqHeaders: originReqHeadersFor(r),
          t: Date.now(),
          manual: !0,
        },
      ],
    };
  const l = [],
    d =
      /text\/html|application\/xhtml/.test(s) ||
      /<(?:!doctype|html|video|source|meta)\b/i.test(n.slice(0, 2e3));
  if (d) {
    if (
      "undefined" != typeof VimeoFix &&
      (VimeoFix.isVimeoUrl(r) ||
        /(?:player\.vimeo\.com\/video\/|vimeo\.com\/\d+|data-vimeo-id|data-config-url|clip_page_config|playerConfig)/i.test(
          n,
        ))
    ) {
      const e = VimeoFix.extractRefsFromHtml(n, r),
        t = (e, t) =>
          send({
            type: "setProbeReferer",
            pageUrl: e || r,
            streamUrl: t || "",
            reqHeaders: originReqHeadersFor(e || r),
          }).catch(() => {});
      for (const a of e.slice(0, 3))
        try {
          const e = await VimeoFix.fetchConfig(a, r, t, { force: !0 }),
            s = e && e.parsed;
          if (!s) continue;
          const n = e.usedReferer || r,
            o = originReqHeadersFor(n);
          for (const e of s.progressive || [])
            l.push({
              url: e.url,
              kind: "file",
              ext: "mp4",
              audio: !1,
              size: e.size || 0,
              w: e.w || 0,
              h: e.h || 0,
              hintLabel: e.label || (e.h ? e.h + "p" : ""),
              thumb: s.thumb || "",
              title: s.title || "",
              dur: s.dur || 0,
              docUrl: n,
              reqHeaders: o,
              fromDom: !0,
              fromCluster: !0,
              t: Date.now(),
              manual: !0,
            });
          for (const e of s.hls || [])
            l.push({
              url: e.url,
              kind: "hls",
              ext: "mp4",
              audio: !1,
              size: 0,
              thumb: s.thumb || "",
              title: s.title || "",
              dur: s.dur || 0,
              drm: !(!e.drm && !s.drm),
              docUrl: n,
              reqHeaders: o,
              fromDom: !0,
              fromCluster: !0,
              t: Date.now(),
              manual: !0,
            });
        } catch {}
    }
    const e = extractMediaFromPastedHtml(n, r);
    for (const t of e) l.some((e) => e.url === t.url) || l.push(t);
    if (l.length) return { items: l };
  }
  const c = ("undefined" != typeof Detect && Detect.classify(r, s)) || a;
  if (!d && c)
    return {
      items: [
        {
          url: r,
          kind: c.kind,
          ext: c.ext || "mp4",
          audio: !!c.audio,
          size: o,
          docUrl: r,
          reqHeaders: originReqHeadersFor(r),
          t: Date.now(),
          manual: !0,
        },
      ],
    };
  if (!d && /^(?:video|audio)\/|application\/(?:octet-stream|ogg)/i.test(s)) {
    const e = s.startsWith("audio/");
    return {
      items: [
        {
          url: r,
          kind: "file",
          ext: e ? "mp3" : "mp4",
          audio: e,
          size: o,
          docUrl: r,
          reqHeaders: originReqHeadersFor(r),
          t: Date.now(),
          manual: !0,
        },
      ],
    };
  }
  const u = await send({
    type: "resolvePastedPage",
    pageUrl: r || e,
    quality: 1080,
    removeAds: !0,
  }).catch(() => null);
  if (u && u.ok && u.best && u.best.url) {
    const t = u.best.docUrl || r || e,
      a = originReqHeadersFor(t),
      s = u.title || "",
      n = [
        {
          url: u.best.url,
          kind: u.best.kind || "hls",
          ext: u.best.ext || "mp4",
          audio: !1,
          size: u.best.size || 0,
          dur: u.best.dur || 0,
          audioUrl: u.best.audioUrl || null,
          dashSegs: u.best.dashSegs || null,
          dashAudioSegs: u.best.dashAudioSegs || null,
          hintLabel: u.best.label || "",
          title: s,
          docUrl: t,
          reqHeaders: a,
          fromDom: !0,
          fromCluster: !0,
          t: Date.now(),
          manual: !0,
        },
      ];
    if (Array.isArray(u.candidates))
      for (const e of u.candidates) {
        if (!e || !e.url || n.some((t) => t.url === e.url)) continue;
        const o = "mp4" === e.kind ? "file" : e.kind || "hls";
        n.push({
          url: e.url,
          kind: o,
          ext: "mp4",
          audio: !1,
          size: e.estBytes || e.size || 0,
          dur: e.dur || 0,
          hintLabel: e.label || (e.videoH ? e.videoH + "p" : ""),
          title: s,
          docUrl: e.docUrl || t,
          reqHeaders: a,
          fromDom: !0,
          fromCluster: !0,
          t: Date.now(),
          manual: !0,
        });
      }
    return { items: n };
  }
  return d || !i
    ? { isHtmlNoMedia: !0, error: (u && u.error) || "", items: [] }
    : {
        items: [
          {
            url: r,
            kind: /\.m3u8(\?|#|$)/i.test(r)
              ? "hls"
              : /\.mpd(\?|#|$)/i.test(r)
                ? "dash"
                : "file",
            ext: /\.(mp3|m4a|aac|ogg|opus|wav|flac)(\?|#|$)/i.test(r)
              ? "mp3"
              : "mp4",
            audio: /\.(mp3|m4a|aac|ogg|opus|wav|flac)(\?|#|$)/i.test(r),
            size: o,
            docUrl: r,
            reqHeaders: originReqHeadersFor(r),
            t: Date.now(),
            manual: !0,
          },
        ],
      };
}
function syncTrimDom(e, t, a, s) {
  if (!e) return;
  const n = e.querySelector(".t-start"),
    o = e.querySelector(".t-end"),
    r = e.querySelector(".r-start"),
    i = e.querySelector(".r-end");
  s
    ? (n && (n.value = fmtDur(a.start)),
      o && (o.value = fmtDur(a.end)),
      r && (r.value = String(Math.round(a.start))),
      i && (i.value = String(Math.round(a.end))))
    : (r && (r.value = String(Math.round(a.start))),
      i && (i.value = String(Math.round(a.end))));
  const l = e.querySelector(".crop-warn-note");
  if (l && t) {
    const e = cardRatioMap.get(t.key) || "original",
      s = a && a.on ? Math.max(0, a.end - a.start) : t.dur || 0;
    l.hidden = !(!t.audio && "9:16" === e && s > 300);
  }
}
function syncSpeedUI(e) {
  speedLimitBps = Math.max(0, +e || 0);
  ["0", "1048576", "2097152", "5242880", "10485760"].includes(
    String(speedLimitBps),
  )
    ? (($("#speedSel").value = String(speedLimitBps)),
      ($("#speedCustomWrap").hidden = !0))
    : (($("#speedSel").value = "custom"),
      ($("#speedCustomWrap").hidden = !1),
      ($("#speedCustom").value = (speedLimitBps / 1048576).toFixed(1)));
}
function fileToResizedLogoDataUrl(e, t = 320) {
  return new Promise((a, s) => {
    if (!e) return s(new Error("No file"));
    const n = URL.createObjectURL(e),
      o = new Image();
    ((o.onload = () => {
      try {
        const e = o.naturalWidth || 128,
          s = o.naturalHeight || 128,
          n = Math.min(1, t / Math.max(e, s)),
          r = Math.max(16, Math.round(e * n)),
          i = Math.max(16, Math.round(s * n)),
          l = document.createElement("canvas");
        ((l.width = r), (l.height = i));
        l.getContext("2d").drawImage(o, 0, 0, r, i);
        let d = l.toDataURL("image/png");
        (d.length > 32e4 && (d = l.toDataURL("image/webp", 0.85)), a(d));
      } catch (e) {
        s(e);
      } finally {
        try {
          URL.revokeObjectURL(n);
        } catch {}
      }
    }),
      (o.onerror = () => {
        try {
          URL.revokeObjectURL(n);
        } catch {}
        s(new Error("Invalid image"));
      }),
      (o.src = n));
  });
}
function syncAutoCatAndWmSettingsUI(e) {
  if (!e) return;
  ($("#setAutoCategorize") &&
    ($("#setAutoCategorize").checked = !!e.autoCategorize),
    $("#setAutoCatMode") &&
      ($("#setAutoCatMode").value = e.autoCatMode || "platform"),
    $("#setAutoTag") && ($("#setAutoTag").checked = !1 !== e.autoTag));
  const t = e.watermarkPrefs || SavePrefs.DEFAULT_WATERMARK;
  ($("#setWmEnabled") && ($("#setWmEnabled").checked = !!t.enabled),
    $("#setWmText") &&
      document.activeElement !== $("#setWmText") &&
      ($("#setWmText").value = t.text || ""),
    $("#setWmPos") && ($("#setWmPos").value = t.pos || "br"),
    $("#setWmSize") && ($("#setWmSize").value = t.size || "md"));
  const a = Math.round(100 * (Number.isFinite(+t.opacity) ? +t.opacity : 0.85));
  ($("#setWmOpacity") && ($("#setWmOpacity").value = String(a)),
    $("#setWmOpacityVal") && ($("#setWmOpacityVal").textContent = a + "%"),
    $("#setWmLogoPrev") &&
      (t.logoDataUrl
        ? (($("#setWmLogoPrev").src = t.logoDataUrl),
          ($("#setWmLogoPrev").hidden = !1))
        : (($("#setWmLogoPrev").hidden = !0),
          $("#setWmLogoPrev").removeAttribute("src"))),
    $("#setWmClearLogo") && ($("#setWmClearLogo").hidden = !t.logoDataUrl));
}
async function patchDefaultWatermark(e) {
  const t =
    (savePrefs && savePrefs.watermarkPrefs) || SavePrefs.DEFAULT_WATERMARK;
  ((savePrefs = await SavePrefs.set({ watermarkPrefs: { ...t, ...e } })),
    syncAutoCatAndWmSettingsUI(savePrefs),
    shownEntries.length && render());
}
if (
  (($("#jobs").onchange = async (e) => {
    if (e.target && "dlVault" === e.target.id)
      return (
        (savePrefs = await SavePrefs.set({ vault: e.target.checked })),
        void renderJobs()
      );
    if (e.target && e.target.classList.contains("dl-sel-chk")) {
      const t = e.target.dataset.dlSel;
      if (t) {
        if (e.target.checked) {
          const e = jobs[t],
            a = savedVideos.find((e) => e.id === t),
            s = (a && a.vaultKey) || (e && e.vaultKey) || "",
            n = (a && (a.name || a.title)) || (e && e.name) || "video.mp4";
          s &&
            dlSelectedMap.set(t, {
              id: t,
              vaultKey: s,
              filename: n,
              bytes: (a && a.bytes) || (e && e.bytes) || 0,
            });
        } else dlSelectedMap.delete(t);
        (syncDlMultiBar(),
          document
            .querySelectorAll(
              `#jobs .dl-sel-chk[data-dl-sel="${CSS.escape(t)}"]`,
            )
            .forEach((e) => {
              e.checked = dlSelectedMap.has(t);
            }));
      }
      return;
    }
    return e.target && e.target.dataset.svFolder
      ? (await CSDB.updateVideo(e.target.dataset.svFolder, {
          folder: e.target.value,
        }),
        (savedVideos = await CSDB.listVideos()),
        updateOrgSelectors(),
        void renderJobs())
      : e.target && e.target.dataset.svTags
        ? (await CSDB.updateVideo(e.target.dataset.svTags, {
            tags: e.target.value,
          }),
          (savedVideos = await CSDB.listVideos()),
          updateOrgSelectors(),
          void renderJobs())
        : e.target && e.target.dataset.bmFolder && CSDB.updateBookmark
          ? (await CSDB.updateBookmark(e.target.dataset.bmFolder, {
              folder: e.target.value,
            }),
            (bookmarksList = await CSDB.listBookmarks()),
            updateOrgSelectors(),
            void renderJobs())
          : void (
              e.target &&
              e.target.dataset.bmTags &&
              CSDB.updateBookmark &&
              (await CSDB.updateBookmark(e.target.dataset.bmTags, {
                tags: e.target.value,
              }),
              (bookmarksList = await CSDB.listBookmarks()),
              updateOrgSelectors(),
              renderJobs())
            );
  }),
  ($("#clipSearchInp").oninput = (e) => {
    ((clipSearchQuery = e.target.value || ""), renderJobs());
  }),
  ($("#clipFolderFilter").onchange = (e) => {
    ((clipFolderFilter = e.target.value || "ALL"), renderJobs());
  }),
  ($("#clipTagFilter").onchange = (e) => {
    ((clipTagFilter = e.target.value || "ALL"), renderJobs());
  }),
  $("#autoSortVaultBtn") &&
    ($("#autoSortVaultBtn").onclick = async () => {
      if (
        !savedVideos.length ||
        "undefined" == typeof Detect ||
        !Detect.categorizeMedia
      )
        return void showToast("No saved Vault videos to sort.");
      let e = 0;
      const t = savePrefs.autoCatMode || "platform";
      for (const a of savedVideos) {
        const s = jobs[a.id],
          n =
            (s && s.catMeta) ||
            Detect.categorizeMedia({
              title: a.title || a.name || "",
              pageUrl: (s && s.src) || a.src || "",
              url: (s && s.req && s.req.url) || "",
              channel: (s && s.channel) || "",
            }),
          o =
            SavePrefs.computeCategoryPath({ autoCatMode: t }, n) ||
            n.platform ||
            "General",
          r = Array.isArray(a.tags) ? a.tags : [],
          i =
            !1 !== savePrefs.autoTag && Array.isArray(n.suggestedTags)
              ? [...new Set([...r, ...n.suggestedTags])]
              : r;
        (o &&
          "General" !== o &&
          CSDB.addFolder &&
          (await CSDB.addFolder(o).catch(() => {})),
          await CSDB.updateVideo(a.id, {
            folder: o || "General",
            tags: i,
          }).catch(() => {}),
          e++);
      }
      (await refreshSavedOrg(),
        showToast(`Auto-sorted ${e} Vault video${1 === e ? "" : "s"}.`));
    }),
  $("#dlMultiAllBtn") &&
    ($("#dlMultiAllBtn").onclick = () => {
      for (const e of savedVideos)
        e.vaultKey &&
          dlSelectedMap.set(e.id, {
            id: e.id,
            vaultKey: e.vaultKey,
            filename: e.name || e.title || "video.mp4",
            bytes: e.bytes || 0,
          });
      for (const e of Object.values(jobs))
        "done" === e.status &&
          "vault" === e.saved &&
          e.vaultKey &&
          !dlSelectedMap.has(e.id) &&
          dlSelectedMap.set(e.id, {
            id: e.id,
            vaultKey: e.vaultKey,
            filename: e.name || "video.mp4",
            bytes: e.bytes || 0,
          });
      renderJobs();
    }),
  $("#dlMultiClearBtn") &&
    ($("#dlMultiClearBtn").onclick = () => {
      (dlSelectedMap.clear(), renderJobs());
    }),
  $("#dlMultiSavePcBtn") &&
    ($("#dlMultiSavePcBtn").onclick = async () => {
      const e = $("#dlMultiSavePcBtn"),
        t = [...dlSelectedMap.values()].filter((e) => e && e.vaultKey);
      if (!t.length) return;
      const a = e ? e.textContent : "💾 Save to PC";
      e && (e.disabled = !0);
      let s = 0;
      const n = [];
      try {
        for (let a = 0; a < t.length; a++) {
          const o = t[a];
          e && (e.textContent = `Saving ${a + 1}/${t.length}…`);
          const r = await exportVaultFile(
            o.vaultKey,
            o.filename || "video.mp4",
          );
          if (r && r.cancelled) break;
          if (r && r.ok) {
            if ((s++, !1 !== savePrefs.autoRemoveAfterSave && o.id))
              if ((await CSDB.deleteVideo(o.id).catch(() => {}), jobs[o.id]))
                n.push(o.id);
              else
                try {
                  const e = await navigator.storage.getDirectory(),
                    t = await e.getDirectoryHandle("vault", { create: !0 });
                  await t.removeEntry(o.vaultKey);
                } catch {}
            o.id && dlSelectedMap.delete(o.id);
          }
        }
        (n.length && (await send({ type: "removeJobs", ids: n })),
          await refreshSavedOrg(),
          await renderStorageMeter(),
          s > 0 &&
            (showSaveStatus(
              `Saved ${s} selected video${1 === s ? "" : "s"} to PC.`,
            ),
            showToast(`Saved ${s} video${1 === s ? "" : "s"} to PC.`)));
      } finally {
        e && ((e.disabled = !1), (e.textContent = a));
      }
    }),
  $("#dlMultiShareBtn") &&
    ($("#dlMultiShareBtn").onclick = () => {
      const e = [...dlSelectedMap.values()];
      e.length &&
        (1 === e.length
          ? openSendToPhone(e[0])
          : "function" == typeof openMultiWebRtcShare &&
            openMultiWebRtcShare(e));
    }),
  ($("#newFolderBtn").onclick = () => {
    (($("#newFolderBox").hidden = !$("#newFolderBox").hidden),
      $("#newFolderBox").hidden || $("#newFolderInp").focus());
  }),
  ($("#newFolderSave").onclick = async () => {
    const e = ($("#newFolderInp").value || "").trim();
    e &&
      (await CSDB.addFolder(e),
      (foldersList = await CSDB.listFolders()),
      ($("#newFolderInp").value = ""),
      ($("#newFolderBox").hidden = !0),
      updateOrgSelectors(),
      render(),
      renderJobs());
  }),
  $("#jobs").addEventListener("dragstart", (e) => {
    const t = e.target.closest(".q-item[data-qid]");
    t &&
      ((dragSrcId = t.dataset.qid),
      e.dataTransfer && (e.dataTransfer.effectAllowed = "move"));
  }),
  $("#jobs").addEventListener("dragover", (e) => {
    const t = e.target.closest(".q-item[data-qid]");
    t &&
      dragSrcId &&
      t.dataset.qid !== dragSrcId &&
      (e.preventDefault(), t.classList.add("drag-over"));
  }),
  $("#jobs").addEventListener("dragleave", (e) => {
    const t = e.target.closest(".q-item[data-qid]");
    t && t.classList.remove("drag-over");
  }),
  $("#jobs").addEventListener("drop", async (e) => {
    const t = e.target.closest(".q-item[data-qid]");
    if (!t || !dragSrcId) return;
    (e.preventDefault(), t.classList.remove("drag-over"));
    const a = t.dataset.qid;
    if (a === dragSrcId) return;
    const s = [...document.querySelectorAll("#jobs .q-item[data-qid]")].map(
        (e) => e.dataset.qid,
      ),
      n = s.indexOf(dragSrcId),
      o = s.indexOf(a);
    (n >= 0 &&
      o >= 0 &&
      (s.splice(n, 1),
      s.splice(o, 0, dragSrcId),
      await send({ type: "reorderQueue", order: s })),
      (dragSrcId = null));
  }),
  $("#jobs").addEventListener("dragend", () => {
    ((dragSrcId = null),
      document
        .querySelectorAll(".q-item.drag-over")
        .forEach((e) => e.classList.remove("drag-over")));
  }),
  $("#jobs").addEventListener("input", (e) => {
    e.target &&
      e.target.classList.contains("rename-inp") &&
      (renamingJobDraft = e.target.value);
  }),
  $("#jobs").addEventListener("keydown", (e) => {
    if (e.target && e.target.classList.contains("rename-inp"))
      if ("Enter" === e.key) {
        e.preventDefault();
        const t = e.target
          .closest(".rename-row")
          ?.querySelector('[data-a="rename-save"]');
        t && t.click();
      } else
        "Escape" === e.key &&
          (e.preventDefault(),
          (renamingJobId = null),
          (renamingJobDraft = ""),
          (pendingJobsRender = !1),
          renderJobs());
  }),
  ($("#jobs").onclick = async (e) => {
    const t = e.target.closest("[data-a]");
    if (!t) return;
    const a = t.dataset.a,
      s = t.dataset.id,
      n = jobs[s];
    if ("rename" === a) {
      const e = savedVideos.find((e) => e.id === s),
        t = (n && n.name) || (e && (e.name || e.title)) || "";
      return ((renamingJobId = s), (renamingJobDraft = t), void renderJobs());
    }
    if ("rename-cancel" === a)
      return (
        (renamingJobId = null),
        (renamingJobDraft = ""),
        (pendingJobsRender = !1),
        void renderJobs()
      );
    if ("rename-save" === a) {
      const e = $(`#jobs .rename-inp[data-rid="${CSS.escape(s)}"]`),
        t = (e ? e.value : renamingJobDraft).trim();
      if (
        ((renamingJobId = null),
        (renamingJobDraft = ""),
        (pendingJobsRender = !1),
        t)
      ) {
        if (n) await send({ type: "renameJob", id: s, name: t });
        else if ("undefined" != typeof CSDB && CSDB.updateVideo) {
          const e = SavePrefs.cleanFile(t).replace(/\.[^.]+$/, "") + ".mp4";
          await CSDB.updateVideo(s, { name: e, title: e }).catch(() => {});
        }
        (await refreshSavedOrg(), showToast("Renamed download."));
      } else renderJobs();
      return;
    }
    if ("export" === a && n && n.vaultKey) {
      t.disabled = !0;
      try {
        const e = n.name || n.title || "video.mp4",
          t = await exportVaultFile(n.vaultKey, e);
        t &&
          t.ok &&
          !1 !== savePrefs.autoRemoveAfterSave &&
          (await CSDB.deleteVideo(s).catch(() => {}),
          await send({ type: "removeJobs", ids: [s] }),
          await refreshSavedOrg(),
          await renderStorageMeter(),
          showSaveStatus(
            `Saved "${e}" to PC & removed Vault copy to free space.`,
          ));
      } finally {
        t.disabled = !1;
      }
    } else if ("sv-export" === a) {
      const e = savedVideos.find((e) => e.id === s);
      if (e && e.vaultKey) {
        t.disabled = !0;
        try {
          const t = e.name || e.title || "video.mp4",
            a = await exportVaultFile(e.vaultKey, t);
          if (a && a.ok && !1 !== savePrefs.autoRemoveAfterSave) {
            if ((await CSDB.deleteVideo(s).catch(() => {}), jobs[s]))
              await send({ type: "removeJobs", ids: [s] });
            else
              try {
                const t = await navigator.storage.getDirectory(),
                  a = await t.getDirectoryHandle("vault", { create: !0 });
                await a.removeEntry(e.vaultKey);
              } catch {}
            (await refreshSavedOrg(),
              await renderStorageMeter(),
              showSaveStatus(
                `Saved "${t}" to PC & removed Vault copy to free space.`,
              ));
          }
        } finally {
          t.disabled = !1;
        }
      }
    } else if ("sv-del" === a) {
      const e = savedVideos.find((e) => e.id === s);
      if ((await CSDB.deleteVideo(s), jobs[s]))
        await send({ type: "removeJobs", ids: [s] });
      else if (e && e.vaultKey)
        try {
          const t = await navigator.storage.getDirectory(),
            a = await t.getDirectoryHandle("vault", { create: !0 });
          await a.removeEntry(e.vaultKey);
        } catch {}
      (await refreshSavedOrg(), await renderStorageMeter());
    } else if ("send-phone" === a) {
      const e = n ? null : savedVideos.find((e) => e.id === s),
        t = n || e;
      t &&
        openSendToPhone({
          id: t.id,
          bulk: !1,
          filename: t.name || t.title || "video.mp4",
          filePath: t.diskPath || "",
          vaultKey:
            !t.vaultKey || ("vault" !== t.saved && n) ? null : t.vaultKey,
          src: t.src || (t.req && t.req.url) || "",
          bytes: t.bytes || t.total || 0,
        });
    } else if ("studio" === a && n && n.vaultKey)
      "function" == typeof openVideoStudio &&
        openVideoStudio({
          kind: "vault",
          id: n.id,
          vaultKey: n.vaultKey,
          name: n.name || "video.mp4",
        });
    else if ("sv-studio" === a) {
      const e = savedVideos.find((e) => e.id === s);
      e &&
        e.vaultKey &&
        "function" == typeof openVideoStudio &&
        openVideoStudio({
          kind: "vault",
          id: e.id,
          vaultKey: e.vaultKey,
          name: e.name || e.title || "video.mp4",
        });
    } else if ("sv-send-phone" === a) {
      const e = savedVideos.find((e) => e.id === s);
      e &&
        openSendToPhone({
          id: e.id,
          bulk: !1,
          filename: e.name || e.title || "video.mp4",
          filePath: "",
          vaultKey: e.vaultKey || null,
          src: e.src || "",
          bytes: e.bytes || 0,
        });
    } else if ("temp-keep" === a)
      (await send({ type: "keepTempForever", id: s }),
        "undefined" != typeof CSDB &&
          CSDB.updateVideo &&
          (await CSDB.updateVideo(s, {
            isTemp: !1,
            tempExpiresAt: 0,
            tempHours: 0,
          }).catch(() => {})),
        await refreshSavedOrg(),
        showToast("Moved video to Permanent Vault."));
    else if ("temp-del" === a) {
      const e = savedVideos.find((e) => e.id === s);
      if (
        (await send({ type: "deleteTempVideoNow", id: s }),
        await CSDB.deleteVideo(s).catch(() => {}),
        e && e.vaultKey)
      )
        try {
          const t = await navigator.storage.getDirectory(),
            a = await t.getDirectoryHandle("vault", { create: !0 });
          await a.removeEntry(e.vaultKey);
        } catch {}
      (await refreshSavedOrg(),
        await renderStorageMeter(),
        showToast("Temp video deleted."));
    } else if ("dl-manifest" === a || "sv-manifest" === a) {
      const e = savedVideos.find((e) => e.id === s),
        t = "dl-manifest" === a ? n || e : e || n,
        o =
          (t && t.manifestJson) ||
          (n && n.manifestJson) ||
          (e && e.manifestJson) ||
          "";
      if (o) {
        const e = new Blob([o], { type: "application/json" }),
          a = URL.createObjectURL(e),
          s =
            SavePrefs.cleanFile(
              ((t && (t.name || t.title)) || "video").replace(/\.[^.]+$/, ""),
            ) + ".evidence.json";
        await registerBlobDownload(a, s);
        const n = document.createElement("a");
        ((n.href = a),
          (n.download = s),
          document.body.appendChild(n),
          n.click(),
          n.remove(),
          setTimeout(() => URL.revokeObjectURL(a), 4e3),
          showToast("Downloaded SHA-256 evidence manifest."));
      }
    } else if ("bm-open" === a) {
      const e = bookmarksList.find((e) => e.id === s);
      e &&
        /^https?:\/\//i.test(e.pageUrl || e.url || "") &&
        chrome.tabs.create({ url: e.pageUrl || e.url }).catch(() => {});
    } else if ("bm-del" === a)
      (CSDB.deleteBookmark && (await CSDB.deleteBookmark(s)),
        await refreshSavedOrg());
    else if ("export-aud" === a && n && n.audioVaultKey) {
      t.disabled = !0;
      try {
        await exportVaultFile(
          n.audioVaultKey,
          n.name.replace(/\.[^.]+$/, "") + " (audio).m4a",
        );
      } finally {
        t.disabled = !1;
      }
    } else if ("stop-live" === a)
      ((t.disabled = !0),
        (t.textContent = "Finalizing…"),
        await send({ type: "stopLiveJob", id: s }));
    else if ("save-partial" === a && n) {
      t.disabled = !0;
      try {
        let e = await send({ type: "savePartialJob", id: s, force: !1 });
        if (e && e.needConfirm) {
          (await askModalConfirm({
            title: "Partial video may not be playable",
            message:
              e.reason ||
              "This downloaded portion may be unsupported or missing playback metadata and may not be playable if saved now. Save anyway?",
            confirmText: "Save anyway",
            cancelText: "running" === n.status ? "Keep downloading" : "Cancel",
            danger: !0,
          })) && (e = await send({ type: "savePartialJob", id: s, force: !0 }));
        }
        e && e.ok
          ? showToast(
              "Saved video (" +
                (fmtSize(e.bytes || 0) || "ready") +
                "), download paused. Resume anytime.",
            )
          : e &&
            !e.needConfirm &&
            e.error &&
            (showSaveStatus(e.error, !0), showToast(e.error));
      } finally {
        t.disabled = !1;
      }
    } else if ("pause" === a)
      ((t.disabled = !0), await send({ type: "pauseJob", id: s }));
    else if ("q-up" === a)
      await send({ type: "reorderQueue", id: s, dir: "up" });
    else if ("q-down" === a)
      await send({ type: "reorderQueue", id: s, dir: "down" });
    else if ("cancel" === a)
      ((t.disabled = !0), await send({ type: "cancelJob", id: s }));
    else if ("rm" === a)
      (await CSDB.deleteVideo(s).catch(() => {}),
        await send({ type: "removeJobs", ids: [s] }),
        await refreshSavedOrg(),
        await renderStorageMeter());
    else if ("clear" === a)
      await send({
        type: "removeJobs",
        ids: Object.keys(jobs).filter(
          (e) => jobs[e] && !jobs[e].webOnly && "running" !== jobs[e].status,
        ),
      });
    else if ("run-sched" === a) await send({ type: "runScheduledNow", id: s });
    else if ("rm-sched" === a) await send({ type: "cancelScheduled", id: s });
    else if ("clear-hist" === a)
      ((historyList = []),
        await chrome.storage.local.set({ download_history: [] }),
        renderJobs());
    else if ("resume" === a && n && n.req) {
      t.disabled = !0;
      const e = await send({ type: "resumeJob", id: s });
      (e && e.ok) || (t.disabled = !1);
    } else if ("retry" === a && n && n.req) {
      t.disabled = !0;
      const e =
          n.src || (tab && /^https?:\/\//i.test(tab.url || "") ? tab.url : ""),
        a = await send({
          type: "startJob",
          tabId: tab ? tab.id : -1,
          srcUrl: e,
          scheduleMode: "now",
          job: {
            ...n.req,
            id: "j" + Date.now(),
            resumeId: "",
            vaultKey: null,
            conc: queueConcurrency,
          },
        });
      a && a.ok
        ? await send({ type: "removeJobs", ids: [s] })
        : (t.disabled = !1);
    }
  }),
  ($("#pasteUrlBtn").onclick = () => {
    (($("#pasteUrlBox").hidden = !$("#pasteUrlBox").hidden),
      $("#pasteUrlBox").hidden || $("#pasteUrlInp").focus());
  }),
  $("#scanPasteUrlBtn") &&
    ($("#scanPasteUrlBtn").onclick = () => {
      (($("#pasteUrlBox").hidden = !1), $("#pasteUrlInp").focus());
    }),
  $("#scanSiteBtn") &&
    ($("#scanSiteBtn").onclick = async () => {
      if (!tab || !Number.isInteger(tab.id)) return;
      const e = $("#scanSiteBtn"),
        t = !(!$("#scanRememberChk") || !$("#scanRememberChk").checked);
      e.disabled = !0;
      try {
        const e = await send({
          type: "scanCurrentSite",
          tabId: tab.id,
          remember: t,
        });
        if (e && e.blocked) return ((pageBlocked = !0), void showBlocked());
        if (!e || !e.ok)
          return void showToast((e && e.error) || "Could not scan this page.");
        (t &&
          showToast(`Remembered ${e.host || hostOf(tab.url)} for auto-detect.`),
          (lastSig = ""),
          await scan(!0, !1));
      } finally {
        e.disabled = !1;
      }
    }),
  $("#siteRememberToggle") &&
    ($("#siteRememberToggle").onchange = async (e) => {
      if (!tab || !/^https?:\/\//i.test(tab.url || "")) return;
      const t = !!e.target.checked,
        a = await send({
          type: "setSiteRemembered",
          tabId: tab.id,
          url: tab.url,
          remember: t,
          keepCurrentTab: !0,
        });
      if (a && a.blocked)
        return (
          (e.target.checked = !1),
          (pageBlocked = !0),
          void showBlocked()
        );
      ($("#siteBarBadge") &&
        (($("#siteBarBadge").textContent = tKey(
          t ? "autoDetectOn" : "scannedOnceBadge",
        )),
        $("#siteBarBadge").classList.toggle("on", t)),
        renderRememberedSites().catch(() => {}),
        showToast(
          t
            ? `Snagly will auto-detect videos on ${hostOf(tab.url)}.`
            : `Removed ${hostOf(tab.url)} from remembered sites (still active for this visit).`,
        ));
    }),
  $("#remSitesList") &&
    ($("#remSitesList").onclick = async (e) => {
      const t = e.target.closest("[data-rem-origin]");
      if (!t) return;
      const a = t.dataset.remOrigin;
      if (
        ((t.disabled = !0),
        await send({
          type: "setSiteRemembered",
          origin: a,
          remember: !1,
          keepCurrentTab: !1,
        }),
        await renderRememberedSites(),
        tab && tab.url)
      ) {
        let e = "";
        try {
          e = new URL(tab.url).origin;
        } catch {}
        e === a && ((lastSig = ""), scan(!0));
      }
      showToast("Removed site from auto-detect list.");
    }),
  $("#remSitesClearBtn") &&
    ($("#remSitesClearBtn").onclick = async () => {
      (await send({ type: "clearRememberedSites" }),
        await renderRememberedSites(),
        tab && ((lastSig = ""), scan(!0)),
        showToast("Cleared all remembered auto-detect sites."));
    }),
  $("#pasteUrlInp") &&
    $("#pasteUrlInp").addEventListener("keydown", (e) => {
      "Enter" === e.key && (e.preventDefault(), $("#pasteUrlGo").click());
    }),
  ($("#pasteUrlGo").onclick = async () => {
    const e = $("#pasteUrlGo"),
      t = $("#pasteUrlInp"),
      a = normalizePastedUrl(t ? t.value : "");
    if (!a)
      return (
        showToast("Enter a valid video, playlist (.m3u8/.mpd), or page URL."),
        void (t && t.focus())
      );
    if ("undefined" != typeof BlockedSites && BlockedSites.matchUrl(a))
      return (
        t && (t.value = ""),
        ($("#pasteUrlBox").hidden = !0),
        void showToast("Downloads are disabled on this streaming service.")
      );
    const s = e.textContent;
    ((e.disabled = !0), (e.textContent = "Detecting…"));
    try {
      const e = await resolvePastedUrl(a);
      if (e.blocked)
        return (
          t && (t.value = ""),
          ($("#pasteUrlBox").hidden = !0),
          void showToast("Downloads are disabled on this streaming service.")
        );
      if (e.isHtmlNoMedia || !e.items.length)
        return (
          showToast(
            e.error ||
              "No playable video found at that URL. Try a direct .mp4, .m3u8, or .mpd link.",
          ),
          void (t && t.focus())
        );
      for (const t of e.items) {
        const e = manualUrls.findIndex((e) => e.url === t.url);
        (e >= 0 && manualUrls.splice(e, 1), manualUrls.unshift(t));
      }
      (e.items.every((e) => e.audio) &&
        "video" === vidTypeFilter &&
        ((vidTypeFilter = "all"),
        $("#vidTypeSel") && ($("#vidTypeSel").value = "all")),
        t && (t.value = ""),
        ($("#pasteUrlBox").hidden = !0),
        (lastSig = ""),
        await scan(!0, !1),
        entries.length ||
          (($("#pasteUrlBox").hidden = !1),
          t && (t.value = a),
          showToast(
            "Could not load video from that URL. Check the link and try again.",
          )));
    } finally {
      ((e.disabled = !1), (e.textContent = s || tKey("pasteUrlGo")));
    }
  }),
  $("#vidSearchInp") &&
    ($("#vidSearchInp").oninput = (e) => {
      ((vidSearch = e.target.value || ""), render());
    }),
  $("#vidTypeSel") &&
    (($("#vidTypeSel").value = vidTypeFilter),
    ($("#vidTypeSel").onchange = (e) => {
      ((vidTypeFilter = e.target.value || "video"), render());
    })),
  $("#vidSortSel") &&
    ($("#vidSortSel").onchange = (e) => {
      ((vidSort = e.target.value || "best"), render());
    }),
  ($("#list").onclick = async (e) => {
    const t = e.target.closest("[data-rename-btn]");
    if (t) {
      const e = t.closest(".vinfo")?.querySelector(".vname-inp");
      return void (e && (e.focus(), e.select()));
    }
    const a = e.target.closest("[data-qall]");
    if (a) {
      const e = shownEntries[+a.dataset.qall];
      return void (e && (expandedQ.add(e.key), render()));
    }
    const s = e.target.closest(".cd-tab[data-cdtab]");
    if (s) {
      const e = shownEntries[+s.dataset.i];
      return void (
        e && (cardTabMap.set(e.key, s.dataset.cdtab || "trim"), render())
      );
    }
    const n = e.target.closest(".ratio-seg button[data-ratio]");
    if (n) {
      const e = shownEntries[+n.dataset.i];
      return void (
        e &&
        (cardRatioMap.set(e.key, n.dataset.ratio || "original"),
        cardTabMap.set(e.key, "trim"),
        render())
      );
    }
    const o = e.target.closest("[data-rot]");
    if (o) {
      const e = shownEntries[+o.dataset.rot];
      if (e) {
        const t = ((cardRotateMap.get(e.key) || 0) + 90) % 360;
        (t ? cardRotateMap.set(e.key, t) : cardRotateMap.delete(e.key),
          render());
      }
      return;
    }
    const r = e.target.closest("[data-flip]");
    if (r) {
      const e = shownEntries[+r.dataset.flip];
      return void (
        e &&
        (cardFlipSet.has(e.key)
          ? cardFlipSet.delete(e.key)
          : cardFlipSet.add(e.key),
        render())
      );
    }
    const i = e.target.closest("[data-split30]");
    if (i) {
      const e = shownEntries[+i.dataset.split30];
      return void (
        e &&
        (cardSplitSet.has(e.key)
          ? cardSplitSet.delete(e.key)
          : cardSplitSet.add(e.key),
        render())
      );
    }
    const l = e.target.closest("[data-trim]");
    if (l) {
      const e = shownEntries[+l.dataset.trim];
      if (e) {
        const t = getTrim(e);
        ((t.on = !t.on), cardTabMap.set(e.key, "trim"), render());
      }
      return;
    }
    const d = e.target.closest("[data-audio]");
    if (d) {
      const e = shownEntries[+d.dataset.audio];
      if (e) {
        const t = Array.isArray(e.q) ? e.q : [];
        onDownload(
          e,
          t.find(
            (e) =>
              e && (e.audioUrl || (e.dashAudioSegs && e.dashAudioSegs.length)),
          ) || (t.length ? t[t.length - 1] : null),
          d.closest(".vcard"),
          d,
          { audioOnly: !0 },
        );
      }
      return;
    }
    const c = e.target.closest("[data-sched]");
    if (c) {
      const e = shownEntries[+c.dataset.sched];
      if (e) {
        const t = null != c.dataset.k ? +c.dataset.k : 0;
        onDownload(
          e,
          (e.q && (e.q[t] || e.q[0])) || null,
          c.closest(".vcard"),
          c,
          { forceSchedule: !0 },
        );
      }
      return;
    }
    const u = e.target.closest("[data-vault]");
    if (u) {
      const e = shownEntries[+u.dataset.vault];
      return void (
        e &&
        onDownload(e, e.q && e.q[0], u.closest(".vcard"), u, { forceVault: !0 })
      );
    }
    const p = e.target.closest("[data-go-subs]");
    if (p) {
      const e = shownEntries[+p.dataset.goSubs];
      return void (e && (cardTabMap.set(e.key, "subs"), render()));
    }
    const m = e.target.closest("[data-subprev]");
    if (m) {
      const e = shownEntries[+m.dataset.subprev];
      if (!e || !e.subs) return;
      const t = m.closest(".vcard"),
        { sub: a, resLang: s, transTo: n } = cardSubSel(e, t),
        o = subClipRange(e, t),
        r = subPreviewSig(a, n, o),
        i = subPreviewMap.get(e.key);
      return i && i.sig === r
        ? (subPreviewMap.delete(e.key), void render())
        : void (await runSubPreview(e.key, a, s, n, o, r));
    }
    if (e.target.closest("[data-psubprev]")) {
      const e = $("#pageSubSel"),
        t = e ? +e.value || 0 : pageSubSelIdx,
        a = pageSubtitles[t] || pageSubtitles[0];
      if (!a) return;
      const s = $("#pageSubTransSel"),
        n = s ? s.value || "" : pageSubTransLang || "",
        o = subPreviewSig(a, n, null),
        r = subPreviewMap.get("__page");
      if (r && r.sig === o) {
        subPreviewMap.delete("__page");
        const e = $("#pagePreviewBox");
        return void (e && (e.innerHTML = ""));
      }
      return void (await runSubPreview(
        "__page",
        a,
        resolveSubDisplay(a, t),
        n,
        null,
        o,
      ));
    }
    const h = e.target.closest("[data-subdl]");
    if (h) {
      if (!takeDlCooldown(h, 500)) return;
      const e = +h.dataset.subdl,
        t = shownEntries[e];
      if (!t || !t.subs) return;
      const a = async () => {
        const e = h.closest(".vcard"),
          a = e && e.querySelector(".sub-sel"),
          s = a ? +a.value || 0 : (subSelMap.get(t.key) ?? 0),
          n = t.subs[s] || t.subs[0];
        if (!n) return;
        const o = resolveSubDisplay(n, s),
          r = e && e.querySelector(".sub-trans-sel"),
          i = savePrefs.autoTranslateSubs
            ? savePrefs.nativeSubLang || "en"
            : "",
          l = r
            ? r.value || ""
            : subTransLang.has(t.key)
              ? subTransLang.get(t.key)
              : i,
          d = l || o.label || o.code || "sub",
          c = subClipRange(t, e),
          u = c
            ? ` [${fmtDur(c.start).replace(/:/g, "m")}s-${fmtDur(c.end).replace(/:/g, "m")}s]`
            : "",
          p = SavePrefs.cleanFile(getEditedName(t) + u + "." + d);
        (await send({
          type: "startJob",
          tabId: tab ? tab.id : -1,
          srcUrl: (tab && tab.url) || "",
          scheduleMode: "now",
          job: {
            id: "j" + Date.now(),
            kind: "sub",
            ext: "srt",
            subFmt: "srt",
            toSrt: !0,
            translateSubTo: l,
            embedSubLang: o.code || "",
            url: n.url,
            docUrl: (tab && tab.url) || "",
            title: p,
            name: p + ".srt",
            fallbackName: p + ".srt",
            clip: c,
            label: l ? "SRT → " + l.toUpperCase() : "SRT",
          },
        }),
          setDlSubView("downloads"),
          show("vDl"));
      };
      try {
        await a();
      } catch (e) {
        const t = h.closest(".vcard")?.querySelector(".err");
        t && (t.textContent = HLS.explainError(e && e.message ? e.message : e));
      }
      return;
    }
    const g = e.target.closest("[data-psubdl]");
    if (g) {
      if (!pageSubtitles.length || !takeDlCooldown(g, 500)) return;
      const e = async () => {
        const e = $("#pageSubSel"),
          t = e ? +e.value || 0 : pageSubSelIdx,
          a = pageSubtitles[t] || pageSubtitles[0];
        if (!a || !a.url) return;
        const s = resolveSubDisplay(a, t),
          n = $("#pageSubTransSel"),
          o =
            pageSubTransLang ||
            (savePrefs.autoTranslateSubs
              ? savePrefs.nativeSubLang || "en"
              : ""),
          r = n ? n.value || "" : o,
          i = SavePrefs.cleanFile((tab && tab.title) || "subtitles"),
          l = r || s.label || s.code || "sub",
          d = SavePrefs.cleanFile(i + "." + l);
        (await send({
          type: "startJob",
          tabId: tab ? tab.id : -1,
          srcUrl: (tab && tab.url) || "",
          scheduleMode: "now",
          job: {
            id: "j" + Date.now(),
            kind: "sub",
            ext: "srt",
            subFmt: "srt",
            toSrt: !0,
            translateSubTo: r,
            embedSubLang: s.code || "",
            url: a.url,
            docUrl: (tab && tab.url) || "",
            title: d,
            name: d + ".srt",
            fallbackName: d + ".srt",
            label: r ? "SRT → " + r.toUpperCase() : "SRT",
          },
        }),
          setDlSubView("downloads"),
          show("vDl"));
      };
      return void (await e());
    }
    const f = e.target.closest(".qphone[data-phone-i]");
    if (f) {
      const e = shownEntries[+f.dataset.phoneI];
      if (e) {
        openDirectUrlQrFallback(
          e,
          (e.q && e.q[+(f.dataset.phoneK || 0)]) || null,
          f.closest(".vcard"),
          f,
        );
      }
      return;
    }
    const b = e.target.closest("[data-bookmark]");
    if (b) {
      const e = +b.dataset.bookmark,
        t = shownEntries[e];
      if (t && "undefined" != typeof CSDB && CSDB.putBookmark) {
        const e = b.closest(".vcard"),
          a = e && e.querySelector(".bm-folder-sel"),
          s = (a && a.value) || cardFolders.get(t.key) || "General";
        (cardFolders.set(t.key, s),
          "General" !== s && (await ensureBmCategory(s)));
        const n = (t.q && t.q[0]) || null,
          o = (n && (n.finalUrl || n.url)) || t.finalUrl || t.key,
          r = tab && /^https?:\/\//i.test(tab.url || "") ? tab.url : o;
        if (
          "undefined" != typeof BlockedSites &&
          (BlockedSites.matchUrl(o) || BlockedSites.matchUrl(r))
        )
          return void showToast(
            "Bookmarks are disabled on this streaming service.",
          );
        (await CSDB.putBookmark({
          title: getEditedName(t),
          url: r,
          pageUrl: r,
          kind: "page",
          folder: s,
        }),
          await refreshSavedOrg(),
          showToast(`Saved bookmark to "${s}".`));
      }
      return;
    }
    const v = e.target.closest(".go");
    if (!v) return;
    const y = shownEntries[+v.dataset.i];
    if (!y) return;
    const S = (y.q && y.q[+(v.dataset.k || 0)]) || null;
    S && !y.audio && isLockedQ(S)
      ? openProModal({
          code: "PRO_QUALITY",
          message: "This quality needs Snagly Pro.",
        })
      : onDownload(y, S, v.closest(".vcard"), v);
  }),
  $("#list").addEventListener("keydown", (e) => {
    "Enter" === e.key &&
      e.target &&
      e.target.classList.contains("vname-inp") &&
      (e.preventDefault(), e.target.blur());
  }),
  $("#list").addEventListener("input", (e) => {
    if (null != e.target.dataset.rename) {
      const t = shownEntries[+e.target.dataset.rename];
      return void (t && customNames.set(t.key, e.target.value));
    }
    const t = +e.target.dataset.i,
      a = shownEntries[t];
    if (!a) return;
    if (e.target.classList.contains("c-tags"))
      return (
        cardTagsTouched.add(a.key),
        void cardTags.set(a.key, e.target.value)
      );
    const s = e.target.closest(".vcard");
    if (
      e.target.classList.contains("crop-pan-x") ||
      e.target.classList.contains("crop-pan-y")
    ) {
      const t = cardCropPan.get(a.key) || { x: 0.5, y: 0.5 };
      (e.target.classList.contains("crop-pan-x")
        ? (t.x = Math.max(0, Math.min(1, (+e.target.value || 0) / 100)))
        : (t.y = Math.max(0, Math.min(1, (+e.target.value || 0) / 100))),
        cardCropPan.set(a.key, t));
      const n = (a.q && a.q.length ? a.q : [a])[0] || a,
        o = n.h || a.h || 0,
        r =
          (n.w || a.w || 0) > 0
            ? n.w || a.w
            : o
              ? Math.round((16 * o) / 9)
              : 1920,
        i = (n.h || a.h || 0) > 0 ? n.h || a.h : o || 1080,
        l = cardRotateMap.get(a.key) || 0,
        d = 90 === l || 270 === l ? i : r,
        c = 90 === l || 270 === l ? r : i,
        u = cardRatioMap.get(a.key) || "original";
      if (s && "undefined" != typeof Muxer && Muxer.computeAspectCrop) {
        const e = Muxer.computeAspectCrop(d, c, u, t.x, t.y),
          a = s.querySelector(".crop-box");
        if (a) {
          const t = e.srcW ? Math.min(100, (e.outW / e.srcW) * 100) : 100,
            s = e.srcH ? Math.min(100, (e.outH / e.srcH) * 100) : 100;
          ((a.style.left = ((100 - t) * e.panX).toFixed(2) + "%"),
            (a.style.top = ((100 - s) * e.panY).toFixed(2) + "%"));
        }
        const n = s.querySelector("[data-dim-lbl]");
        n &&
          (n.textContent =
            "original" === u
              ? `${e.srcW}×${e.srcH} (Original)`
              : `${e.srcW}×${e.srcH} → ${e.outW}×${e.outH}`);
      }
      return;
    }
    const n = getTrim(a);
    if (e.target.classList.contains("r-start"))
      ((n.start = Math.max(0, Math.min(+e.target.value, n.end - 1))),
        syncTrimDom(s, a, n, !0));
    else if (e.target.classList.contains("r-end"))
      ((n.end = Math.min(
        Math.max(1, Math.round(a.dur || 60)),
        Math.max(+e.target.value, n.start + 1),
      )),
        syncTrimDom(s, a, n, !0));
    else if (e.target.classList.contains("t-start")) {
      const t = parseTime(e.target.value);
      null != t &&
        ((n.start = Math.max(0, Math.min(t, n.end - 1))),
        syncTrimDom(s, a, n, !1));
    } else if (e.target.classList.contains("t-end")) {
      const t = parseTime(e.target.value);
      null != t &&
        ((n.end = Math.min(
          Math.max(1, Math.round(a.dur || 60)),
          Math.max(t, n.start + 1),
        )),
        syncTrimDom(s, a, n, !1));
    }
  }),
  $("#list").addEventListener("change", (e) => {
    if (e.target && "pageSubSel" === e.target.id) {
      ((pageSubSelIdx = +e.target.value || 0), subPreviewMap.delete("__page"));
      {
        const e = $("#pagePreviewBox");
        e && (e.innerHTML = "");
      }
      return;
    }
    if (e.target && "pageSubTransSel" === e.target.id) {
      ((pageSubTransLang = e.target.value || ""),
        subPreviewMap.delete("__page"));
      {
        const e = $("#pagePreviewBox");
        e && (e.innerHTML = "");
      }
      return;
    }
    if (e.target && e.target.classList.contains("sub-trimsync")) {
      const t = shownEntries[+e.target.dataset.i];
      return void (
        t &&
        (e.target.checked
          ? subTrimSyncOff.delete(t.key)
          : subTrimSyncOff.add(t.key),
        render())
      );
    }
    const t = +e.target.dataset.i,
      a = shownEntries[t];
    if (!a) return;
    if (
      e.target.classList.contains("c-folder") ||
      e.target.classList.contains("bm-folder-sel")
    )
      return (
        cardFoldersTouched.add(a.key),
        void cardFolders.set(a.key, e.target.value || "General")
      );
    if (e.target.classList.contains("c-remove-audio"))
      return (
        e.target.checked
          ? cardRemoveAudio.add(a.key)
          : cardRemoveAudio.delete(a.key),
        void render()
      );
    if (e.target.classList.contains("sub-sel"))
      return (subSelMap.set(a.key, +e.target.value || 0), void render());
    if (e.target.classList.contains("sub-burn"))
      return (
        e.target.checked ? burnSubMap.add(a.key) : burnSubMap.delete(a.key),
        void render()
      );
    if (e.target.classList.contains("sub-trans-sel"))
      return (subTransLang.set(a.key, e.target.value || ""), void render());
    if (e.target.classList.contains("c-temp-chk"))
      return void cardTempMap.set(a.key, !!e.target.checked);
    if (e.target.classList.contains("c-temp-hrs"))
      return void cardTempHoursMap.set(
        a.key,
        Math.max(1, Math.min(720, +e.target.value || 48)),
      );
    if (e.target.classList.contains("aud-trk")) {
      const t = +e.target.dataset.ai,
        s =
          audioTracksSel.get(a.key) ||
          new Set((a.allAudio || []).filter((e) => e.def).map((e, t) => t));
      return (
        e.target.checked ? s.add(t) : s.delete(t),
        void audioTracksSel.set(a.key, s)
      );
    }
    if (e.target.classList.contains("sub-mchk")) {
      const t = +e.target.dataset.si,
        s = subMultiSel.get(a.key) || new Set([0]);
      return (
        e.target.checked ? s.add(t) : s.delete(t),
        void subMultiSel.set(a.key, s)
      );
    }
    const s = getTrim(a),
      n = e.target.closest(".vcard");
    if (e.target.classList.contains("t-start")) {
      const t = parseTime(e.target.value);
      (null != t && (s.start = Math.max(0, Math.min(t, s.end - 1))),
        syncTrimDom(n, a, s, !0));
    } else if (e.target.classList.contains("t-end")) {
      const t = parseTime(e.target.value);
      (null != t &&
        (s.end = Math.min(
          Math.max(1, Math.round(a.dur || 60)),
          Math.max(t, s.start + 1),
        )),
        syncTrimDom(n, a, s, !0));
    }
  }),
  ($("#setChooseDirBtn").onclick = () => choosePcFolder()),
  ($("#dlChooseDirBtn").onclick = () => choosePcFolder()),
  ($("#setClearDirBtn").onclick = () => clearPcFolder()),
  ($("#dlClearDirBtn").onclick = () => clearPcFolder()),
  $("#setAutoRemove") &&
    ($("#setAutoRemove").onchange = async (e) => {
      savePrefs = await SavePrefs.set({
        autoRemoveAfterSave: e.target.checked,
      });
    }),
  $("#setTempDefault") &&
    ($("#setTempDefault").onchange = async (e) => {
      ((savePrefs = await SavePrefs.set({
        tempAutoDeleteDefault: !!e.target.checked,
      })),
        shownEntries.length && render());
    }),
  $("#setTempHoursSel") &&
    ($("#setTempHoursSel").onchange = async (e) => {
      ((savePrefs = await SavePrefs.set({
        tempAutoDeleteHours: Math.max(1, Math.min(720, +e.target.value || 48)),
      })),
        shownEntries.length && render());
    }),
  $("#setAutoConvertMp4") &&
    ($("#setAutoConvertMp4").onchange = async (e) => {
      ((savePrefs = await SavePrefs.set({
        autoConvertMp4: !!e.target.checked,
      })),
        shownEntries.length && render());
    }),
  $("#setCryptoManifest") &&
    ($("#setCryptoManifest").onchange = async (e) => {
      ((savePrefs = await SavePrefs.set({
        cryptoManifest: !!e.target.checked,
      })),
        showToast(
          e.target.checked
            ? "SHA-256 hash & evidence manifests enabled."
            : "Evidence manifests disabled.",
        ));
    }),
  $("#setNativeSubLang") &&
    ($("#setNativeSubLang").onchange = async (e) => {
      ((savePrefs = await SavePrefs.set({
        nativeSubLang: e.target.value || "en",
      })),
        shownEntries.length && render());
    }),
  $("#setAutoTranslateSubs") &&
    ($("#setAutoTranslateSubs").onchange = async (e) => {
      ((savePrefs = await SavePrefs.set({
        autoTranslateSubs: !!e.target.checked,
      })),
        shownEntries.length && render());
    }),
  $("#setAutoCategorize") &&
    ($("#setAutoCategorize").onchange = async (e) => {
      ((savePrefs = await SavePrefs.set({
        autoCategorize: !!e.target.checked,
      })),
        shownEntries.length && render());
    }),
  $("#setAutoCatMode") &&
    ($("#setAutoCatMode").onchange = async (e) => {
      ((savePrefs = await SavePrefs.set({
        autoCatMode: e.target.value || "platform",
      })),
        shownEntries.length && render());
    }),
  $("#setAutoTag") &&
    ($("#setAutoTag").onchange = async (e) => {
      ((savePrefs = await SavePrefs.set({ autoTag: !!e.target.checked })),
        shownEntries.length && render());
    }),
  $("#setWmEnabled") &&
    ($("#setWmEnabled").onchange = (e) =>
      patchDefaultWatermark({ enabled: !!e.target.checked })),
  $("#setWmText"))
) {
  let e = null;
  $("#setWmText").oninput = (t) => {
    clearTimeout(e);
    const a = t.target.value || "";
    e = setTimeout(() => patchDefaultWatermark({ text: a }), 250);
  };
}
function bindShortcutControls(e, t, a, s, n, o) {
  const r = $(t),
    i = $(a),
    l = $(s);
  (r &&
    (r.onclick = () => {
      ((recordingTarget = recordingTarget === e ? null : e),
        paintShortcutUI(),
        l &&
          (l.textContent =
            recordingTarget === e
              ? "Press modifier + key (e.g. Ctrl+Shift+X), Esc cancels"
              : o));
    }),
    i &&
      (i.onclick = async () => {
        recordingTarget === e && (recordingTarget = null);
        const t =
          "open" === e
            ? { openShortcut: n }
            : "bulk" === e
              ? { bulkShortcut: n }
              : { panicShortcut: n };
        ((savePrefs = await SavePrefs.set(t)),
          paintShortcutUI(),
          l && (l.textContent = "Reset to " + n.label));
      }));
}
($("#setWmPos") &&
  ($("#setWmPos").onchange = (e) =>
    patchDefaultWatermark({ pos: e.target.value || "br" })),
  $("#setWmSize") &&
    ($("#setWmSize").onchange = (e) =>
      patchDefaultWatermark({ size: e.target.value || "md" })),
  $("#setWmOpacity") &&
    (($("#setWmOpacity").oninput = (e) => {
      const t = Math.max(15, Math.min(100, +e.target.value || 85));
      $("#setWmOpacityVal") && ($("#setWmOpacityVal").textContent = t + "%");
    }),
    ($("#setWmOpacity").onchange = (e) => {
      patchDefaultWatermark({
        opacity: Math.max(15, Math.min(100, +e.target.value || 85)) / 100,
      });
    })),
  $("#setWmLogoBtn") &&
    $("#setWmLogoInp") &&
    (($("#setWmLogoBtn").onclick = () => {
      (($("#setWmLogoInp").value = ""), $("#setWmLogoInp").click());
    }),
    ($("#setWmLogoInp").onchange = async (e) => {
      const t = e.target.files && e.target.files[0];
      if (t)
        try {
          const e = await fileToResizedLogoDataUrl(t, 320);
          (await patchDefaultWatermark({ logoDataUrl: e, enabled: !0 }),
            showToast("Watermark logo saved."));
        } catch {
          showToast("Could not load watermark image.");
        }
    })),
  $("#setWmClearLogo") &&
    ($("#setWmClearLogo").onclick = () =>
      patchDefaultWatermark({ logoDataUrl: "" })),
  bindShortcutControls(
    "open",
    "#setEditOpenShortcut",
    "#setResetOpenShortcut",
    "#setOpenShortcutHint",
    SavePrefs.DEFAULT_OPEN_SHORTCUT,
    "Opens Snagly popup or side panel",
  ),
  bindShortcutControls(
    "bulk",
    "#setEditBulkShortcut",
    "#setResetBulkShortcut",
    "#setBulkShortcutHint",
    SavePrefs.DEFAULT_BULK_SHORTCUT,
    "Opens/toggles bulk floating bar on active site",
  ),
  bindShortcutControls(
    "panic",
    "#setEditShortcut",
    "#setResetShortcut",
    "#setShortcutHint",
    SavePrefs.DEFAULT_SHORTCUT,
    "Works on webpages & inside panel",
  ));
let subT = null;
if (
  (($("#setSubfolderInp").oninput = () => {
    (clearTimeout(subT),
      (subT = setTimeout(async () => {
        ((savePrefs = await SavePrefs.set({
          folder: $("#setSubfolderInp").value,
        })),
          paintPcLocUI());
      }, 300)));
  }),
  ($("#themeSeg").onclick = async (e) => {
    const t = e.target.closest("button[data-theme]");
    t &&
      (applyTheme(t.dataset.theme),
      await chrome.storage.local.set({ themeMode: appTheme }));
  }),
  ($("#langSel").onchange = async (e) => {
    ((appLang = e.target.value),
      applyTranslations(),
      await chrome.storage.local.set({ uiLang: appLang }),
      renderJobs());
  }),
  ($("#tplInput").oninput = async () => {
    ((savePrefs = await SavePrefs.set({ template: $("#tplInput").value })),
      updateTplPreview());
  }),
  ($("#tokenRow").onclick = async (e) => {
    const t = e.target.closest("button[data-tok]");
    t &&
      (($("#tplInput").value += " " + t.dataset.tok),
      (savePrefs = await SavePrefs.set({ template: $("#tplInput").value })),
      updateTplPreview());
  }),
  $("#caseModeSel") &&
    ($("#caseModeSel").onchange = async (e) => {
      ((savePrefs = await SavePrefs.set({ caseMode: e.target.value })),
        updateTplPreview());
    }),
  $("#addRuleBtn") &&
    ($("#addRuleBtn").onclick = async () => {
      const e = [
        ...(savePrefs.replaceRules || []),
        { find: "", replace: "", regex: !1 },
      ].slice(0, 10);
      ((savePrefs = await SavePrefs.set({ replaceRules: e })),
        renderReplaceRules());
    }),
  $("#ruleList") &&
    ($("#ruleList").addEventListener("input", () => {
      saveRulesFromDOM().catch(() => {});
    }),
    $("#ruleList").addEventListener("change", () => {
      saveRulesFromDOM().catch(() => {});
    }),
    $("#ruleList").addEventListener("click", async (e) => {
      const t = e.target.closest(".r-del");
      if (!t) return;
      const a = +t.closest(".rule-row").dataset.ridx,
        s = (savePrefs.replaceRules || []).filter((e, t) => t !== a);
      ((savePrefs = await SavePrefs.set({ replaceRules: s })),
        renderReplaceRules(),
        updateTplPreview());
    })),
  $("#dlStudioLocalBtn") &&
    $("#dlStudioFileInp") &&
    (($("#dlStudioLocalBtn").onclick = () => {
      (($("#dlStudioFileInp").value = ""), $("#dlStudioFileInp").click());
    }),
    ($("#dlStudioFileInp").onchange = (e) => {
      const t = e.target.files && e.target.files[0];
      t &&
        "function" == typeof openVideoStudio &&
        openVideoStudio({ kind: "localFile", file: t, name: t.name });
    })),
  $("#dlPickFileBtn") &&
    $("#dlPickFileInp") &&
    (($("#dlPickFileBtn").onclick = () => {
      IS_POPUP
        ? send({ type: "openPickFileWindow" }).catch(() => {})
        : (($("#dlPickFileInp").value = ""), $("#dlPickFileInp").click());
    }),
    ($("#dlPickFileInp").onchange = (e) => {
      const t = [...(e.target.files || [])];
      1 === t.length
        ? openWebRtcFileSend(t[0], t[0].name)
        : t.length > 1 &&
          "function" == typeof openMultiWebRtcShare &&
          openMultiWebRtcShare(
            t.map((e, t) => ({
              id: "pc_" + Date.now() + "_" + t,
              file: e,
              filename: e.name,
              bytes: e.size,
            })),
          );
    })),
  $("#pcPhoneSendCard"))
) {
  const e = $("#pcPhoneSendCard");
  (e.addEventListener("dragover", (t) => {
    (t.preventDefault(), e.classList.add("drop-hot"));
  }),
    e.addEventListener("dragleave", () => e.classList.remove("drop-hot")),
    e.addEventListener("drop", (t) => {
      (t.preventDefault(), e.classList.remove("drop-hot"));
      const a = [...((t.dataTransfer && t.dataTransfer.files) || [])];
      1 === a.length
        ? openWebRtcFileSend(a[0], a[0].name)
        : a.length > 1 &&
          "function" == typeof openMultiWebRtcShare &&
          openMultiWebRtcShare(
            a.map((e, t) => ({
              id: "drop_" + Date.now() + "_" + t,
              file: e,
              filename: e.name,
              bytes: e.size,
            })),
          );
    }));
}
if (
  ($("#dlSubDlBtn") &&
    ($("#dlSubDlBtn").onclick = () => setDlSubView("downloads")),
  $("#dlShowBookmarksBtn") &&
    ($("#dlShowBookmarksBtn").onclick = () => setDlSubView("bookmarks")),
  $("#bmRoot"))
) {
  const e = $("#bmRoot");
  (e.addEventListener("input", (e) => {
    if (e.target && "bmSearchInp" === e.target.id) {
      bmSearchQuery = e.target.value || "";
      const t = e.target.selectionStart;
      renderBookmarksView();
      const a = $("#bmSearchInp");
      a && (a.focus(), null != t && a.setSelectionRange(t, t));
    }
  }),
    e.addEventListener("change", async (e) => {
      if (e.target && e.target.dataset.bmCat && CSDB.updateBookmark) {
        const t = e.target.value || "General";
        ("General" !== t && (await ensureBmCategory(t)),
          await CSDB.updateBookmark(e.target.dataset.bmCat, { folder: t }),
          await refreshSavedOrg(),
          showToast(`Moved bookmark to "${t}".`));
      }
    }),
    e.addEventListener("click", async (e) => {
      const t = e.target.closest("[data-bma]");
      if (!t) return;
      const a = t.dataset.bma;
      if ("open-cat" === a)
        ((bmActiveCategory = t.dataset.cat || "General"),
          renderBookmarksView());
      else if ("back-cats" === a)
        ((bmActiveCategory = null),
          (bmSearchQuery = ""),
          renderBookmarksView());
      else if ("toggle-new-cat" === a) {
        const e = $("#bmNewCatWrap");
        e &&
          ((e.hidden = !e.hidden),
          !e.hidden && $("#bmNewCatInp") && $("#bmNewCatInp").focus());
      } else if ("create-cat" === a) {
        const e = $("#bmNewCatInp"),
          t = ((e && e.value) || "").trim();
        if (!t) return;
        const a = await ensureBmCategory(t);
        (e && (e.value = ""),
          $("#bmNewCatWrap") && ($("#bmNewCatWrap").hidden = !0),
          (bmActiveCategory = a),
          updateOrgSelectors(),
          renderBookmarksView(),
          showToast(`Created bookmark category "${a}".`));
      } else if ("dl" === a) {
        if (!takeDlCooldown(t, 500)) return;
        const e = bookmarksList.find((e) => e.id === t.dataset.id),
          a = e && (e.pageUrl || e.url);
        if (e && /^https?:\/\//i.test(a || "")) {
          const t =
              "undefined" != typeof Detect
                ? Detect.classify(e.url || "", "")
                : null,
            s =
              t &&
              ("hls" === t.kind ||
                "dash" === t.kind ||
                ("file" === t.kind &&
                  /\.(mp4|m4v|webm|mov|mkv)(\?|#|$)/i.test(e.url || ""))),
            n = await send({
              type: "startJob",
              tabId: -1,
              srcUrl: e.pageUrl || e.url,
              scheduleMode: "now",
              job: {
                id: "j" + Date.now(),
                kind: s ? t.kind : "page",
                ext: "mp4",
                url: s ? e.url : "",
                docUrl: e.pageUrl || e.url,
                title: e.title || a,
                name: (e.title || "video") + ".mp4",
                fallbackName: (e.title || "video") + ".mp4",
                folder: e.folder || "General",
                conc: queueConcurrency,
              },
            });
          n && n.ok
            ? (setDlSubView("downloads"),
              show("vDl"),
              showToast(
                "Added to queue, detects video when download slot opens.",
              ))
            : showToast((n && n.error) || "Could not queue bookmark.");
        }
      } else if ("open" === a) {
        const e = bookmarksList.find((e) => e.id === t.dataset.id);
        e &&
          /^https?:\/\//i.test(e.pageUrl || e.url || "") &&
          chrome.tabs.create({ url: e.pageUrl || e.url }).catch(() => {});
      } else
        "del" === a &&
          (CSDB.deleteBookmark && (await CSDB.deleteBookmark(t.dataset.id)),
          await refreshSavedOrg(),
          showToast("Bookmark removed."));
    }));
}
$("#setPerSite").onchange = async (e) => {
  savePrefs = await SavePrefs.set({ perSiteFolder: e.target.checked });
};
const applyConcChange = async (e) => {
  ((queueConcurrency = parseConcVal(e, 10)),
    syncConcSelects(queueConcurrency, !0),
    updateSettingsSummaries(),
    await chrome.storage.local.set({ queueConcurrency }),
    send({ type: "setConcurrency", value: queueConcurrency }).catch(() => {}));
};
async function setTab(e) {
  ((tab = e),
    (lastSig = ""),
    cache.clear(),
    (entries = []),
    (shownEntries = []),
    (shownKeys = new Set()),
    (pageSubtitles = []),
    ("vMain" !== curView && "vDl" !== curView) || scan(!0));
}
(($("#concSel").onchange = (e) => applyConcChange(e.target.value)),
  $("#dlConcSel") &&
    ($("#dlConcSel").onchange = (e) => applyConcChange(e.target.value)),
  ($("#speedSel").onchange = async (e) => {
    if ("custom" === e.target.value) {
      $("#speedCustomWrap").hidden = !1;
      const e = Math.max(0.2, parseFloat($("#speedCustom").value || "3") || 3);
      speedLimitBps = Math.round(1048576 * e);
    } else
      (($("#speedCustomWrap").hidden = !0),
        (speedLimitBps = Math.max(0, +e.target.value || 0)));
    await chrome.storage.local.set({ speedLimitBps });
  }),
  ($("#speedCustom").onchange = async (e) => {
    const t = Math.max(0.2, parseFloat(e.target.value || "1") || 1);
    ((speedLimitBps = Math.round(1048576 * t)),
      await chrome.storage.local.set({ speedLimitBps }));
  }),
  ($("#schedModeSeg").onclick = async (e) => {
    const t = e.target.closest("button[data-sm]");
    t &&
      ((schedMode = t.dataset.sm),
      document
        .querySelectorAll("#schedModeSeg button")
        .forEach((e) =>
          e.setAttribute("aria-checked", String(e.dataset.sm === schedMode)),
        ),
      ($("#schedTimeWrap").hidden = "time" !== schedMode),
      await chrome.storage.local.set({ schedMode }));
  }),
  ($("#schedTimeInput").onchange = async (e) => {
    ((schedTime = e.target.value || "23:00"),
      await chrome.storage.local.set({ schedTime }));
  }),
  ($("#autoLockSel").onchange = async (e) => {
    ((autoLockMin = Math.max(0, +e.target.value || 0)),
      await chrome.storage.local.set({ autoLockMin }),
      resetAutoLockTimer());
  }),
  $("#hideStorageToggle") &&
    ($("#hideStorageToggle").onchange = async (e) => {
      ((hideStorageMeter = !!e.target.checked),
        await chrome.storage.local.set({ hideStorageMeter }),
        renderStorageMeter(),
        renderJobs(),
        showToast(
          hideStorageMeter
            ? "Vault storage bar hidden for privacy."
            : "Vault storage bar visible.",
        ));
    }),
  ($("#notifToggle").onchange = async (e) => {
    ((notifEnabled = e.target.checked),
      await chrome.storage.local.set({ notifEnabled }));
  }),
  ($("#crashToggle").onchange = async (e) => {
    ((crashOptIn = e.target.checked),
      await chrome.storage.local.set({ crashOptIn }),
      loadCrashPreview());
  }),
  $("#analyticsToggle") &&
    ($("#analyticsToggle").onchange = async (e) => {
      await chrome.storage.local.set({ analyticsOff: !e.target.checked });
    }),
  ($("#crashClearBtn").onclick = async () => {
    (await chrome.storage.local.set({ crash_log: [] }), loadCrashPreview());
  }),
  ($("#exportSettingsBtn").onclick = async () => {
    const e = await chrome.storage.local.get([
        "bulk_settings",
        "remembered_sites",
        "themeMode",
        "uiLang",
        "notifEnabled",
        "crashOptIn",
        "schedMode",
        "schedTime",
        "queueConcurrency",
        "speedLimitBps",
        "autoLockMin",
        "hideStorageMeter",
        SavePrefs.KEY,
      ]),
      t = new Blob(
        [JSON.stringify({ snaglyVersion: CONFIG.VERSION, ...e }, null, 2)],
        { type: "application/json" },
      ),
      a = URL.createObjectURL(t),
      s = document.createElement("a");
    ((s.href = a),
      (s.download = "snagly-settings.json"),
      document.body.appendChild(s),
      s.click(),
      s.remove(),
      setTimeout(() => URL.revokeObjectURL(a), 3e3),
      ($("#settingsMsg").textContent = "Settings exported."));
  }),
  ($("#importSettingsBtn").onclick = () => $("#importSettingsFile").click()),
  ($("#importSettingsFile").onchange = async (e) => {
    const t = e.target.files && e.target.files[0];
    if (t)
      try {
        const e = JSON.parse(await t.text()),
          a = {};
        for (const t of [
          "bulk_settings",
          "remembered_sites",
          "themeMode",
          "uiLang",
          "notifEnabled",
          "crashOptIn",
          "schedMode",
          "schedTime",
          "queueConcurrency",
          "speedLimitBps",
          "autoLockMin",
          "hideStorageMeter",
          SavePrefs.KEY,
        ])
          t in e && (a[t] = e[t]);
        (await chrome.storage.local.set(a),
          ($("#settingsMsg").textContent = "Settings imported."),
          setTimeout(() => location.reload(), 400));
      } catch {
        $("#settingsMsg").textContent = "Invalid JSON settings file.";
      }
  }),
  $("#resetKeepVaultBtn") &&
    ($("#resetKeepVaultBtn").onclick = async () => {
      (await askModalConfirm({
        title: "Reset extension (keep Vault)?",
        message:
          "Reset settings, custom shortcuts, naming rules, bulk sites, and download history back to defaults? Your Private Vault videos, folders, tags, and PIN lock will remain preserved.",
        confirmText: "Reset settings",
        cancelText: "Cancel",
        danger: !1,
      })) &&
        (await send({ type: "resetExtension", mode: "keepVault" }),
        showToast("Extension reset. Vault preserved."),
        setTimeout(() => location.reload(), 250));
    }),
  $("#cleanAllDataBtn") &&
    ($("#cleanAllDataBtn").onclick = async () => {
      (await askModalConfirm({
        title: "Clean all extension data?",
        message:
          "This will permanently delete ALL Private Vault videos, folders, tags, PIN/Decoy locks, bulk queue, settings, and download history. This cannot be undone.",
        confirmText: "Delete all data",
        cancelText: "Cancel",
        danger: !0,
      })) &&
        ("undefined" != typeof CSDB &&
          CSDB.clearAll &&
          (await CSDB.clearAll().catch(() => {})),
        await send({ type: "resetExtension", mode: "cleanAll" }),
        showToast("All extension data cleaned."),
        setTimeout(() => location.reload(), 250));
    }),
  document
    .querySelectorAll("#tabs button")
    .forEach((e) => (e.onclick = () => show(e.dataset.v))),
  ($("#refresh").onclick = () => scan(!0, !0)),
  ($("#emptyRefresh").onclick = () => scan(!0)),
  ($("#newBtn").onclick = () => {
    ((lastSig = ""), scan(!1, !0));
  }),
  ($("#auto").onchange = () => {
    ((autoOn = $("#auto").checked),
      chrome.storage.local.set({ autoRefresh: autoOn }),
      autoOn && pending && ((lastSig = ""), scan(!1, !0)));
  }),
  chrome.runtime.onMessage.addListener((e) => {
    if (e)
      if ("cs:closePanel" === e.type) {
        ((privacyOn = !0), updatePrivacyUI());
        try {
          window.close();
        } catch {}
      } else if ("cs:closeUiForWebQueue" === e.type)
        try {
          window.close();
        } catch {}
      else
        "cs:FOLDER_UPDATED" === e.type
          ? "undefined" != typeof CSDB &&
            CSDB.get("pcExportDir")
              .then((e) => {
                ((pcDirHandle = e || pcDirHandle),
                  paintPcLocUI(),
                  pcDirHandle &&
                    showSaveStatus(
                      `Download folder set to "${pcDirHandle.name}". Save to PC will write directly there.`,
                    ));
              })
              .catch(() => {})
          : "rtc:state" === e.type &&
            e.state &&
            applyBackgroundRtcState(e.state);
  }),
  chrome.storage.onChanged.addListener((e, t) => {
    if (
      ("local" === t &&
        e.jobs &&
        ((jobs = e.jobs.newValue || {}),
        syncDoneJobsToIDB().then(() => {
          (updateOrgSelectors(), renderJobs(), renderStorageMeter());
        })),
      "local" === t &&
        e.bookmark_categories &&
        loadBookmarkCategories().then(() => {
          (updateOrgSelectors(), renderBookmarksView());
        }),
      "local" === t &&
        e.hideStorageMeter &&
        ((hideStorageMeter = !!e.hideStorageMeter.newValue),
        $("#hideStorageToggle") &&
          ($("#hideStorageToggle").checked = hideStorageMeter),
        renderStorageMeter(),
        renderJobs()),
      "local" === t &&
        e.download_history &&
        ((historyList = e.download_history.newValue || []), renderJobs()),
      "local" === t &&
        e.scheduled_jobs &&
        ((scheduledList = e.scheduled_jobs.newValue || []), renderJobs()),
      "local" === t &&
        e.privacyMode &&
        ((privacyOn = !!e.privacyMode.newValue), updatePrivacyUI()),
      "local" === t &&
        e.privacyPinHash &&
        (pinHash = e.privacyPinHash.newValue || ""),
      "local" === t &&
        e.decoyPinHash &&
        (decoyHash = e.decoyPinHash.newValue || ""),
      "session" === t &&
        e.decoyMode &&
        ((decoyMode = !!e.decoyMode.newValue),
        renderJobs(),
        window.dispatchEvent(
          new CustomEvent("cs-privacy", {
            detail: { privacyOn, decoy: decoyMode },
          }),
        )),
      "local" === t &&
        e.pcFolderUpdatedAt &&
        "undefined" != typeof CSDB &&
        CSDB.get("pcExportDir")
          .then((e) => {
            ((pcDirHandle = e || null), paintPcLocUI());
          })
          .catch(() => {}),
      "local" === t &&
        e.remembered_sites &&
        renderRememberedSites().catch(() => {}),
      "local" === t &&
        e.autoLockMin &&
        ((autoLockMin = Math.max(0, +(e.autoLockMin.newValue ?? 0))),
        ($("#autoLockSel").value = String(autoLockMin)),
        resetAutoLockTimer()),
      "local" === t &&
        e.crashOptIn &&
        ((crashOptIn = !!e.crashOptIn.newValue), updatePrivacyReport()),
      "local" === t &&
        e.queueConcurrency &&
        ((queueConcurrency = parseConcVal(e.queueConcurrency.newValue, 10)),
        syncConcSelects(queueConcurrency, !0),
        updateSettingsSummaries()),
      "local" === t &&
        e.speedLimitBps &&
        syncSpeedUI(e.speedLimitBps.newValue || 0),
      "local" === t &&
        e[SavePrefs.KEY] &&
        SavePrefs.get().then((e) => {
          ((savePrefs = e),
            ($("#setPerSite").checked = !!e.perSiteFolder),
            $("#setAutoRemove") &&
              ($("#setAutoRemove").checked = !1 !== e.autoRemoveAfterSave),
            $("#setTempDefault") &&
              ($("#setTempDefault").checked = !!e.tempAutoDeleteDefault),
            $("#setTempHoursSel") &&
              ($("#setTempHoursSel").value = String(
                e.tempAutoDeleteHours || 48,
              )),
            $("#setAutoConvertMp4") &&
              ($("#setAutoConvertMp4").checked = !1 !== e.autoConvertMp4),
            $("#setCryptoManifest") &&
              ($("#setCryptoManifest").checked = !!e.cryptoManifest),
            $("#setNativeSubLang") &&
              ($("#setNativeSubLang").value = e.nativeSubLang || "en"),
            $("#setAutoTranslateSubs") &&
              ($("#setAutoTranslateSubs").checked = !!e.autoTranslateSubs),
            $("#setSubfolderInp") &&
              document.activeElement !== $("#setSubfolderInp") &&
              ($("#setSubfolderInp").value = e.folder || "Snagly"),
            $("#caseModeSel") &&
              ($("#caseModeSel").value = e.caseMode || "none"),
            syncAutoCatAndWmSettingsUI(e),
            paintShortcutUI(),
            paintPcLocUI(),
            renderJobs());
        }),
      "session" === t &&
        tab &&
        (e["v_" + tab.id] || e["s_" + tab.id] || e["vim_" + tab.id]))
    ) {
      const t = ((e["v_" + tab.id] && e["v_" + tab.id].newValue) || []).filter(
          (e) => !shownKeys.has(e.url),
        ),
        a = t.length,
        s = ((e["s_" + tab.id] && e["s_" + tab.id].newValue) || []).filter(
          (e) => !pageSubtitles.some((t) => t.url === e.url),
        ).length,
        n = new Set(shownEntries.map((e) => Detect.stemKey(e.key))),
        o = new Set(
          shownEntries
            .map((e) => Detect.rootHost(hostOf(e.key)))
            .filter(Boolean),
        ),
        r = t.some(
          (e) =>
            e &&
            e.url &&
            (n.has(Detect.stemKey(e.url)) ||
              (shownEntries.length <= 2 &&
                o.has(Detect.rootHost(hostOf(e.url))))),
        );
      (clearTimeout(scan.t),
        (!shownEntries.length && !pageSubtitles.length) || autoOn || r
          ? (scan.t = setTimeout(() => scan(!1, !0), autoOn ? 800 : 150))
          : a
            ? ((pending = a),
              ($("#newBanner").hidden = !1),
              ($("#newBtn").textContent =
                `${a} new video${a > 1 ? "s" : ""} detected. Show`))
            : s && (scan.t = setTimeout(() => scan(!1, !0), 400)));
    }
  }),
  chrome.tabs.onActivated.addListener(async (e) => {
    try {
      setTab(await chrome.tabs.get(e.tabId));
    } catch {}
  }),
  $("#defQualitySel") &&
    ($("#defQualitySel").onchange = async (e) => {
      ((defQuality = e.target.value),
        await chrome.storage.local.set({ defQuality }),
        expandedQ.clear(),
        shownEntries.length && render());
    }),
  $("#stripMetaChk") &&
    ($("#stripMetaChk").onchange = async (e) => {
      await chrome.storage.local.set({ stripMeta: e.target.checked });
    }),
  $("#instantChk") &&
    ($("#instantChk").onchange = async (e) => {
      ((instantDl = e.target.checked),
        await chrome.storage.local.set({ instantDl }),
        instantDl &&
          "ask" === defQuality &&
          showToast("Pick a default quality above for instant download."));
    }),
  $("#uiModeSeg") &&
    (paintUiModeSeg(IS_POPUP ? "popup" : "side"),
    ($("#uiModeSeg").onclick = async (e) => {
      const t = e.target.closest("button[data-uimode]");
      if (!t) return;
      const a = "side" === t.dataset.uimode ? "side" : "popup";
      if (("popup" === a && IS_POPUP) || ("side" === a && !IS_POPUP))
        return (
          await chrome.storage.local.set({ uiMode: a }).catch(() => {}),
          void paintUiModeSeg(a)
        );
      (paintUiModeSeg(a),
        "side" === a &&
          tab &&
          tab.windowId &&
          chrome.sidePanel &&
          chrome.sidePanel.open &&
          chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {}),
        await send({
          type: "switchUiMode",
          mode: a,
          windowId: tab && tab.windowId,
          reopenAfterClose: !IS_POPUP,
        }));
      try {
        window.close();
      } catch {}
    })),
  chrome.tabs.onUpdated.addListener((e, t, a) => {
    tab &&
      e === tab.id &&
      ("complete" === t.status || t.url) &&
      ((tab = a),
      t.url &&
        (cache.clear(),
        (entries = []),
        (shownEntries = []),
        (shownKeys = new Set()),
        (pageSubtitles = [])),
      (lastSig = ""),
      setTimeout(() => scan(!1, !t.url), 250));
  }),
  (async () => {
    ((tab = (await chrome.tabs.query({ active: !0, currentWindow: !0 }))[0]),
      tab ||
        (tab = (
          await chrome.tabs.query({ active: !0, lastFocusedWindow: !0 })
        )[0]));
    {
      const e = await chrome.storage.local.get([
        "defQuality",
        "instantDl",
        "stripMeta",
      ]);
      ($("#stripMetaChk") && ($("#stripMetaChk").checked = !1 !== e.stripMeta),
        (defQuality = e.defQuality || "ask"),
        (instantDl = !!e.instantDl),
        $("#defQualitySel") && ($("#defQualitySel").value = defQuality),
        $("#instantChk") && ($("#instantChk").checked = instantDl));
    }
    {
      const e = await chrome.storage.local.get(["decoyPinHash", "uiMode"]);
      ((decoyHash = e.decoyPinHash || ""),
        paintUiModeSeg(
          IS_POPUP ? "popup" : "side" === e.uiMode ? "side" : "popup",
        ));
    }
    decoyMode = !!(await chrome.storage.session.get("decoyMode")).decoyMode;
    const e = await chrome.storage.local.get([
      "jobs",
      "download_history",
      "scheduled_jobs",
      "autoRefresh",
      "privacyMode",
      "privacyPinHash",
      "analyticsOff",
      "autoLockMin",
      "themeMode",
      "uiLang",
      "notifEnabled",
      "crashOptIn",
      "schedMode",
      "schedTime",
      "queueConcurrency",
      "speedLimitBps",
      "hideStorageMeter",
      "onboarded",
    ]);
    if (((savePrefs = await SavePrefs.get()), "undefined" != typeof CSDB))
      try {
        pcDirHandle = await CSDB.get("pcExportDir");
      } catch {}
    if (
      ($("#setSubfolderInp") &&
        ($("#setSubfolderInp").value = savePrefs.folder || "Snagly"),
      $("#setAutoRemove") &&
        ($("#setAutoRemove").checked = !1 !== savePrefs.autoRemoveAfterSave),
      $("#setTempDefault") &&
        ($("#setTempDefault").checked = !!savePrefs.tempAutoDeleteDefault),
      $("#setTempHoursSel") &&
        ($("#setTempHoursSel").value = String(
          savePrefs.tempAutoDeleteHours || 48,
        )),
      $("#setAutoConvertMp4") &&
        ($("#setAutoConvertMp4").checked = !1 !== savePrefs.autoConvertMp4),
      $("#setCryptoManifest") &&
        ($("#setCryptoManifest").checked = !!savePrefs.cryptoManifest),
      $("#setNativeSubLang"))
    ) {
      const e =
        "undefined" != typeof HLS && Array.isArray(HLS.TRANSLATION_LANGS)
          ? HLS.TRANSLATION_LANGS
          : [
              { code: "en", name: "English" },
              { code: "es", name: "Spanish" },
            ];
      (($("#setNativeSubLang").innerHTML = e
        .map((e) => `<option value="${esc(e.code)}">${esc(e.name)}</option>`)
        .join("")),
        ($("#setNativeSubLang").value = savePrefs.nativeSubLang || "en"));
    }
    ($("#setAutoTranslateSubs") &&
      ($("#setAutoTranslateSubs").checked = !!savePrefs.autoTranslateSubs),
      $("#caseModeSel") &&
        ($("#caseModeSel").value = savePrefs.caseMode || "none"),
      syncAutoCatAndWmSettingsUI(savePrefs),
      ($("#setPerSite").checked = !!savePrefs.perSiteFolder),
      paintShortcutUI(),
      (autoOn = !!e.autoRefresh),
      ($("#auto").checked = autoOn),
      (jobs = e.jobs || {}),
      (historyList = e.download_history || []),
      (scheduledList = e.scheduled_jobs || []),
      (privacyOn = !!e.privacyMode),
      (pinHash = e.privacyPinHash || ""),
      (hideStorageMeter = !!e.hideStorageMeter),
      $("#hideStorageToggle") &&
        ($("#hideStorageToggle").checked = hideStorageMeter),
      (autoLockMin =
        void 0 !== e.autoLockMin ? Math.max(0, +e.autoLockMin || 0) : 0),
      ($("#autoLockSel").value = String(autoLockMin)),
      (notifEnabled = !1 !== e.notifEnabled),
      ($("#notifToggle").checked = notifEnabled),
      (crashOptIn = !!e.crashOptIn),
      ($("#crashToggle").checked = crashOptIn),
      $("#analyticsToggle") &&
        ($("#analyticsToggle").checked = !e.analyticsOff));
    const t =
      void 0 !== e.queueConcurrency &&
      null !== e.queueConcurrency &&
      "" !== e.queueConcurrency;
    ((queueConcurrency = parseConcVal(e.queueConcurrency, 10)),
      syncConcSelects(queueConcurrency, t),
      updateSettingsSummaries(),
      syncSpeedUI(e.speedLimitBps || 0),
      (schedMode = e.schedMode || "now"),
      (schedTime = e.schedTime || "23:00"),
      document
        .querySelectorAll("#schedModeSeg button")
        .forEach((e) =>
          e.setAttribute("aria-checked", String(e.dataset.sm === schedMode)),
        ),
      ($("#schedTimeWrap").hidden = "time" !== schedMode),
      ($("#schedTimeInput").value = schedTime),
      ($("#tplInput").value = savePrefs.template || SavePrefs.DEFAULT.template),
      updateTplPreview(),
      globalThis.CSI18n &&
        (($("#langSel").innerHTML =
          '<option value="auto">Auto (Browser)</option>' +
          CSI18n.LIST.map(
            (e) => `<option value="${e.code}">${esc(e.label)}</option>`,
          ).join("")),
        (appLang = e.uiLang || "auto"),
        ($("#langSel").value = appLang)),
      applyTheme(e.themeMode || "system"),
      applyTranslations(),
      renderOnboarding(!e.onboarded),
      maybeAskForReview(e.onboarded).catch(() => {}),
      await syncDoneJobsToIDB(),
      updateOrgSelectors(),
      updatePrivacyUI(),
      resetAutoLockTimer(),
      IS_STANDALONE && PICK_FILE_ON_OPEN
        ? (setDlSubView("downloads"),
          show("vDl"),
          PICK_STUDIO_ON_OPEN
            ? (applyTranslations(),
              $("#dlStudioLocalBtn") && $("#dlStudioLocalBtn").focus(),
              showToast(
                "Tap '✨ Edit in Studio' to pick a video from your computer.",
              ))
            : ((spLastReq = PICK_FILE_NAME
                ? { filename: PICK_FILE_NAME }
                : null),
              applyTranslations(),
              hideAllSpBoxes(),
              $("#spModalKicker") &&
                ($("#spModalKicker").textContent = tKey("spSetupKicker")),
              $("#spModalTitle") &&
                ($("#spModalTitle").textContent =
                  PICK_FILE_NAME || tKey("sendPhoneTitle")),
              $("#spPickerTitle") &&
                ($("#spPickerTitle").textContent = PICK_FILE_NAME
                  ? `Choose "${PICK_FILE_NAME}" from your computer`
                  : "Choose a video from your computer"),
              $("#spPickerBox") && ($("#spPickerBox").hidden = !1),
              $("#sendPhoneModal") && ($("#sendPhoneModal").hidden = !1)))
        : show("vMain"),
      scan(!0),
      PICK_FILE_ON_OPEN ||
        privacyOn ||
        send({ type: "rtcGetStatus" })
          .then((e) => {
            const t = e && e.state;
            t &&
              t.active &&
              t.status &&
              "completed" !== t.status &&
              "error" !== t.status &&
              ((spLastRtcState = t), syncSpBgBar());
          })
          .catch(() => {}));
  })());
let spActiveRoom = "",
  spCurrentQrUrl = "",
  spLastReq = null,
  spLastFile = null,
  spFlowTok = 0,
  spStagingId = "",
  spDirectFallbackCtx = null,
  spMultiItems = [],
  spMultiIndex = 0,
  spMultiMode = "queue",
  spMultiZipCache = null,
  spLastRtcState = null;
function isActiveRtcState(e) {
  return !!(
    e &&
    e.active &&
    e.status &&
    "completed" !== e.status &&
    "error" !== e.status
  );
}
function syncSpBgBar() {
  const e = $("#spBgBar");
  if (!e) return;
  const t = $("#sendPhoneModal"),
    a = spLastRtcState;
  if (privacyOn || decoyMode || !isActiveRtcState(a) || (t && !t.hidden))
    return void (e.hidden = !0);
  e.hidden = !1;
  const s = "staging" === a.status || "packing" === a.status,
    n = (a.totalAll > 0 ? a.totalAll : a.total) || 0,
    o = (a.totalAll > 0 ? a.sentAll : a.sent) || 0,
    r = Math.max(0, Math.min(100, Number(a.overallPct ?? a.pct ?? 0) || 0));
  if (
    ($("#spBgKicker") &&
      ($("#spBgKicker").textContent = s
        ? "Preparing QR Transfer"
        : "Sharing to Phone"),
    $("#spBgTitle") &&
      ($("#spBgTitle").textContent = a.filename || "Video transfer"),
    $("#spBgPct") &&
      ($("#spBgPct").textContent = n > 0 || s ? r + "%" : "QR Ready"),
    $("#spBgFill") && ($("#spBgFill").style.width = r + "%"),
    $("#spBgMeta"))
  ) {
    const e =
        a.speedBps > 0
          ? a.speedBps >= 1048576
            ? (a.speedBps / 1048576).toFixed(1) + " MB/s"
            : Math.max(1, Math.round(a.speedBps / 1024)) + " KB/s"
          : "",
      t = [
        n > 0 ? `${fmtSize(o)} / ${fmtSize(n)}` : "",
        e,
        a.message || "Waiting for phone…",
      ]
        .filter(Boolean)
        .join(" · ");
    $("#spBgMeta").textContent = t;
  }
}
async function stopActiveQrShare(e = !1) {
  if ((spFlowTok++, spStagingId)) {
    const e = spStagingId;
    ((spStagingId = ""),
      await send({ type: "rtcCancelStage", stageId: e }).catch(() => {}));
  }
  (e || (await send({ type: "rtcStopShare" }).catch(() => {})),
    (spDirectFallbackCtx = null),
    (spMultiItems = []),
    (spMultiZipCache = null),
    (spLastRtcState = null),
    stopSpWatchers(),
    $("#spMultiBar") && ($("#spMultiBar").hidden = !0));
  const t = $("#sendPhoneModal");
  (t && (t.hidden = !0), syncSpBgBar());
}
async function confirmBeforeNewQrShare() {
  const e = await send({ type: "rtcGetStatus" }).catch(() => null);
  if (isActiveRtcState((e && e.state) || spLastRtcState)) {
    if (
      !(await askModalConfirm({
        title: "QR share already in progress",
        message:
          "Another video is currently sharing via QR code. If you start sharing this video, the current share will be cancelled. Continue?",
        confirmText: "Cancel current & share",
        cancelText: "Keep current",
        danger: !0,
      }))
    )
      return !1;
    await stopActiveQrShare(!1);
  }
  return !0;
}
function stopSpWatchers() {
  ((spActiveRoom = ""), (spCurrentQrUrl = ""));
}
async function closeSendToPhoneModal(e = !1) {
  if (e) return void (await stopActiveQrShare(!1));
  const t = $("#sendPhoneModal");
  (t && (t.hidden = !0),
    isActiveRtcState(spLastRtcState) ||
      spStagingId ||
      (spFlowTok++,
      (spDirectFallbackCtx = null),
      (spMultiItems = []),
      (spMultiZipCache = null),
      stopSpWatchers(),
      $("#spMultiBar") && ($("#spMultiBar").hidden = !0)),
    syncSpBgBar());
}
function hideAllSpBoxes() {
  [
    "#spDirectBox",
    "#spPickerBox",
    "#spStageBox",
    "#spActiveBox",
    "#spErrorBox",
    "#spStageProgWrap",
    "#spStageHint",
    "#spStageCancelBtn",
    "#spErrVaultBtn",
    "#spErrDirectBtn",
  ].forEach((e) => {
    const t = $(e);
    t && (t.hidden = !0);
  });
}
function showSpErrorCard(e, t = {}) {
  (stopSpWatchers(),
    hideAllSpBoxes(),
    $("#spErrorText") &&
      ($("#spErrorText").textContent = e || tKey("spGenericErr")));
  const a = !!(
    t.showFallbacks &&
    spDirectFallbackCtx &&
    spDirectFallbackCtx.entry
  );
  ($("#spErrVaultBtn") && ($("#spErrVaultBtn").hidden = !a),
    $("#spErrDirectBtn") && ($("#spErrDirectBtn").hidden = !a),
    $("#spErrorBox") && ($("#spErrorBox").hidden = !1),
    syncSpMultiUI());
}
function applyBackgroundRtcState(e) {
  if (!e) return;
  if (!e.active) return ((spLastRtcState = null), void syncSpBgBar());
  const t = isActiveRtcState(spLastRtcState);
  ((spLastRtcState = e), syncSpBgBar());
  const a = $("#sendPhoneModal");
  if (!a || a.hidden)
    return void (
      "completed" === e.status &&
      t &&
      showToast("Phone transfer completed.")
    );
  if ("staging" === e.status) {
    if (spStagingId && e.stageId && e.stageId !== spStagingId) return;
    return (
      !spStagingId && e.stageId && (spStagingId = e.stageId),
      hideAllSpBoxes(),
      $("#spModalKicker") &&
        ($("#spModalKicker").textContent = tKey("spSetupKicker")),
      e.filename &&
        $("#spModalTitle") &&
        ($("#spModalTitle").textContent = e.filename),
      $("#spStageLabel") &&
        ($("#spStageLabel").textContent =
          e.message || "Preparing video for phone download…"),
      $("#spStageProgWrap") &&
        ($("#spStageProgWrap").hidden = !(Number(e.pct) > 0)),
      $("#spStageProgFill") &&
        ($("#spStageProgFill").style.width =
          Math.max(0, Math.min(100, Number(e.pct) || 0)) + "%"),
      $("#spStageHint") && ($("#spStageHint").hidden = !1),
      $("#spStageCancelBtn") && ($("#spStageCancelBtn").hidden = !1),
      void ($("#spStageBox") && ($("#spStageBox").hidden = !1))
    );
  }
  if (
    spActiveRoom &&
    e.room &&
    e.room !== spActiveRoom &&
    !spMultiItems.length &&
    (e.fileCount || 1) <= 1
  )
    return;
  if ("packing" === e.status)
    return (
      hideAllSpBoxes(),
      $("#spStageBox") && ($("#spStageBox").hidden = !1),
      $("#spStageLabel") &&
        ($("#spStageLabel").textContent = e.message || "Packing .zip bundle…"),
      void syncSpMultiUI()
    );
  if ("error" === e.status)
    return (
      (spStagingId = ""),
      void showSpErrorCard(e.message || tKey("spGenericErr"), {
        showFallbacks: !!spDirectFallbackCtx,
      })
    );
  (e.shareUrl && (spStagingId = ""),
    e.room && e.room !== spActiveRoom && (spActiveRoom = e.room),
    Array.isArray(e.itemsMeta) &&
      e.itemsMeta.length > 1 &&
      spMultiItems.length !== e.itemsMeta.length &&
      ((spMultiItems = e.itemsMeta.map((e, t) => ({
        id: "stg_" + t,
        filename: e.filename || "Part " + (t + 1) + ".mp4",
        tempOpfsKey: e.tempOpfsKey || "",
        vaultKey: e.vaultKey || "",
      }))),
      (spMultiMode = "zip" === e.mode ? "zip" : "queue")));
  const s = spMultiItems.length > 1 ? spMultiItems.length : e.fileCount || 1;
  (s > 1 &&
    "zip" !== e.mode &&
    Number.isInteger(e.fileIndex) &&
    ((spMultiIndex = Math.max(0, Math.min(s - 1, e.fileIndex))),
    $("#spModalKicker") &&
      ($("#spModalKicker").textContent =
        `Batch QR (${spMultiIndex + 1}/${s})`)),
    e.filename &&
      $("#spModalTitle") &&
      ($("#spModalTitle").textContent = e.filename),
    syncSpMultiUI(),
    e.shareUrl && e.shareUrl !== spCurrentQrUrl
      ? ((spCurrentQrUrl = e.shareUrl),
        hideAllSpBoxes(),
        $("#spActiveBox") && ($("#spActiveBox").hidden = !1),
        $("#spUrlInp") && ($("#spUrlInp").value = e.shareUrl),
        renderQrSvgInto($("#spQrWrap"), e.shareUrl))
      : $("#spActiveBox") &&
        $("#spActiveBox").hidden &&
        e.shareUrl &&
        (hideAllSpBoxes(), ($("#spActiveBox").hidden = !1)));
  const n = $("#spStatusText");
  n &&
    ("completed" === e.status
      ? ((n.textContent = e.message || tKey("spSentDone")),
        (n.className = "sp-status-line ok"))
      : ((n.textContent = e.message || tKey("spPointCamera")),
        (n.className = "sp-status-line")));
  const o = $("#spNetNote");
  if (
    (o &&
      ("relay" === e.transportType
        ? (o.textContent =
            "Connected via internet relay (slower) — keep both devices on the same Wi-Fi without VPN for full speed.")
        : "direct" === e.transportType
          ? (o.textContent = "Direct Wi-Fi transfer active.")
          : (o.textContent = tKey("spNetNote"))),
    (e.total > 0 || e.totalAll > 0) &&
      (e.sent > 0 ||
        e.sentAll > 0 ||
        "sending" === e.status ||
        "completed" === e.status))
  ) {
    const t = s > 1 && "zip" !== e.mode && e.totalAll > 0,
      a = t ? e.sentAll || e.sent || 0 : e.sent || 0,
      n = t ? e.totalAll || e.total || 0 : e.total || 0,
      o = t ? (e.overallPct ?? e.pct ?? 0) : e.pct || 0;
    ($("#spP2pProgWrap") && ($("#spP2pProgWrap").hidden = !1),
      $("#spP2pProgFill") && ($("#spP2pProgFill").style.width = o + "%"),
      $("#spP2pBytes") &&
        ($("#spP2pBytes").textContent =
          t && "completed" !== e.status
            ? `File ${spMultiIndex + 1}/${s} (${e.pct || 0}%) · ${fmtSize(a)} / ${fmtSize(n)}`
            : `${fmtSize(a)} / ${fmtSize(n)}`));
    const r =
      e.speedBps > 0
        ? e.speedBps >= 1048576
          ? (e.speedBps / 1048576).toFixed(1) + " MB/s"
          : Math.max(1, Math.round(e.speedBps / 1024)) + " KB/s"
        : "";
    $("#spP2pSpeed") &&
      ($("#spP2pSpeed").textContent = r ? `${o}% · ${r}` : `${o}%`);
  }
}
async function hasVaultFileByKey(e) {
  if (!e) return !1;
  try {
    const t = await navigator.storage.getDirectory(),
      a = await t.getDirectoryHandle("vault", { create: !1 }),
      s = await a.getFileHandle(e),
      n = await s.getFile();
    return !!(n && n.size > 0);
  } catch {
    return !1;
  }
}
async function findMatchingVaultKey(e, t) {
  if (e && e.vaultKey && (await hasVaultFileByKey(e.vaultKey)))
    return e.vaultKey;
  if (t && t.vaultKey && (await hasVaultFileByKey(t.vaultKey)))
    return t.vaultKey;
  const a = ((e && e.filename) || "").replace(/\.[^.]+$/, "").toLowerCase(),
    s = savedVideos.find(
      (t) =>
        (e && e.id && t.id === e.id) ||
        (a &&
          (t.name || t.title || "").replace(/\.[^.]+$/, "").toLowerCase() ===
            a),
    );
  return s && s.vaultKey && (await hasVaultFileByKey(s.vaultKey))
    ? s.vaultKey
    : "";
}
async function renderQrSvgInto(e, t) {
  if (!e) return !1;
  if ("undefined" != typeof SnaglyQR && SnaglyQR.toSvg)
    for (const a of ["M", "L"])
      try {
        const s = await SnaglyQR.toSvg(t, {
          ecl: a,
          margin: 2,
          dark: "#000000",
          light: "#ffffff",
        });
        return ((e.innerHTML = s), !0);
      } catch {}
  return (
    (e.innerHTML =
      '<div class="sp-qr-fallback">Link is too long for a QR code. Tap Copy Link below to send it to your phone.</div>'),
    !1
  );
}
async function openDirectUrlQrFallback(e, t, a, s) {
  if (!(await phoneAllowedUi())) return;
  if (privacyOn || !e) return;
  if (!(await confirmBeforeNewQrShare())) return;
  if ((spFlowTok++, spStagingId)) {
    const e = spStagingId;
    ((spStagingId = ""),
      send({ type: "rtcCancelStage", stageId: e }).catch(() => {}));
  }
  (stopSpWatchers(), hideAllSpBoxes(), applyTranslations());
  const n = t || (e.q && e.q[0]) || null,
    o = (n && (n.finalUrl || n.url)) || e.finalUrl || e.key || "",
    r = ("file" === e.kind && ((n && n.ext) || e.ext)) || "mp4",
    i = n && n.h ? " [" + (n.h >= 2160 ? "4K" : n.h + "p") + "]" : "",
    l = SavePrefs.cleanFile(getEditedName(e) + i) + "." + r,
    d = !e.isLive && e.dur > 1 ? getTrim(e) : null,
    c = Math.max(1, Math.round(e.dur || 0)),
    u = !!(d && d.on && d.end > d.start && (d.start > 0 || d.end < c)),
    p = cardRemoveAudio.has(e.key),
    m = cardRatioMap.get(e.key) || "original",
    h = cardRotateMap.get(e.key) || 0,
    g = cardFlipSet.has(e.key),
    f = !e.isLive && cardSplitSet.has(e.key) ? 30 : 0,
    b = e.isLive
      ? null
      : cardWatermarkMap.has(e.key)
        ? cardWatermarkMap.get(e.key)
        : savePrefs.watermarkPrefs || null,
    v = !(!b || !b.enabled || (!b.text && !b.logoDataUrl)),
    y =
      !p &&
      !e.isLive &&
      Array.isArray(e.allAudio) &&
      e.allAudio.length > 1 &&
      !(!audioTracksSel.get(e.key) || !audioTracksSel.get(e.key).size),
    S =
      a && a.querySelector(".sub-sel") ? a.querySelector(".sub-sel").value : "",
    w = !!(
      a &&
      a.querySelector(".sub-burn-chk") &&
      a.querySelector(".sub-burn-chk").checked
    ),
    k = !(!S || !w),
    M = !!(p || (m && "original" !== m) || h || g || 30 === f || v),
    C =
      "undefined" != typeof Detect && Detect.classifyPhoneTransfer
        ? Detect.classifyPhoneTransfer(e, n, {
            hasMultiAudio: y,
            embedSub: k,
            hasTrim: u,
            hasCustom: M,
          })
        : {
            mode: "file" !== e.kind || M || u ? "process" : "direct",
            reason: "file" === e.kind ? "direct_file" : "stream",
            url: o,
          },
    x =
      "undefined" != typeof SnaglyWebRTC
        ? await SnaglyWebRTC.getReceiverBase()
        : ("undefined" != typeof CONFIG && CONFIG.RECEIVER_BASE_URL) || "",
    P =
      "undefined" != typeof SnaglyWebRTC
        ? SnaglyWebRTC.buildDirectUrl(x, o, l)
        : `${x}/receive.html?mode=direct&url=${encodeURIComponent(o)}&name=${encodeURIComponent(l)}`;
  if (!isPro())
    try {
      if ("direct" !== C.mode)
        return await openPreDownloadSendToPhone(e, t, a, s, !0);
      {
        await chrome.storage.session.set({
          snagly_pending_phone: {
            kind: "directQr",
            qrUrl: P,
            filename: l,
            at: Date.now(),
          },
        });
        const e = await send({ type: "openQueueForPhone" });
        if (e && e.ok) return;
      }
    } catch {}
  const T = $("#sendPhoneModal");
  if (!T) return;
  ($("#spModalKicker") &&
    ($("#spModalKicker").textContent = tKey("spDirectKicker")),
    $("#spModalTitle") && ($("#spModalTitle").textContent = l),
    $("#spDirectNote") &&
      ($("#spDirectNote").textContent =
        "direct" === C.mode
          ? "Scan this QR code with your phone camera to download directly on your phone without downloading on your PC first."
          : "Scan this QR code with your phone camera, or download on your PC first below."));
  const L = $("#spDirectWarnNote"),
    B = $("#spDirectVaultFallbackBtn"),
    A = "direct" !== C.mode;
  if (L)
    if (A) {
      let e =
        "This video may require downloading on PC first before sharing to your phone. You can still scan the QR below to try downloading directly.";
      ("segmented" === C.reason
        ? (e =
            "This stream (HLS/DASH) may require downloading on PC first before sharing to your phone. You can still scan the QR below.")
        : "mux" === C.reason
          ? (e =
              "This video uses separate video and audio tracks and may require downloading on PC first to merge before sharing to your phone. You can still scan the QR below.")
          : "custom" === C.reason
            ? (e =
                "Active Trim/Studio edits may require downloading on PC first before sharing to your phone. Scanning the QR below downloads the raw source if directly supported.")
            : ("live" !== C.reason &&
                "drm" !== C.reason &&
                "encrypted" !== C.reason) ||
              (e =
                "Protected or live streams may require downloading on PC first before sharing to your phone. You can still scan the QR below."),
        (L.textContent = e),
        (L.hidden = !1));
    } else ((L.textContent = ""), (L.hidden = !0));
  ((spDirectFallbackCtx = { entry: e, opt: n, cardEl: a, btn: s }),
    B && ((B.textContent = "Download on PC first & Share QR"), (B.hidden = !A)),
    $("#spDirectUrlInp") && ($("#spDirectUrlInp").value = P),
    $("#spDirectCopyBtn") &&
      ($("#spDirectCopyBtn").textContent = tKey("spDirectCopyBtn")),
    $("#spDirectBox") && ($("#spDirectBox").hidden = !1),
    (T.hidden = !1),
    await renderQrSvgInto($("#spDirectQrWrap"), P));
}
async function openPreDownloadSendToPhone(e, t, a, s, n = !1) {
  if (!(await phoneAllowedUi())) return;
  if (privacyOn || !e || e.drm) return;
  if (!n && !(await confirmBeforeNewQrShare())) return;
  const o = ++spFlowTok;
  if (spStagingId) {
    const e = spStagingId;
    ((spStagingId = ""),
      send({ type: "rtcCancelStage", stageId: e }).catch(() => {}));
  }
  ((spMultiItems = []),
    (spMultiZipCache = null),
    (spLastReq = null),
    (spLastFile = null),
    $("#spMultiBar") && ($("#spMultiBar").hidden = !0),
    stopSpWatchers(),
    hideAllSpBoxes(),
    applyTranslations());
  const r = t || (e.q && e.q[0]) || null,
    i = (r && (r.finalUrl || r.url)) || e.finalUrl || e.key || "",
    l = ("file" === e.kind && ((r && r.ext) || e.ext)) || "mp4",
    d = r && r.h ? " [" + (r.h >= 2160 ? "4K" : r.h + "p") + "]" : "",
    c = !e.isLive && e.dur > 1 ? getTrim(e) : null,
    u = Math.max(1, Math.round(e.dur || 0)),
    p = !!(c && c.on && c.end > c.start && (c.start > 0 || c.end < u))
      ? {
          start: c.start,
          end: c.end,
          label: `${fmtDur(c.start)}–${fmtDur(c.end)}`,
        }
      : null,
    m = cardRemoveAudio.has(e.key),
    h = cardRatioMap.get(e.key) || "original",
    g = cardCropPan.get(e.key) || { x: 0.5, y: 0.5 },
    f = cardRotateMap.get(e.key) || 0,
    b = cardFlipSet.has(e.key),
    v = !e.isLive && cardSplitSet.has(e.key) ? 30 : 0,
    y = e.isLive
      ? null
      : cardWatermarkMap.has(e.key)
        ? cardWatermarkMap.get(e.key)
        : savePrefs.watermarkPrefs || null,
    S = y && y.enabled && (y.text || y.logoDataUrl) ? y : null,
    w = SavePrefs.cleanFile(getEditedName(e) + d) + "." + l;
  spDirectFallbackCtx = { entry: e, opt: r, cardEl: a, btn: s };
  const k = "stg_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
  spStagingId = k;
  const M = $("#sendPhoneModal");
  if (!M) return;
  ($("#spModalKicker") &&
    ($("#spModalKicker").textContent = tKey("spSetupKicker")),
    $("#spModalTitle") && ($("#spModalTitle").textContent = w),
    $("#spTroubleBox") && ($("#spTroubleBox").hidden = !0),
    $("#spStageLabel") &&
      ($("#spStageLabel").textContent = "Preparing video for phone download…"),
    $("#spStageProgFill") && ($("#spStageProgFill").style.width = "0%"),
    $("#spStageProgWrap") && ($("#spStageProgWrap").hidden = !1),
    $("#spStageHint") && ($("#spStageHint").hidden = !1),
    $("#spStageCancelBtn") && ($("#spStageCancelBtn").hidden = !1),
    $("#spStageBox") && ($("#spStageBox").hidden = !1),
    (M.hidden = !1));
  const C =
    "undefined" != typeof SnaglyWebRTC
      ? await SnaglyWebRTC.getReceiverBase()
      : ("undefined" != typeof CONFIG && CONFIG.RECEIVER_BASE_URL) || "";
  if (o !== spFlowTok || privacyOn) return;
  const x =
      tab && /^https?:\/\//i.test(tab.url || "")
        ? tab.url
        : /^https?:\/\//i.test(e.docUrl || "")
          ? e.docUrl
          : "",
    P = m ? null : (r && r.audioUrl) || null;
  let T = [];
  if (!m && !e.isLive && Array.isArray(e.allAudio) && e.allAudio.length > 1) {
    const t = audioTracksSel.get(e.key);
    t &&
      t.size &&
      (T = [...t].map((t) => e.allAudio[t]?.url).filter((e) => e && e !== P));
  }
  const L = (r && r.size) || ("file" === e.kind ? e.size : 0) || 0,
    B = await send({
      type: "rtcStageDirect",
      stageId: k,
      srcUrl: x,
      receiverBase: C,
      job: {
        id: k,
        kind: e.kind,
        ext: l,
        size: L,
        url: i,
        finalUrl: (r && r.finalUrl) || e.finalUrl || i,
        audioUrl: P,
        extraAudioUrls: T,
        removeAudio: m,
        cropRatio: h,
        cropPan: g,
        rotateDeg: f,
        flipH: b,
        splitSec: v,
        watermark: S,
        srcWidth: (r && r.w) || e.w || 0,
        srcHeight: (r && r.h) || e.h || 0,
        codecs: (r && r.codecs) || e.codecs || "",
        autoConvertMp4: !1 !== savePrefs.autoConvertMp4,
        stripMeta: !1,
        dashSegs: (r && r.dashSegs) || null,
        dashAudioSegs: (r && r.dashAudioSegs) || null,
        reqHeaders: e.reqHeaders || null,
        docUrl: e.docUrl || "",
        conc: queueConcurrency,
        clip: p,
        name: w,
        fallbackName: w,
      },
    }).catch((e) => ({
      ok: !1,
      error: (e && e.message) || tKey("spGenericErr"),
    }));
  if (o !== spFlowTok || privacyOn) return;
  if (((spStagingId = ""), !(B && B.ok && B.state && B.state.shareUrl))) {
    if (B && B.aborted) return;
    return void showSpErrorCard((B && B.error) || tKey("spGenericErr"), {
      showFallbacks: !0,
    });
  }
  const A = B.state;
  ((spActiveRoom = A.room || ""),
    (spCurrentQrUrl = A.shareUrl || ""),
    (spLastRtcState = A),
    syncSpBgBar(),
    Array.isArray(A.itemsMeta) &&
      A.itemsMeta.length > 1 &&
      ((spMultiItems = A.itemsMeta.map((e, t) => ({
        id: "stg_" + t,
        filename: e.filename || "Part " + (t + 1) + ".mp4",
        tempOpfsKey: e.tempOpfsKey || "",
        vaultKey: e.vaultKey || "",
      }))),
      (spMultiMode = "zip" === A.mode ? "zip" : "queue"),
      (spMultiIndex = Number(A.fileIndex) || 0)),
    syncSpMultiUI(),
    hideAllSpBoxes(),
    $("#spModalKicker") &&
      ($("#spModalKicker").textContent =
        spMultiItems.length > 1
          ? `Batch QR (${spMultiIndex + 1}/${spMultiItems.length})`
          : tKey("spSetupKicker")),
    $("#spModalTitle") && ($("#spModalTitle").textContent = A.filename || w),
    $("#spCopyUrlBtn") && ($("#spCopyUrlBtn").textContent = tKey("spCopyLink")),
    $("#spP2pProgWrap") && ($("#spP2pProgWrap").hidden = !0),
    $("#spP2pProgFill") && ($("#spP2pProgFill").style.width = "0%"),
    $("#spStatusText") &&
      (($("#spStatusText").textContent = A.message || tKey("spPointCamera")),
      ($("#spStatusText").className = "sp-status-line")),
    $("#spActiveBox") && ($("#spActiveBox").hidden = !1),
    $("#spUrlInp") && ($("#spUrlInp").value = A.shareUrl),
    await renderQrSvgInto($("#spQrWrap"), A.shareUrl));
}
const spPickedFiles = new Map();
let spFileBc = null;
try {
  ((spFileBc =
    "undefined" != typeof BroadcastChannel
      ? new BroadcastChannel("snagly-rtc-files")
      : null),
    spFileBc &&
      (spFileBc.onmessage = (e) => {
        const t = e && e.data;
        if (t && "need" === t.t && Array.isArray(t.keys))
          for (const e of t.keys) {
            const t = spPickedFiles.get(e);
            if (t)
              try {
                spFileBc.postMessage({ t: "file", key: e, file: t });
              } catch {}
          }
      }));
} catch {
  spFileBc = null;
}
function registerPickedFile(e) {
  if (!spFileBc || !e) return "";
  spPickedFiles.size > 40 && spPickedFiles.clear();
  const t = "pk_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
  return (spPickedFiles.set(t, e), t);
}
const isHandoffFail = (e) =>
  !(!e || e.ok || !/couldn.t open the selected/i.test(e.error || ""));
async function stagePickedFileToOpfs(e) {
  const t =
      e && e.name && /\.([a-z0-9]{2,5})$/i.test(e.name)
        ? "." + RegExp.$1.toLowerCase()
        : ".mp4",
    a =
      "rtc_pc_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7) + t,
    s = await navigator.storage.getDirectory(),
    n = await s.getDirectoryHandle("tmp", { create: !0 }),
    o = await n.getFileHandle(a, { create: !0 }),
    r = await o.createWritable();
  try {
    const t = 8388608,
      a = Math.max(0, Number(e.size) || 0);
    if (a > 0 && "function" == typeof e.slice) {
      let s = 0,
        n = -1;
      for (; s < a;) {
        const o = Math.min(a, s + t),
          i = await e.slice(s, o).arrayBuffer();
        (await r.write(i), (s = o));
        const l = Math.min(99, Math.round((s / a) * 100));
        l !== n &&
          $("#spStageLabel") &&
          ((n = l),
          ($("#spStageLabel").textContent = `Preparing video… ${l}%`));
      }
      await r.close();
    } else if ("function" == typeof e.stream) await e.stream().pipeTo(r);
    else {
      const t = await e.arrayBuffer();
      (await r.write(t), await r.close());
    }
  } catch (e) {
    try {
      await r.abort();
    } catch {}
    try {
      await n.removeEntry(a);
    } catch {}
    throw e;
  }
  return a;
}
async function startBackgroundWebRtcShare(
  { vaultKey: e = "", file: t = null, filename: a = "video.mp4" },
  s,
) {
  if (s !== spFlowTok || privacyOn) return;
  const n =
    "undefined" != typeof SnaglyWebRTC
      ? await SnaglyWebRTC.getReceiverBase()
      : ("undefined" != typeof CONFIG && CONFIG.RECEIVER_BASE_URL) || "";
  if (s !== spFlowTok || privacyOn) return;
  let o = "",
    r = "",
    i = "";
  if ((!e && t && (i = registerPickedFile(t)), !e && t && !i)) {
    $("#spStageLabel") && ($("#spStageLabel").textContent = "Preparing video…");
    try {
      o = await stagePickedFileToOpfs(t);
    } catch {
      "undefined" != typeof CSDB &&
        ((r =
          "rtc_pc_" +
          Date.now() +
          "_" +
          Math.random().toString(36).slice(2, 7)),
        await CSDB.put(r, t));
    }
  }
  if (s !== spFlowTok || privacyOn) {
    if ((r && "undefined" != typeof CSDB && CSDB.del(r).catch(() => {}), o))
      try {
        const e = await navigator.storage.getDirectory(),
          t = await e.getDirectoryHandle("tmp", { create: !0 });
        await t.removeEntry(o);
      } catch {}
    return;
  }
  let l = await send({
    type: "rtcStartShare",
    vaultKey: e,
    tempOpfsKey: o,
    tempIdbKey: r,
    pickedKey: i,
    filename: a || (t && t.name) || "video.mp4",
    receiverBase: n,
  });
  if (i && t && isHandoffFail(l) && s === spFlowTok && !privacyOn) {
    try {
      o = await stagePickedFileToOpfs(t);
    } catch {}
    l = await send({
      type: "rtcStartShare",
      vaultKey: e,
      tempOpfsKey: o,
      tempIdbKey: "",
      pickedKey: "",
      filename: a || (t && t.name) || "video.mp4",
      receiverBase: n,
    });
  }
  if (s !== spFlowTok || privacyOn) return;
  if (!(l && l.ok && l.state && l.state.shareUrl))
    return void showSpErrorCard((l && l.error) || tKey("spGenericErr"));
  const d = l.state;
  ((spActiveRoom = d.room || ""),
    (spLastRtcState = d),
    syncSpBgBar(),
    hideAllSpBoxes(),
    $("#spModalKicker") &&
      ($("#spModalKicker").textContent = tKey("spSetupKicker")),
    $("#spModalTitle") &&
      ($("#spModalTitle").textContent =
        d.filename || a || tKey("sendPhoneTitle")),
    $("#spCopyUrlBtn") && ($("#spCopyUrlBtn").textContent = tKey("spCopyLink")),
    $("#spP2pProgWrap") && ($("#spP2pProgWrap").hidden = !0),
    $("#spP2pProgFill") && ($("#spP2pProgFill").style.width = "0%"),
    $("#spStatusText") &&
      (($("#spStatusText").textContent = d.message || tKey("spPointCamera")),
      ($("#spStatusText").className = "sp-status-line")),
    $("#spActiveBox") && ($("#spActiveBox").hidden = !1),
    $("#spUrlInp") && ($("#spUrlInp").value = d.shareUrl),
    await renderQrSvgInto($("#spQrWrap"), d.shareUrl));
}
function syncSpMultiUI() {
  const e = $("#spMultiBar");
  e &&
    (!spMultiItems.length || spMultiItems.length < 2
      ? (e.hidden = !0)
      : ((e.hidden = !1),
        $("#spMultiModeSeg") &&
          $("#spMultiModeSeg")
            .querySelectorAll("button[data-spmode]")
            .forEach((e) => {
              e.classList.toggle("on", e.dataset.spmode === spMultiMode);
            }),
        "zip" === spMultiMode
          ? ($("#spMultiPosLbl") &&
              ($("#spMultiPosLbl").textContent =
                `${spMultiItems.length} files packed into .zip`),
            $("#spMultiNavRow") && ($("#spMultiNavRow").hidden = !0))
          : ($("#spMultiPosLbl") &&
              ($("#spMultiPosLbl").textContent =
                `Auto-queue: File ${spMultiIndex + 1} of ${spMultiItems.length}`),
            $("#spMultiNavRow") && ($("#spMultiNavRow").hidden = !0)),
        $("#spMultiList") &&
          ($("#spMultiList").innerHTML = spMultiItems
            .map(
              (e, t) =>
                `<button type="button" class="sp-multi-chip ${"queue" === spMultiMode && t === spMultiIndex ? "on" : ""}" data-spidx="${t}" title="${esc(e.filename)}">${t + 1}. ${esc(e.filename)}</button>`,
            )
            .join(""))));
}
async function prepareMultiItemsForOffscreen(e, t, a) {
  const s = [],
    n = [];
  for (let o = 0; o < e.length; o++) {
    if (t !== spFlowTok || privacyOn) {
      for (const e of n)
        try {
          const t = await navigator.storage.getDirectory(),
            a = await t.getDirectoryHandle("tmp", { create: !0 });
          await a.removeEntry(e);
        } catch {}
      return null;
    }
    const r = e[o];
    if (!r) continue;
    let i = r.vaultKey || "",
      l = r.tempOpfsKey || "",
      d = r.tempIdbKey || "",
      c = "";
    if (
      (i || l || d || !r.file || a || (c = registerPickedFile(r.file)),
      !i && !l && !d && r.file && !c)
    ) {
      $("#spStageLabel") &&
        ($("#spStageLabel").textContent =
          `Preparing video ${o + 1} of ${e.length}…`);
      try {
        ((l = await stagePickedFileToOpfs(r.file)), l && n.push(l));
      } catch {
        "undefined" != typeof CSDB &&
          ((d =
            "rtc_pc_" +
            Date.now() +
            "_" +
            o +
            "_" +
            Math.random().toString(36).slice(2, 6)),
          await CSDB.put(d, r.file));
      }
    }
    s.push({
      vaultKey: i,
      tempOpfsKey: l,
      tempIdbKey: d,
      pickedKey: c,
      filename:
        r.filename || (r.file && r.file.name) || "video_" + (o + 1) + ".mp4",
    });
  }
  return s;
}
async function startMultiWebRtcShare(e, t, a) {
  if (!(await phoneAllowedUi())) return;
  if (a !== spFlowTok || privacyOn) return;
  ((spMultiMode = "zip" === e ? "zip" : "queue"),
    (spMultiIndex = Math.max(
      0,
      Math.min(Math.max(0, spMultiItems.length - 1), Number(t) || 0),
    )),
    syncSpMultiUI(),
    hideAllSpBoxes());
  const s = `Snagly-Bundle-${spMultiItems.length}-videos.zip`,
    n = spMultiItems[spMultiIndex] || spMultiItems[0];
  ($("#spModalKicker") &&
    ($("#spModalKicker").textContent =
      "zip" === spMultiMode
        ? `Batch .zip Bundle (${spMultiItems.length} files)`
        : `Batch QR (${spMultiIndex + 1}/${spMultiItems.length})`),
    $("#spModalTitle") &&
      ($("#spModalTitle").textContent =
        "zip" === spMultiMode ? s : (n && n.filename) || "video.mp4"),
    $("#spStageLabel") &&
      ($("#spStageLabel").textContent =
        "zip" === spMultiMode
          ? `Preparing ${spMultiItems.length} files for .zip…`
          : `Preparing ${spMultiItems.length} videos for automatic transfer…`),
    $("#spStageBox") && ($("#spStageBox").hidden = !1));
  const o =
    "undefined" != typeof SnaglyWebRTC
      ? await SnaglyWebRTC.getReceiverBase()
      : ("undefined" != typeof CONFIG && CONFIG.RECEIVER_BASE_URL) || "";
  if (a !== spFlowTok || privacyOn) return;
  let r = await prepareMultiItemsForOffscreen(spMultiItems, a);
  if (!r || a !== spFlowTok || privacyOn) return;
  if (!r.length) return void showSpErrorCard("No readable files selected.");
  let i = await send({
    type: "rtcStartShare",
    mode: spMultiMode,
    startIndex: "zip" === spMultiMode ? 0 : spMultiIndex,
    items: r,
    filename: "zip" === spMultiMode ? s : r[spMultiIndex].filename,
    receiverBase: o,
  });
  if (isHandoffFail(i) && a === spFlowTok && !privacyOn) {
    const e = await prepareMultiItemsForOffscreen(spMultiItems, a, !0);
    e &&
      e.length &&
      a === spFlowTok &&
      !privacyOn &&
      ((r = e),
      (i = await send({
        type: "rtcStartShare",
        mode: spMultiMode,
        startIndex: "zip" === spMultiMode ? 0 : spMultiIndex,
        items: r,
        filename: "zip" === spMultiMode ? s : r[spMultiIndex].filename,
        receiverBase: o,
      })));
  }
  if (a !== spFlowTok || privacyOn) return;
  if (!(i && i.ok && i.state && i.state.shareUrl))
    return void showSpErrorCard((i && i.error) || tKey("spGenericErr"));
  const l = i.state;
  ((spActiveRoom = l.room || ""),
    (spCurrentQrUrl = l.shareUrl || ""),
    (spLastRtcState = l),
    syncSpBgBar(),
    Number.isInteger(l.fileIndex) &&
      "zip" !== spMultiMode &&
      (spMultiIndex = l.fileIndex),
    syncSpMultiUI(),
    hideAllSpBoxes(),
    $("#spModalTitle") && ($("#spModalTitle").textContent = l.filename || s),
    $("#spCopyUrlBtn") && ($("#spCopyUrlBtn").textContent = tKey("spCopyLink")),
    $("#spP2pProgWrap") && ($("#spP2pProgWrap").hidden = !0),
    $("#spP2pProgFill") && ($("#spP2pProgFill").style.width = "0%"),
    $("#spStatusText") &&
      (($("#spStatusText").textContent = l.message || tKey("spPointCamera")),
      ($("#spStatusText").className = "sp-status-line")),
    $("#spActiveBox") && ($("#spActiveBox").hidden = !1),
    $("#spUrlInp") && ($("#spUrlInp").value = l.shareUrl),
    await renderQrSvgInto($("#spQrWrap"), l.shareUrl));
}
async function launchSpMultiItem(e, t) {
  return startMultiWebRtcShare("queue", e, t);
}
async function launchSpMultiZip(e) {
  return startMultiWebRtcShare("zip", 0, e);
}
async function openMultiWebRtcShare(e) {
  if (privacyOn || !Array.isArray(e) || !e.length) return;
  if (1 === e.length) {
    const t = e[0];
    return t.file
      ? openWebRtcFileSend(t.file, t.filename || t.file.name)
      : openSendToPhone(t);
  }
  if (!(await confirmBeforeNewQrShare())) return;
  const t = ++spFlowTok;
  ((spMultiItems = e),
    (spMultiIndex = 0),
    (spMultiMode = "queue"),
    (spMultiZipCache = null),
    (spLastReq = null),
    (spLastFile = null),
    stopSpWatchers());
  const a = $("#sendPhoneModal");
  a &&
    (applyTranslations(),
    $("#spTroubleBox") && ($("#spTroubleBox").hidden = !0),
    (a.hidden = !1),
    syncSpBgBar(),
    await startMultiWebRtcShare("queue", 0, t));
}
async function openWebRtcFileSend(e, t) {
  if (!(await phoneAllowedUi())) return;
  if (privacyOn || !e) return;
  if (!(await confirmBeforeNewQrShare())) return;
  ((spMultiItems = []),
    (spMultiZipCache = null),
    $("#spMultiBar") && ($("#spMultiBar").hidden = !0));
  const a = ++spFlowTok;
  ((spLastReq = null),
    (spLastFile = { file: e, filename: t || e.name }),
    stopSpWatchers());
  const s = $("#sendPhoneModal");
  s &&
    (applyTranslations(),
    hideAllSpBoxes(),
    $("#spModalKicker") &&
      ($("#spModalKicker").textContent = tKey("spSetupKicker")),
    $("#spModalTitle") &&
      ($("#spModalTitle").textContent = t || e.name || tKey("sendPhoneTitle")),
    $("#spTroubleBox") && ($("#spTroubleBox").hidden = !0),
    $("#spStageLabel") &&
      ($("#spStageLabel").textContent = tKey("spPreparing")),
    $("#spStageBox") && ($("#spStageBox").hidden = !1),
    (s.hidden = !1),
    syncSpBgBar(),
    await startBackgroundWebRtcShare({ file: e, filename: t || e.name }, a));
}
async function openSendToPhone(e) {
  if (!(await phoneAllowedUi())) return;
  if (privacyOn) return;
  if (!(await confirmBeforeNewQrShare())) return;
  ((spMultiItems = []),
    (spMultiZipCache = null),
    $("#spMultiBar") && ($("#spMultiBar").hidden = !0));
  const t = ++spFlowTok;
  ((spLastReq = e), (spLastFile = null), stopSpWatchers());
  const a = $("#sendPhoneModal");
  if (a) {
    (applyTranslations(),
      hideAllSpBoxes(),
      $("#spModalKicker") &&
        ($("#spModalKicker").textContent = tKey("spSetupKicker")),
      $("#spModalTitle") &&
        ($("#spModalTitle").textContent =
          (e && e.filename) || tKey("sendPhoneTitle")),
      $("#spTroubleBox") && ($("#spTroubleBox").hidden = !0),
      $("#spStageLabel") &&
        ($("#spStageLabel").textContent = tKey("spPreparing")),
      $("#spStageBox") && ($("#spStageBox").hidden = !1),
      (a.hidden = !1),
      syncSpBgBar());
    try {
      const a = (e && e.filename) || "video.mp4",
        s =
          e && e.id
            ? await send({
                type: "resolveJobFile",
                id: e.id,
                bulk: !!e.bulk,
              }).catch(() => null)
            : null;
      if (t !== spFlowTok || privacyOn) return;
      const n = await findMatchingVaultKey(e, s);
      if (t !== spFlowTok || privacyOn) return;
      if (n)
        return void (await startBackgroundWebRtcShare(
          { vaultKey: n, filename: (s && s.filename) || a },
          t,
        ));
      (hideAllSpBoxes(),
        $("#spPickerTitle") &&
          ($("#spPickerTitle").textContent =
            `Choose "${a}" from your computer`),
        $("#spPickerBox") && ($("#spPickerBox").hidden = !1));
    } catch (e) {
      t !== spFlowTok ||
        privacyOn ||
        showSpErrorCard((e && e.message) || tKey("spGenericErr"));
    }
  }
}
async function openBatchPagesSendToPhone(e, t = -1, a = 1080) {
  if (!(await phoneAllowedUi())) return;
  if (privacyOn || !Array.isArray(e) || !e.length) return;
  const s = e.filter((e) => e && /^https?:\/\//i.test(e.pageUrl || ""));
  if (!s.length) return;
  if (!(await confirmBeforeNewQrShare())) return;
  const n = ++spFlowTok;
  if (spStagingId) {
    const e = spStagingId;
    ((spStagingId = ""),
      send({ type: "rtcCancelStage", stageId: e }).catch(() => {}));
  }
  ((spMultiItems = []),
    (spMultiZipCache = null),
    (spLastReq = null),
    (spLastFile = null),
    (spDirectFallbackCtx = null),
    $("#spMultiBar") && ($("#spMultiBar").hidden = !0),
    stopSpWatchers(),
    hideAllSpBoxes(),
    applyTranslations());
  const o = "bstg_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
  spStagingId = o;
  const r = $("#sendPhoneModal");
  if (!r) return;
  ($("#spModalKicker") &&
    ($("#spModalKicker").textContent =
      `Bulk Phone Transfer (${s.length} videos)`),
    $("#spModalTitle") &&
      ($("#spModalTitle").textContent = `${s.length} video(s) selected`),
    $("#spTroubleBox") && ($("#spTroubleBox").hidden = !0),
    $("#spStageLabel") &&
      ($("#spStageLabel").textContent =
        `Preparing 1/${s.length} video for phone…`),
    $("#spStageProgFill") && ($("#spStageProgFill").style.width = "0%"),
    $("#spStageProgWrap") && ($("#spStageProgWrap").hidden = !1),
    $("#spStageHint") && ($("#spStageHint").hidden = !1),
    $("#spStageCancelBtn") && ($("#spStageCancelBtn").hidden = !1),
    $("#spStageBox") && ($("#spStageBox").hidden = !1),
    (r.hidden = !1));
  const i =
    "undefined" != typeof SnaglyWebRTC
      ? await SnaglyWebRTC.getReceiverBase()
      : ("undefined" != typeof CONFIG && CONFIG.RECEIVER_BASE_URL) || "";
  if (n !== spFlowTok || privacyOn) return;
  const l = await send({
    type: "rtcStageBatchPages",
    stageId: o,
    pages: s,
    tabId: Number.isInteger(t) ? t : -1,
    quality: Number(a) || 1080,
    receiverBase: i,
  }).catch((e) => ({
    ok: !1,
    error: (e && e.message) || tKey("spGenericErr"),
  }));
  if (n !== spFlowTok || privacyOn) return;
  if (((spStagingId = ""), !(l && l.ok && l.state && l.state.shareUrl))) {
    if (l && l.aborted) return;
    return void showSpErrorCard((l && l.error) || tKey("spGenericErr"));
  }
  const d = l.state;
  ((spActiveRoom = d.room || ""),
    (spCurrentQrUrl = d.shareUrl || ""),
    (spLastRtcState = d),
    syncSpBgBar(),
    Array.isArray(d.itemsMeta) &&
      d.itemsMeta.length > 1 &&
      ((spMultiItems = d.itemsMeta.map((e, t) => ({
        id: "bstg_" + t,
        filename: e.filename || "Video " + (t + 1) + ".mp4",
        tempOpfsKey: e.tempOpfsKey || "",
        vaultKey: e.vaultKey || "",
      }))),
      (spMultiMode = "zip" === d.mode ? "zip" : "queue"),
      (spMultiIndex = Number(d.fileIndex) || 0)),
    syncSpMultiUI(),
    hideAllSpBoxes(),
    $("#spModalKicker") &&
      ($("#spModalKicker").textContent =
        spMultiItems.length > 1
          ? `Batch QR (${spMultiIndex + 1}/${spMultiItems.length})`
          : tKey("spSetupKicker")),
    $("#spModalTitle") &&
      ($("#spModalTitle").textContent = d.filename || `${s.length} videos`),
    $("#spCopyUrlBtn") && ($("#spCopyUrlBtn").textContent = tKey("spCopyLink")),
    $("#spP2pProgWrap") && ($("#spP2pProgWrap").hidden = !0),
    $("#spP2pProgFill") && ($("#spP2pProgFill").style.width = "0%"),
    $("#spStatusText") &&
      (($("#spStatusText").textContent = d.message || tKey("spPointCamera")),
      ($("#spStatusText").className = "sp-status-line")),
    $("#spActiveBox") && ($("#spActiveBox").hidden = !1),
    $("#spUrlInp") && ($("#spUrlInp").value = d.shareUrl),
    await renderQrSvgInto($("#spQrWrap"), d.shareUrl));
}
((globalThis.__snaglySendToPhone = openSendToPhone),
  (globalThis.__snaglySendMultiToPhone = openMultiWebRtcShare),
  (globalThis.__snaglyStagePagesToPhone = openBatchPagesSendToPhone),
  $("#spMultiModeSeg") &&
    ($("#spMultiModeSeg").onclick = (e) => {
      const t = e.target.closest("button[data-spmode]");
      if (!t || !spMultiItems.length) return;
      const a = "zip" === t.dataset.spmode ? "zip" : "queue";
      if (a === spMultiMode) return;
      spMultiMode = a;
      const s = ++spFlowTok;
      "zip" === a ? launchSpMultiZip(s) : launchSpMultiItem(spMultiIndex, s);
    }),
  $("#spMultiList") &&
    ($("#spMultiList").onclick = (e) => {
      const t = e.target.closest("button[data-spidx]");
      t &&
        spMultiItems.length &&
        ((spMultiMode = "queue"),
        launchSpMultiItem(+t.dataset.spidx || 0, ++spFlowTok));
    }),
  $("#spMultiPrevBtn") &&
    ($("#spMultiPrevBtn").onclick = () => {
      spMultiIndex > 0 && launchSpMultiItem(spMultiIndex - 1, ++spFlowTok);
    }),
  $("#spMultiNextBtn") &&
    ($("#spMultiNextBtn").onclick = () => {
      spMultiIndex < spMultiItems.length - 1 &&
        launchSpMultiItem(spMultiIndex + 1, ++spFlowTok);
    }),
  $("#spCloseBtn") &&
    ($("#spCloseBtn").onclick = () => closeSendToPhoneModal(!1)),
  $("#spDoneBtn") &&
    ($("#spDoneBtn").onclick = () => closeSendToPhoneModal(!1)),
  $("#spDirectDoneBtn") &&
    ($("#spDirectDoneBtn").onclick = () => closeSendToPhoneModal(!1)),
  $("#spPickerCancelBtn") &&
    ($("#spPickerCancelBtn").onclick = () => closeSendToPhoneModal(!1)),
  $("#spBgOpenBtn") &&
    ($("#spBgOpenBtn").onclick = async () => {
      const e = await send({ type: "rtcGetStatus" }).catch(() => null),
        t = (e && e.state) || spLastRtcState;
      if (!isActiveRtcState(t))
        return ((spLastRtcState = null), void syncSpBgBar());
      ($("#sendPhoneModal") && ($("#sendPhoneModal").hidden = !1),
        applyBackgroundRtcState(t));
    }),
  $("#spBgStopBtn") &&
    ($("#spBgStopBtn").onclick = () => stopActiveQrShare(!1)),
  $("#spFilePickBtn") &&
    $("#spFilePickInp") &&
    (($("#spFilePickBtn").onclick = () => {
      IS_POPUP
        ? send({
            type: "openPickFileWindow",
            filename: (spLastReq && spLastReq.filename) || "",
          }).catch(() => {})
        : (($("#spFilePickInp").value = ""), $("#spFilePickInp").click());
    }),
    ($("#spFilePickInp").onchange = async (e) => {
      const t = [...(e.target.files || [])];
      if (1 === t.length) {
        const e = t[0],
          a = ++spFlowTok;
        ((spMultiItems = []),
          (spLastFile = {
            file: e,
            filename: (spLastReq && spLastReq.filename) || e.name,
          }),
          hideAllSpBoxes(),
          $("#spStageLabel") &&
            ($("#spStageLabel").textContent = tKey("spPreparing")),
          $("#spStageBox") && ($("#spStageBox").hidden = !1),
          await startBackgroundWebRtcShare(
            { file: e, filename: spLastFile.filename },
            a,
          ));
      } else
        t.length > 1 &&
          (await openMultiWebRtcShare(
            t.map((e, t) => ({
              id: "pick_" + Date.now() + "_" + t,
              file: e,
              filename: e.name,
              bytes: e.size,
            })),
          ));
    })),
  $("#spStageCancelBtn") &&
    ($("#spStageCancelBtn").onclick = () => stopActiveQrShare(!1)),
  $("#spDirectVaultFallbackBtn") &&
    ($("#spDirectVaultFallbackBtn").onclick = async () => {
      const e = spDirectFallbackCtx;
      e && e.entry && !e.entry.drm
        ? await openPreDownloadSendToPhone(e.entry, e.opt, e.cardEl, e.btn, !0)
        : (await closeSendToPhoneModal(!1),
          e &&
            e.entry &&
            (await onDownload(e.entry, e.opt, e.cardEl, e.btn, {
              forceVault: !0,
              forceImmediate: !0,
            }),
            setDlSubView("downloads"),
            show("vDl"),
            showToast(
              "Downloading to Extension Vault. Click 📱 Send to Phone once finished.",
            )));
    }),
  $("#spErrVaultBtn") &&
    ($("#spErrVaultBtn").onclick = async () => {
      const e = spDirectFallbackCtx;
      (await closeSendToPhoneModal(),
        e &&
          e.entry &&
          (await onDownload(e.entry, e.opt, e.cardEl, e.btn, {
            forceVault: !0,
            forceImmediate: !0,
          }),
          setDlSubView("downloads"),
          show("vDl"),
          showToast(
            "Downloading to Extension Vault. Click 📱 Send to Phone once finished.",
          )));
    }),
  $("#spErrDirectBtn") &&
    ($("#spErrDirectBtn").onclick = () => {
      const e = spDirectFallbackCtx;
      e && e.entry && openDirectUrlQrFallback(e.entry, e.opt, e.cardEl, e.btn);
    }),
  $("#spDirectCopyBtn") &&
    ($("#spDirectCopyBtn").onclick = async () => {
      const e = $("#spDirectUrlInp") ? $("#spDirectUrlInp").value : "";
      if (e)
        try {
          await navigator.clipboard.writeText(e);
          const t = $("#spDirectCopyBtn");
          t &&
            ((t.textContent = tKey("spLinkCopied")),
            setTimeout(() => {
              t.textContent = tKey("spDirectCopyBtn");
            }, 1800));
        } catch {}
    }),
  $("#spCopyUrlBtn") &&
    ($("#spCopyUrlBtn").onclick = async () => {
      const e = $("#spUrlInp") ? $("#spUrlInp").value : "";
      if (e)
        try {
          await navigator.clipboard.writeText(e);
          const t = $("#spCopyUrlBtn");
          t &&
            ((t.textContent = tKey("spLinkCopied")),
            setTimeout(() => {
              t.textContent = tKey("spCopyLink");
            }, 1800));
        } catch {}
    }),
  $("#spTroubleLink") &&
    ($("#spTroubleLink").onclick = () => {
      const e = $("#spTroubleBox");
      e && (e.hidden = !e.hidden);
    }),
  $("#spRetryBtn") &&
    ($("#spRetryBtn").onclick = () => {
      spMultiItems.length > 1
        ? startMultiWebRtcShare(spMultiMode, spMultiIndex, ++spFlowTok)
        : spDirectFallbackCtx && spDirectFallbackCtx.entry
          ? openPreDownloadSendToPhone(
              spDirectFallbackCtx.entry,
              spDirectFallbackCtx.opt,
              spDirectFallbackCtx.cardEl,
              spDirectFallbackCtx.btn,
            )
          : spLastFile && spLastFile.file
            ? openWebRtcFileSend(spLastFile.file, spLastFile.filename)
            : spLastReq && openSendToPhone(spLastReq);
    }),
  $("#sendPhoneModal") &&
    ($("#sendPhoneModal").onclick = (e) => {
      e.target === $("#sendPhoneModal") && closeSendToPhoneModal();
    }),
  window.addEventListener("keydown", (e) => {
    if ("Escape" === e.key) {
      if (
        $("#videoStudioModal") &&
        !$("#videoStudioModal").hidden &&
        "function" == typeof closeVideoStudio
      )
        return (e.preventDefault(), void closeVideoStudio());
      $("#sendPhoneModal") &&
        !$("#sendPhoneModal").hidden &&
        (e.preventDefault(), closeSendToPhoneModal());
    }
  }),
  window.addEventListener("cs-privacy", (e) => {
    e.detail &&
      e.detail.privacyOn &&
      (closeSendToPhoneModal(!0),
      "function" == typeof closeVideoStudio && closeVideoStudio());
  }));
let stState = null;
function stLoadWmImage(e) {
  if (!stState) return;
  if (!e) return ((stState.wmLogoImg = null), void drawStudioStage());
  const t = new Image();
  ((t.onload = () => {
    stState && ((stState.wmLogoImg = t), drawStudioStage());
  }),
    (t.onerror = () => {
      stState && (stState.wmLogoImg = null);
    }),
    (t.src = e));
}
function stCurTime() {
  if (!stState) return 0;
  const e = $("#stVideo");
  return "entry" !== stState.kind && e && e.readyState >= 1
    ? e.seeking && Number.isFinite(stState.seekTarget)
      ? stState.seekTarget
      : Number(e.currentTime) || 0
    : Number(stState.simTime) || 0;
}
function stSetTime(e) {
  if (!stState) return;
  const t = Math.max(0.1, stState.dur || 10),
    a = Math.max(0, Math.min(t, Number(e) || 0)),
    s = $("#stVideo");
  ("entry" !== stState.kind && s && s.readyState >= 1
    ? ((stState.seekTarget = a), (s.currentTime = a), drawStudioStage())
    : ((stState.simTime = a), drawStudioStage()),
    stSyncTransportUI());
}
function stSyncTransportUI() {
  if (!stState) return;
  const e = stCurTime(),
    t = Math.max(0.1, stState.dur || 10);
  ($("#stTimeLbl") &&
    ($("#stTimeLbl").textContent = `${fmtDur(e)} / ${fmtDur(t)}`),
    $("#stSeek") && ($("#stSeek").value = String(Math.round((e / t) * 1e3))));
  const a = $("#stVideo");
  if ($("#stPlayBtn")) {
    const e = "entry" !== stState.kind && a && !a.paused && !a.ended;
    $("#stPlayBtn").textContent = e ? "⏸ Pause" : "▶ Play";
  }
}
function stSyncAllControls() {
  if (!stState) return;
  const e = stState;
  $("#stRatioSeg") &&
    $("#stRatioSeg")
      .querySelectorAll("button[data-ratio]")
      .forEach((t) => {
        t.setAttribute("aria-checked", String(t.dataset.ratio === e.ratio));
      });
  const t = "original" !== e.ratio;
  let __slackX = !1,
    __slackY = !1;
  if (t && "undefined" != typeof Muxer && Muxer.computeAspectCrop) {
    const a = 90 === e.rotateDeg || 270 === e.rotateDeg ? e.videoH : e.videoW,
      s = 90 === e.rotateDeg || 270 === e.rotateDeg ? e.videoW : e.videoH,
      n = Muxer.computeAspectCrop(a, s, e.ratio, 0.5, 0.5);
    ((__slackX = n.srcW - n.outW > 2), (__slackY = n.srcH - n.outH > 2));
  } else t && (__slackX = !0);
  if (
    ($("#stPanWrap") &&
      ($("#stPanWrap").hidden = !(t && (__slackX || __slackY))),
    $("#stPan") &&
      ($("#stPan").value = String(
        Math.round(
          100 * (__slackY && !__slackX ? (e.pan?.y ?? 0.5) : (e.pan?.x ?? 0.5)),
        ),
      )),
    $("#stFlipHBtn") && $("#stFlipHBtn").classList.toggle("on", !!e.flipH),
    $("#stOrientLbl"))
  ) {
    const t = 90 === e.rotateDeg || 270 === e.rotateDeg ? e.videoH : e.videoW,
      a = 90 === e.rotateDeg || 270 === e.rotateDeg ? e.videoW : e.videoH,
      s =
        "undefined" != typeof Muxer && Muxer.computeAspectCrop
          ? Muxer.computeAspectCrop(t, a, e.ratio, e.pan.x, e.pan.y)
          : { outW: t, outH: a };
    $("#stOrientLbl").textContent =
      `${e.rotateDeg}°${e.flipH ? " · Flip" : ""} · ${s.outW}×${s.outH}`;
  }
  ($("#stTrimStart") && ($("#stTrimStart").value = fmtDur(e.trimStart)),
    $("#stTrimEnd") && ($("#stTrimEnd").value = fmtDur(e.trimEnd)),
    $("#stSplitChk") && ($("#stSplitChk").checked = 30 === Number(e.splitSec)));
  const a = e.wm || {
    enabled: !1,
    text: "",
    logoDataUrl: "",
    pos: "br",
    size: "md",
    opacity: 0.85,
  };
  ($("#stWmEnabled") && ($("#stWmEnabled").checked = !!a.enabled),
    $("#stWmText") &&
      document.activeElement !== $("#stWmText") &&
      ($("#stWmText").value = a.text || ""),
    $("#stWmPos") && ($("#stWmPos").value = a.pos || "br"),
    $("#stWmSize") && ($("#stWmSize").value = a.size || "md"));
  const s = Math.round(100 * (Number.isFinite(+a.opacity) ? +a.opacity : 0.85));
  if (
    ($("#stWmOpacity") && ($("#stWmOpacity").value = String(s)),
    $("#stWmOpacityVal") && ($("#stWmOpacityVal").textContent = s + "%"),
    $("#stWmLogoPrev") &&
      (a.logoDataUrl
        ? (($("#stWmLogoPrev").src = a.logoDataUrl),
          ($("#stWmLogoPrev").hidden = !1))
        : (($("#stWmLogoPrev").hidden = !0),
          $("#stWmLogoPrev").removeAttribute("src"))),
    $("#stWmClearLogo") && ($("#stWmClearLogo").hidden = !a.logoDataUrl),
    $("#stTrimLocalNote"))
  ) {
    const t =
      (e.ratio && "original" !== e.ratio) ||
      !!((Number(e.rotateDeg) || 0) % 360 || e.flipH) ||
      30 === Number(e.splitSec) ||
      (e.dur > 1 && (e.trimStart > 0.2 || e.trimEnd < e.dur - 0.2)) ||
      !(!e.wm || !e.wm.enabled || (!e.wm.text && !e.wm.logoDataUrl));
    $("#stTrimLocalNote").hidden = !t;
  }
  ($("#stExportBtn") &&
    ($("#stExportBtn").textContent =
      "entry" === e.kind ? "Apply Edits to Card" : "Process & Save MP4"),
    "wm" !== e.subTab && (e.subTab = "xform"),
    $("#stSubTabs") &&
      $("#stSubTabs")
        .querySelectorAll("button[data-sttab]")
        .forEach((t) => {
          t.classList.toggle("on", t.dataset.sttab === e.subTab);
        }),
    $("#stPaneXform") && ($("#stPaneXform").hidden = "xform" !== e.subTab),
    $("#stPaneWm") && ($("#stPaneWm").hidden = "wm" !== e.subTab));
}
function stGetStageLayout() {
  if (!stState) return null;
  const e = stState,
    t = Math.max(
      16,
      90 === e.rotateDeg || 270 === e.rotateDeg ? e.videoH : e.videoW,
    ),
    a = Math.max(
      16,
      90 === e.rotateDeg || 270 === e.rotateDeg ? e.videoW : e.videoH,
    ),
    s = Math.min(540 / t, 228 / a),
    n = Math.max(24, Math.round(t * s)),
    o = Math.max(24, Math.round(a * s)),
    r =
      "undefined" != typeof Muxer && Muxer.computeAspectCrop
        ? Muxer.computeAspectCrop(t, a, e.ratio, e.pan.x, e.pan.y)
        : { cropX: 0, cropY: 0, outW: t, outH: a, srcW: t, srcH: a };
  return {
    cw: n,
    ch: o,
    rotW: t,
    rotH: a,
    cropRect: {
      x: (r.cropX / t) * n,
      y: (r.cropY / a) * o,
      w: (r.outW / t) * n,
      h: (r.outH / a) * o,
    },
  };
}
function drawStudioStage() {
  if (!stState) return;
  const e = $("#stCanvas");
  if (!e) return;
  const t = stGetStageLayout();
  if (!t) return;
  const { cw: a, ch: s, cropRect: n } = t;
  (e.width === a && e.height === s) || ((e.width = a), (e.height = s));
  const o = e.getContext("2d");
  (o.clearRect(0, 0, a, s), (o.fillStyle = "#0b0f17"), o.fillRect(0, 0, a, s));
  const r = $("#stVideo"),
    i = "entry" !== stState.kind && r && r.readyState >= 2,
    l =
      !i &&
      stState.thumbImg &&
      stState.thumbImg.complete &&
      stState.thumbImg.naturalWidth > 0,
    d = i ? r : l ? stState.thumbImg : null;
  if (d) {
    (o.save(),
      o.translate(a / 2, s / 2),
      stState.flipH && o.scale(-1, 1),
      stState.rotateDeg && o.rotate((stState.rotateDeg * Math.PI) / 180));
    const e = 90 === stState.rotateDeg || 270 === stState.rotateDeg ? s : a,
      t = 90 === stState.rotateDeg || 270 === stState.rotateDeg ? a : s;
    if (d === stState.thumbImg && d.naturalWidth > 0 && d.naturalHeight > 0) {
      const a = Math.min(e / d.naturalWidth, t / d.naturalHeight),
        s = d.naturalWidth * a,
        n = d.naturalHeight * a;
      o.drawImage(d, -s / 2, -n / 2, s, n);
    } else o.drawImage(d, -e / 2, -t / 2, e, t);
    o.restore();
  } else
    ((o.fillStyle = "#182030"),
      o.fillRect(0, 0, a, s),
      (o.fillStyle = "#9aa7bd"),
      (o.font = "600 13px system-ui, sans-serif"),
      (o.textAlign = "center"),
      (o.textBaseline = "middle"),
      o.fillText(
        `${stState.videoW}×${stState.videoH} Stream Preview`,
        a / 2,
        s / 2,
      ));
  const c = stState.wm;
  if (c && c.enabled && (c.text || stState.wmLogoImg)) {
    const e = Math.min(n.w, n.h),
      t = "lg" === c.size ? 1.35 : "sm" === c.size ? 0.78 : 1,
      a = Math.max(10, Math.round(0.038 * e * t)),
      s = Math.max(14, Math.round(0.088 * e * t)),
      r = Math.max(8, Math.round(0.032 * e)),
      i = Math.max(4, Math.round(0.45 * a));
    (o.save(),
      (o.globalAlpha = Number.isFinite(+c.opacity)
        ? Math.max(0.1, Math.min(1, +c.opacity))
        : 0.85),
      (o.font = `700 ${a}px system-ui, -apple-system, sans-serif`));
    const l = String(c.text || "").trim(),
      d = l ? Math.ceil(o.measureText(l).width) : 0;
    let u = 0,
      p = 0;
    if (
      stState.wmLogoImg &&
      stState.wmLogoImg.width &&
      stState.wmLogoImg.height
    ) {
      const e = stState.wmLogoImg.width / stState.wmLogoImg.height;
      e >= 1
        ? ((u = s), (p = Math.max(8, Math.round(s / e))))
        : ((p = s), (u = Math.max(8, Math.round(s * e))));
    }
    const m = u + (u && d ? i : 0) + d,
      h = Math.max(p, l ? Math.round(1.2 * a) : 0);
    let g = n.x + n.w - r - m,
      f = n.y + n.h - r - h;
    ("tl" === c.pos
      ? ((g = n.x + r), (f = n.y + r))
      : "tr" === c.pos
        ? ((g = n.x + n.w - r - m), (f = n.y + r))
        : "bl" === c.pos
          ? ((g = n.x + r), (f = n.y + n.h - r - h))
          : "c" === c.pos &&
            ((g = Math.round(n.x + (n.w - m) / 2)),
            (f = Math.round(n.y + (n.h - h) / 2))),
      u &&
        p &&
        o.drawImage(stState.wmLogoImg, g, f + Math.round((h - p) / 2), u, p),
      l &&
        ((o.textAlign = "left"),
        (o.textBaseline = "middle"),
        (o.lineWidth = Math.max(2, Math.round(0.16 * a))),
        (o.lineJoin = "round"),
        (o.strokeStyle = "rgba(0,0,0,0.8)"),
        o.strokeText(l, g + u + (u ? i : 0), f + Math.round(h / 2)),
        (o.fillStyle = "#ffffff"),
        o.fillText(l, g + u + (u ? i : 0), f + Math.round(h / 2))),
      o.restore());
  }
  "original" !== stState.ratio &&
    (o.save(),
    (o.fillStyle = "rgba(0,0,0,0.56)"),
    o.beginPath(),
    o.rect(0, 0, a, s),
    o.rect(n.x, n.y, n.w, n.h),
    o.fill("evenodd"),
    (o.strokeStyle = "#ffffff"),
    (o.lineWidth = 1.5),
    o.strokeRect(n.x + 0.5, n.y + 0.5, n.w - 1, n.h - 1),
    o.restore());
}
function closeVideoStudio() {
  if (stState) {
    stState.rafId && cancelAnimationFrame(stState.rafId);
    const e = $("#stVideo");
    if (e)
      try {
        (e.pause(), e.removeAttribute("src"), e.load());
      } catch {}
    if (stState.objectUrl)
      try {
        URL.revokeObjectURL(stState.objectUrl);
      } catch {}
  }
  ((stState = null),
    $("#videoStudioModal") && ($("#videoStudioModal").hidden = !0));
}
async function openVideoStudio(e) {
  if (privacyOn || !e) return;
  closeVideoStudio();
  const t = $("#videoStudioModal");
  if (!t) return;
  const a =
      savePrefs && savePrefs.watermarkPrefs
        ? { ...savePrefs.watermarkPrefs }
        : { ...SavePrefs.DEFAULT_WATERMARK },
    s = {
      kind: e.kind,
      entry: e.entry || null,
      cardEl: e.cardEl || null,
      vaultKey: e.vaultKey || "",
      file: e.file || null,
      name: e.name || (e.entry && getEditedName(e.entry)) || "video.mp4",
      objectUrl: "",
      videoW: 1280,
      videoH: 720,
      dur: 30,
      simTime: 0,
      seekTarget: null,
      ratio: "original",
      pan: { x: 0.5, y: 0.5 },
      rotateDeg: 0,
      flipH: !1,
      trimStart: 0,
      trimEnd: 30,
      splitSec: 0,
      wm: a,
      subTab: "xform",
      rafId: 0,
      thumbImg: null,
      wmLogoImg: null,
    };
  if ("entry" === s.kind && s.entry) {
    const e = s.entry,
      t = (e.q && e.q[0]) || e,
      a = t.h || e.h || 720,
      n = (t.w || e.w || 0) > 0,
      o = (t.h || e.h || 0) > 0;
    ((s.videoW = n ? t.w || e.w : Math.round((16 * a) / 9)),
      (s.videoH = o ? t.h || e.h : a),
      (s.dur = Math.max(1, Number(e.dur) || 60)),
      (s.ratio = cardRatioMap.get(e.key) || "original"),
      (s.pan = { ...(cardCropPan.get(e.key) || { x: 0.5, y: 0.5 }) }),
      (s.rotateDeg = cardRotateMap.get(e.key) || 0),
      (s.flipH = cardFlipSet.has(e.key)),
      (s.splitSec = cardSplitSet.has(e.key) ? 30 : 0));
    const r = cardWatermarkMap.get(e.key);
    r && (s.wm = { ...r });
    const i = trimState.get(e.key);
    ((s.trimStart = i && i.on ? i.start : 0),
      (s.trimEnd = i && i.on ? i.end : s.dur),
      e.thumb &&
        resolveSafeThumbUrl(e.thumb).then((e) => {
          if (!e || stState !== s) return;
          const t = new Image();
          ((t.onload = () => {
            stState === s &&
              ((s.thumbImg = t),
              (!n || !o) &&
                t.naturalWidth > 0 &&
                t.naturalHeight > 0 &&
                ((s.videoW = t.naturalWidth),
                (s.videoH = t.naturalHeight),
                stSyncAllControls()),
              drawStudioStage());
          }),
            (t.src = e));
        }));
  } else {
    let e = s.file;
    if ("vault" === s.kind && s.vaultKey)
      try {
        const t = await navigator.storage.getDirectory(),
          a = await t.getDirectoryHandle("vault", { create: !1 }),
          n = await a.getFileHandle(s.vaultKey, { create: !1 });
        ((e = await n.getFile()), (s.file = e));
      } catch {
        return void showToast("Could not open Vault file in Studio.");
      }
    if (!e) return;
    s.objectUrl = URL.createObjectURL(e);
    const t = $("#stVideo");
    t &&
      ((t.src = s.objectUrl),
      (t.onloadedmetadata = () => {
        stState === s &&
          ((s.videoW = t.videoWidth || 1280),
          (s.videoH = t.videoHeight || 720),
          (s.dur = Math.max(0.5, Number(t.duration) || 30)),
          (s.trimStart = 0),
          (s.trimEnd = s.dur),
          stSyncAllControls(),
          stSyncTransportUI(),
          drawStudioStage());
      }),
      (t.onseeked = () => {
        stState === s &&
          ((s.seekTarget = null), stSyncTransportUI(), drawStudioStage());
      }),
      (t.ontimeupdate = () => {
        stState === s && (stSyncTransportUI(), drawStudioStage());
      }),
      (t.onended = () => {
        stState === s && stSyncTransportUI();
      }));
  }
  ((stState = s),
    $("#stModalKicker") &&
      ($("#stModalKicker").textContent =
        "entry" === s.kind
          ? "Stream Studio"
          : "vault" === s.kind
            ? "Vault Studio"
            : "Local Video Studio"),
    $("#stModalTitle") && ($("#stModalTitle").textContent = s.name),
    s.wm && s.wm.logoDataUrl && stLoadWmImage(s.wm.logoDataUrl),
    stSyncAllControls(),
    stSyncTransportUI(),
    (t.hidden = !1),
    drawStudioStage());
}
($("#stCloseBtn") && ($("#stCloseBtn").onclick = () => closeVideoStudio()),
  $("#videoStudioModal") &&
    ($("#videoStudioModal").onclick = (e) => {
      e.target === $("#videoStudioModal") && closeVideoStudio();
    }),
  $("#stSubTabs") &&
    ($("#stSubTabs").onclick = (e) => {
      const t = e.target.closest("button[data-sttab]");
      t &&
        stState &&
        ((stState.subTab = t.dataset.sttab || "xform"), stSyncAllControls());
    }),
  $("#stPlayBtn") &&
    ($("#stPlayBtn").onclick = () => {
      if (!stState) return;
      const e = $("#stVideo");
      if ("entry" === stState.kind || !e)
        return showToast("Stream preview only; video plays after download.");
      if (e.paused || e.ended) {
        ((stState.seekTarget = null), e.play().catch(() => {}));
        const t = () => {
          !stState ||
            e.paused ||
            e.ended ||
            (drawStudioStage(),
            stSyncTransportUI(),
            (stState.rafId = requestAnimationFrame(t)));
        };
        stState.rafId = requestAnimationFrame(t);
      } else
        (e.pause(),
          stState.rafId && cancelAnimationFrame(stState.rafId),
          stSyncTransportUI(),
          drawStudioStage());
    }),
  $("#stSeek") &&
    ($("#stSeek").oninput = (e) => {
      if (!stState) return;
      stSetTime(
        Math.max(0, Math.min(1, (+e.target.value || 0) / 1e3)) *
          (stState.dur || 10),
      );
    }),
  $("#stRatioSeg") &&
    ($("#stRatioSeg").onclick = (e) => {
      const t = e.target.closest("button[data-ratio]");
      t &&
        stState &&
        ((stState.ratio = t.dataset.ratio || "original"),
        stSyncAllControls(),
        drawStudioStage());
    }),
  $("#stPan") &&
    ($("#stPan").oninput = (e) => {
      if (!stState) return;
      const t = Math.max(0, Math.min(1, (+e.target.value || 0) / 100));
      ((stState.pan.x = t),
        (stState.pan.y = t),
        drawStudioStage(),
        stSyncAllControls());
    }),
  $("#stRotLeftBtn") &&
    ($("#stRotLeftBtn").onclick = () => {
      stState &&
        ((stState.rotateDeg = (stState.rotateDeg + 270) % 360),
        stSyncAllControls(),
        drawStudioStage());
    }),
  $("#stRotRightBtn") &&
    ($("#stRotRightBtn").onclick = () => {
      stState &&
        ((stState.rotateDeg = (stState.rotateDeg + 90) % 360),
        stSyncAllControls(),
        drawStudioStage());
    }),
  $("#stFlipHBtn") &&
    ($("#stFlipHBtn").onclick = () => {
      stState &&
        ((stState.flipH = !stState.flipH),
        stSyncAllControls(),
        drawStudioStage());
    }),
  $("#stSplitChk") &&
    ($("#stSplitChk").onchange = (e) => {
      stState &&
        ((stState.splitSec = e.target.checked ? 30 : 0), stSyncAllControls());
    }),
  $("#stTrimStart") &&
    ($("#stTrimStart").onchange = (e) => {
      if (stState) {
        const t = parseTime(e.target.value);
        (null != t &&
          (stState.trimStart = Math.max(0, Math.min(t, stState.trimEnd - 0.5))),
          stSyncAllControls());
      }
    }),
  $("#stTrimEnd") &&
    ($("#stTrimEnd").onchange = (e) => {
      if (stState) {
        const t = parseTime(e.target.value);
        (null != t &&
          (stState.trimEnd = Math.min(
            stState.dur,
            Math.max(t, stState.trimStart + 0.5),
          )),
          stSyncAllControls());
      }
    }),
  $("#stWmEnabled") &&
    ($("#stWmEnabled").onchange = (e) => {
      stState &&
        ((stState.wm.enabled = !!e.target.checked),
        stSyncAllControls(),
        drawStudioStage());
    }),
  $("#stWmText") &&
    ($("#stWmText").oninput = (e) => {
      stState &&
        ((stState.wm.text = e.target.value || ""),
        stState.wm.text && (stState.wm.enabled = !0),
        stSyncAllControls(),
        drawStudioStage());
    }),
  $("#stWmPos") &&
    ($("#stWmPos").onchange = (e) => {
      stState && ((stState.wm.pos = e.target.value || "br"), drawStudioStage());
    }),
  $("#stWmSize") &&
    ($("#stWmSize").onchange = (e) => {
      stState &&
        ((stState.wm.size = e.target.value || "md"), drawStudioStage());
    }),
  $("#stWmOpacity") &&
    ($("#stWmOpacity").oninput = (e) => {
      if (!stState) return;
      const t = Math.max(15, Math.min(100, +e.target.value || 85));
      ((stState.wm.opacity = t / 100),
        $("#stWmOpacityVal") && ($("#stWmOpacityVal").textContent = t + "%"),
        drawStudioStage());
    }),
  $("#stWmLogoBtn") &&
    $("#stWmLogoInp") &&
    (($("#stWmLogoBtn").onclick = () => {
      (($("#stWmLogoInp").value = ""), $("#stWmLogoInp").click());
    }),
    ($("#stWmLogoInp").onchange = async (e) => {
      const t = e.target.files && e.target.files[0];
      if (t && stState)
        try {
          const e = await fileToResizedLogoDataUrl(t, 320);
          ((stState.wm.logoDataUrl = e),
            (stState.wm.enabled = !0),
            stSyncAllControls(),
            stLoadWmImage(e));
        } catch {
          showToast("Could not load watermark image.");
        }
    })),
  $("#stWmClearLogo") &&
    ($("#stWmClearLogo").onclick = () => {
      stState &&
        ((stState.wm.logoDataUrl = ""),
        (stState.wmLogoImg = null),
        stSyncAllControls(),
        drawStudioStage());
    }),
  $("#stWmSaveDefaultBtn") &&
    ($("#stWmSaveDefaultBtn").onclick = async () => {
      stState &&
        (await patchDefaultWatermark({ ...stState.wm }),
        showToast("Saved as default creator watermark."));
    }),
  $("#stExportBtn") &&
    ($("#stExportBtn").onclick = async () => {
      if (!stState) return;
      const e = stState;
      if ("entry" === e.kind && e.entry) {
        const t = e.entry.key;
        return (
          e.ratio && "original" !== e.ratio
            ? cardRatioMap.set(t, e.ratio)
            : cardRatioMap.set(t, "original"),
          cardCropPan.set(t, { ...e.pan }),
          e.rotateDeg
            ? cardRotateMap.set(t, e.rotateDeg)
            : cardRotateMap.delete(t),
          e.flipH ? cardFlipSet.add(t) : cardFlipSet.delete(t),
          30 === Number(e.splitSec)
            ? cardSplitSet.add(t)
            : cardSplitSet.delete(t),
          cardWatermarkMap.set(t, { ...e.wm }),
          e.entry.dur > 1 &&
            (e.trimStart > 0 || e.trimEnd < Math.round(e.entry.dur)) &&
            trimState.set(t, { on: !0, start: e.trimStart, end: e.trimEnd }),
          closeVideoStudio(),
          render(),
          void showToast("Studio edits applied, click Download to process.")
        );
      }
      const t = $("#stExportBtn");
      if (takeDlCooldown(t, 500)) {
        ((t.disabled = !0), (t.textContent = "Starting export…"));
        try {
          let a = "",
            s = "vault" === e.kind ? e.vaultKey : "",
            n =
              e.dur > 1 && (e.trimStart > 0.2 || e.trimEnd < e.dur - 0.2)
                ? {
                    start: e.trimStart,
                    end: e.trimEnd,
                    label: `${fmtDur(e.trimStart)}–${fmtDur(e.trimEnd)}`,
                  }
                : null,
            __sz = (e.file && e.file.size) || 0;
          const __say = (e) => {
              t.textContent = e;
            },
            __SP =
              "undefined" != typeof SnaglyStudioPrep ? SnaglyStudioPrep : null;
          if (__SP && e.file) {
            const P = await __SP.prepare(e.file, n, e.name, __say);
            P.preTrimmed &&
              ((s = ""),
              (n = P.clip),
              (__sz = P.file.size),
              (a = await __SP.stageToOpfs(P.file, __say)));
          }
          (!s &&
            !a &&
            e.file &&
            (a = __SP
              ? await __SP.stageToOpfs(e.file, __say)
              : await stagePickedFileToOpfs(e.file)),
            (t.textContent = "Starting export…"));
          const o = SavePrefs.cleanFile(
              (e.name || "video").replace(/\.[^.]+$/, ""),
            ),
            r = o + " (edited).mp4",
            l =
              e.wm && e.wm.enabled && (e.wm.text || e.wm.logoDataUrl)
                ? e.wm
                : null,
            d = await send({
              type: "startJob",
              tabId: -1,
              scheduleMode: "now",
              job: {
                id: "j" + Date.now(),
                kind: "local",
                ext: "mp4",
                sourceVaultKey: s,
                sourceTempKey: a,
                size: __sz,
                expectedDur: Math.round(n ? n.end - n.start : e.dur),
                clip: n,
                cropRatio: e.ratio || "original",
                cropPan: e.pan || { x: 0.5, y: 0.5 },
                rotateDeg: e.rotateDeg || 0,
                flipH: !!e.flipH,
                splitSec: 30 === Number(e.splitSec) ? 30 : 0,
                blurBoxes: [],
                watermark: l,
                noWatermark: !l,
                vault: !1,
                forceVault: !1,
                isTemp: !1,
                title: o + " (edited)",
                name: r,
                fallbackName: r,
                label: "Studio",
                conc: queueConcurrency,
              },
            });
          if (!d || !d.ok)
            return (
              showToast("Could not start Studio export."),
              (t.disabled = !1),
              void (t.textContent = "Process & Save MP4")
            );
          (closeVideoStudio(),
            setDlSubView("downloads"),
            show("vDl"),
            showToast("Video Studio job queued in Downloads."));
        } catch (err) {
          (showToast(
            err && "STUDIO_TOO_LARGE" === err.code
              ? "This video is too large to edit whole. Set Trim Start/End (MP4) to cut a part, then try again."
              : "Could not stage video for export.",
          ),
            (t.disabled = !1),
            (t.textContent = "Process & Save MP4"));
        }
      }
    }));
