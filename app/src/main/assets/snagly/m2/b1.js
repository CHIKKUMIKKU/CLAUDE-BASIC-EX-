const MAX_PER_TAB = 60,
  QUEUE_URL = "https://www.snagly.video/my-downloads",
  QUEUE_URL_PATTERNS = [
    "https://www.snagly.video/my-downloads*",
    "https://snagly.video/my-downloads*",
  ];
function isQueuePageUrl(e) {
  return /^https:\/\/(?:www\.)?snagly\.video\/my-downloads(?:[/?#]|$)/i.test(
    String(e || ""),
  );
}
let queueLock = Promise.resolve(),
  queueListLock = Promise.resolve(),
  webOnlyCleanupLock = Promise.resolve();
function closeExtensionUiForWebQueue() {
  chrome.runtime.sendMessage({ type: "cs:closeUiForWebQueue" }).catch(() => {});
  try {
    "side" === uiMode &&
      chrome.sidePanel &&
      ("function" == typeof chrome.sidePanel.close &&
        chrome.windows
          .getLastFocused()
          .then((e) => {
            e &&
              null != e.id &&
              chrome.sidePanel.close({ windowId: e.id }).catch(() => {});
          })
          .catch(() => {}),
      "function" == typeof chrome.sidePanel.setOptions &&
        (chrome.sidePanel
          .setOptions({ path: "p1.html", enabled: !1 })
          .catch(() => {}),
        setTimeout(() => {
          chrome.sidePanel
            .setOptions({ path: "p1.html", enabled: !0 })
            .catch(() => {});
        }, 220)));
  } catch {}
}
function openQueueTab(e = !0) {
  return Promise.resolve();
  return (
    (queueLock = queueLock
      .then(async () => {
        const { queueTabId: t } = await chrome.storage.session
            .get("queueTabId")
            .catch(() => ({})),
          a = await chrome.tabs
            .query({ url: QUEUE_URL_PATTERNS })
            .catch(() => []),
          r = new Set(
            (a || [])
              .map((e) => e && e.id)
              .filter((e) => Number.isInteger(e) && e >= 0),
          );
        if (Number.isInteger(t) && t >= 0)
          try {
            const e = await chrome.tabs.get(t);
            e && isQueuePageUrl(e.pendingUrl || e.url) && r.add(e.id);
          } catch {}
        let i = null;
        try {
          const e = await chrome.windows.getAll({ windowTypes: ["normal"] }),
            t = (e || []).find((e) => e && e.focused) || (e && e[0]);
          t && null != t.id && (i = t.id);
        } catch {}
        const s =
            null != i
              ? { windowId: i, url: QUEUE_URL, active: !0 }
              : { url: QUEUE_URL, active: !0 },
          o = await chrome.tabs.create(s);
        if (!o || !Number.isInteger(o.id) || o.id < 0) return;
        (await chrome.storage.session.set({ queueTabId: o.id }).catch(() => {}),
          null != o.windowId &&
            (await chrome.windows
              .update(o.windowId, { focused: !0 })
              .catch(() => {})));
        const n = [...r].filter((e) => e !== o.id);
        (n.length &&
          (await Promise.allSettled(
            n.map((e) =>
              chrome.tabs
                .sendMessage(e, { type: "snagly:suppressUnloadGuard" })
                .catch(() => {}),
            ),
          ),
          await Promise.allSettled(
            n.map((e) => chrome.tabs.remove(e).catch(() => {})),
          )),
          e && closeExtensionUiForWebQueue());
      })
      .catch(() => {})),
    queueLock
  );
}
let webOrphanTimer = null;
function webOrphanSoon() {
  (clearTimeout(webOrphanTimer),
    (webOrphanTimer = setTimeout(webOrphanCheck, 2500)));
}
async function webOrphanCheck() {
  try {
    const { snagly_queue: e = [] } =
      await chrome.storage.session.get("snagly_queue");
    let t = Array.isArray(e) && e.length > 0;
    if (!t) {
      const e = (await chrome.storage.local.get("jobs")).jobs || {};
      t = Object.values(e).some(
        (e) =>
          e &&
          e.webOnly &&
          ("running" === e.status ||
            "queued" === e.status ||
            "resolving" === e.status),
      );
    }
    if (!t) return;
    const a = await chrome.tabs.query({});
    if (a.some((e) => e && isQueuePageUrl(e.url || e.pendingUrl))) return;
    await cleanupWebOnlyOnQueueTabClose();
  } catch {}
}
function cleanupWebOnlyOnQueueTabClose() {
  return (
    (webOnlyCleanupLock = webOnlyCleanupLock
      .then(async () => {
        const e = await chrome.tabs
          .query({ url: QUEUE_URL_PATTERNS })
          .catch(() => []);
        if (e && e.length)
          return void (await chrome.storage.session
            .set({ queueTabId: e[0].id })
            .catch(() => {}));
        const t = [],
          a = [],
          r = [],
          i = [];
        await mutate((e) => {
          for (const [s, o] of Object.entries(e))
            if (o && o.webOnly) {
              if (
                (r.push(s), "running" === o.status || "queued" === o.status)
              ) {
                (singleCancelledIds.add(s), singlePausedIds.delete(s));
                for (const [e, t] of [...dlJobs]) t === s && i.push(e);
              }
              if (
                (o.vaultKey && t.push(o.vaultKey),
                o.audioVaultKey && t.push(o.audioVaultKey),
                !o.useVault && o.req && "sub" !== o.req.kind)
              ) {
                const e = o.req.resumeId || s;
                a.push("tmp_" + e + "." + (o.req.ext || "mp4"));
              }
              delete e[s];
            }
        });
        for (const e of i)
          (dlJobs.delete(e), await chrome.downloads.cancel(e).catch(() => {}));
        for (const e of r)
          toOffscreen({ type: "off:cancel", id: e }).catch(() => {});
        const s = new Set(r);
        if ("undefined" != typeof CSDB && CSDB.listVideos && CSDB.deleteVideo) {
          const e = await CSDB.listVideos().catch(() => []);
          for (const a of e)
            a &&
              (a.webOnly || s.has(a.id)) &&
              (a.vaultKey && t.push(a.vaultKey),
              a.audioVaultKey && t.push(a.audioVaultKey),
              await CSDB.deleteVideo(a.id).catch(() => {}));
        }
        ("function" == typeof globalThis.__csBulkClearWebOnly &&
          (await globalThis.__csBulkClearWebOnly().catch(() => {})),
          await chrome.storage.session
            .remove(["queueTabId", "snagly_queue"])
            .catch(() => {}),
          (t.length || a.length || r.length) &&
            toOffscreen({
              type: "off:deleteVault",
              keys: [...new Set(t)],
              tempKeys: [...new Set(a)],
              jobIds: r,
            }).catch(() => {}),
          updateActionAlertIcon().catch(() => {}),
          pumpQueue().catch(() => {}));
      })
      .catch(() => {})),
    webOnlyCleanupLock
  );
}
function queueUpsert(e, t, a = "Downloading") {
  return e
    ? ((queueListLock = queueListLock
        .then(async () => {
          const { snagly_queue: r = [] } =
              await chrome.storage.session.get("snagly_queue"),
            i = Array.isArray(r) ? [...r] : [],
            s = String(t || "Video").slice(0, 140),
            o = i.findIndex((t) => t && t.id === e);
          (o >= 0
            ? (i[o] = {
                id: e,
                name: s || i[o].name,
                status: String(a || "Downloading"),
              })
            : i.push({ id: e, name: s, status: String(a || "Downloading") }),
            await chrome.storage.session.set({ snagly_queue: i.slice(-50) }));
        })
        .catch(() => {})),
      queueListLock)
    : Promise.resolve();
}
function queueUpdateStatus(e, t) {
  return e
    ? ((queueListLock = queueListLock
        .then(async () => {
          const { snagly_queue: a = [] } =
            await chrome.storage.session.get("snagly_queue");
          if (!Array.isArray(a) || !a.length) return;
          let r = !1;
          const i = a.map((a) =>
            a && a.id === e && a.status !== t
              ? ((r = !0), { ...a, status: String(t || a.status) })
              : a,
          );
          r && (await chrome.storage.session.set({ snagly_queue: i }));
        })
        .catch(() => {})),
      queueListLock)
    : Promise.resolve();
}
function queueRemoveIds(e) {
  const t = new Set((Array.isArray(e) ? e : [e]).filter(Boolean));
  return t.size
    ? ((queueListLock = queueListLock
        .then(async () => {
          const { snagly_queue: e = [] } =
            await chrome.storage.session.get("snagly_queue");
          if (!Array.isArray(e) || !e.length) return;
          const a = e.filter((e) => e && !t.has(e.id));
          a.length !== e.length &&
            (await chrome.storage.session.set({ snagly_queue: a }));
        })
        .catch(() => {})),
      queueListLock)
    : Promise.resolve();
}
function queueRename(e, t) {
  return e && t
    ? ((queueListLock = queueListLock
        .then(async () => {
          const { snagly_queue: a = [] } =
            await chrome.storage.session.get("snagly_queue");
          if (!Array.isArray(a) || !a.length) return;
          const r = String(t).slice(0, 140);
          let i = !1;
          const s = a.map((t) =>
            t && t.id === e ? ((i = !0), { ...t, name: r }) : t,
          );
          i && (await chrome.storage.session.set({ snagly_queue: s }));
        })
        .catch(() => {})),
      queueListLock)
    : Promise.resolve();
}
function mapQueueStatus(e) {
  return "done" === e
    ? "Done"
    : "failed" === e || "error" === e
      ? "Failed"
      : "cancelled" === e
        ? "Cancelled"
        : "paused" === e
          ? "Paused"
          : "queued" === e
            ? "Queued"
            : "Downloading";
}
((globalThis.__csOpenQueueTab = openQueueTab),
  (globalThis.__csCloseUiForWebQueue = closeExtensionUiForWebQueue),
  (globalThis.__csQueuePush = queueUpsert),
  (globalThis.__csQueueUpdate = queueUpdateStatus),
  (globalThis.__csQueueRemove = queueRemoveIds),
  (globalThis.__csQueueRename = queueRename));
const PANEL = chrome.runtime.getURL("p1.html"),
  OFFSCREEN = chrome.runtime.getURL("p2.html");
let uiMode = "popup";
async function applyUiMode() {
  try {
    const e = await chrome.storage.local.get("uiMode");
    uiMode = "side" === e.uiMode ? "side" : "popup";
  } catch {}
  try {
    "side" === uiMode
      ? (await chrome.action.setPopup({ popup: "" }).catch(() => {}),
        await chrome.sidePanel
          .setPanelBehavior({ openPanelOnActionClick: !0 })
          .catch(() => {}))
      : (await chrome.sidePanel
          .setPanelBehavior({ openPanelOnActionClick: !1 })
          .catch(() => {}),
        await chrome.action
          .setPopup({ popup: PANEL + "?popup=1" })
          .catch(() => {}));
  } catch {}
}
async function openUi(e) {
  let t = e;
  if (!t)
    try {
      const e = await chrome.windows.getLastFocused();
      t = e && e.id;
    } catch {}
  if ("side" === uiMode) {
    try {
      return (await chrome.sidePanel.open(t ? { windowId: t } : {}), !0);
    } catch {}
    try {
      const [e] = await chrome.tabs.query(
        t ? { active: !0, windowId: t } : { active: !0, lastFocusedWindow: !0 },
      );
      if (e && e.id >= 0)
        return (await chrome.sidePanel.open({ tabId: e.id }), !0);
    } catch {}
    return !1;
  }
  try {
    return (await chrome.action.openPopup(t ? { windowId: t } : {}), !0);
  } catch {}
  return !1;
}
async function toggleBulkBarForTab(e) {
  let t = e;
  if (!t || !t.url)
    try {
      [t] = await chrome.tabs.query({ active: !0, lastFocusedWindow: !0 });
    } catch {}
  if (!t || !/^https?:\/\//i.test(t.url || ""))
    return { ok: !1, error: "Open a regular webpage first." };
  if (BlockedSites.matchUrl(t.url))
    return { ok: !1, error: "Bulk bar is disabled on this website." };
  let a = "";
  try {
    a = new URL(t.url).origin;
  } catch {
    return { ok: !1 };
  }
  const { bulk_sites: r = {} } = await chrome.storage.local.get("bulk_sites"),
    i = !(!0 === r[a]);
  return (
    (r[a] = i),
    await chrome.storage.local.set({ bulk_sites: r }),
    i &&
      t.id >= 0 &&
      chrome.scripting
        .executeScript({
          target: { tabId: t.id },
          files: ["m1/a8.js", "m8/h5.js"],
        })
        .catch(() => {}),
    { ok: !0, enabled: i, host: new URL(a).hostname }
  );
}
(applyUiMode(),
  chrome.storage.onChanged.addListener((e, t) => {
    "local" === t && e.uiMode && applyUiMode();
  }),
  (globalThis.__csOpenUi = openUi));
const vKey = (e) => "v_" + e,
  sKey = (e) => "s_" + e,
  bKey = (e) => "b_" + e,
  adKey = (e) => "ad_" + e,
  vimKey = (e) => "vim_" + e,
  ovKey = (e) => "ov_" + e,
  isWeb = (e) => /^https?:\/\//i.test(e || ""),
  getTab = (e) => chrome.tabs.get(e).catch(() => null),
  originOfUrl = (e) => {
    try {
      return isWeb(e) ? new URL(e).origin : "";
    } catch {
      return "";
    }
  },
  rememberedOrigins = new Set(),
  bulkOrigins = new Set(),
  scannedTabOrigins = new Map(),
  tabOriginCache = new Map(),
  bulkSniffTabIds = new Set();
let gateReadyResolved = !1;
function persistScannedTabs() {
  const e = {};
  for (const [t, a] of scannedTabOrigins)
    Number.isInteger(t) && t >= 0 && a && (e[String(t)] = a);
  return chrome.storage.session.set({ scanned_tabs: e }).catch(() => {});
}
const gateReady = Promise.all([
  chrome.storage.local
    .get(["remembered_sites", "bulk_sites"])
    .catch(() => ({})),
  chrome.storage.session.get("scanned_tabs").catch(() => ({})),
  chrome.tabs.query({}).catch(() => []),
])
  .then(([e, t, a]) => {
    rememberedOrigins.clear();
    for (const [t, a] of Object.entries((e && e.remembered_sites) || {}))
      !0 === a && originOfUrl(t) && rememberedOrigins.add(t);
    bulkOrigins.clear();
    for (const [t, a] of Object.entries((e && e.bulk_sites) || {}))
      !0 === a && originOfUrl(t) && bulkOrigins.add(t);
    scannedTabOrigins.clear();
    for (const [e, a] of Object.entries((t && t.scanned_tabs) || {})) {
      const t = Number(e);
      Number.isInteger(t) &&
        t >= 0 &&
        originOfUrl(a) &&
        scannedTabOrigins.set(t, a);
    }
    tabOriginCache.clear();
    for (const e of a || [])
      e &&
        e.id >= 0 &&
        isWeb(e.url) &&
        tabOriginCache.set(e.id, originOfUrl(e.url));
    gateReadyResolved = !0;
  })
  .catch(() => {
    gateReadyResolved = !0;
  });
function isOriginActiveAnywhere(e) {
  if (!e) return !1;
  return !0;
  if (rememberedOrigins.has(e) || bulkOrigins.has(e)) return !0;
  for (const t of scannedTabOrigins.values()) if (t === e) return !0;
  return !1;
}
function isOriginAllowedForTabSync(e, t) {
  if (t && BlockedSites.matchUrl(t)) return !1;
  if (Number.isInteger(e) && e >= 0 && bulkSniffTabIds.has(e)) return !0;
  const a = t
    ? originOfUrl(t)
    : (Number.isInteger(e) && tabOriginCache.get(e)) || "";
  return !!a;
}
async function isTabScanAllowed(e, t) {
  if (
    (await gateReady, Number.isInteger(e) && e >= 0 && bulkSniffTabIds.has(e))
  ) {
    const t = await getTab(e);
    return !t || !BlockedSites.matchUrl(t.url);
  }
  const a = Number.isInteger(e) && e >= 0 ? await getTab(e) : null,
    r = (a && a.url) || t || "";
  if (a && a.id >= 0) {
    const e = originOfUrl(a.url);
    e ? tabOriginCache.set(a.id, e) : tabOriginCache.delete(a.id);
  }
  if (!isWeb(r) || BlockedSites.matchUrl(r)) return !1;
  const i = originOfUrl(r);
  return !!i;
}
((globalThis.__csIsTabScanAllowed = isTabScanAllowed),
  (globalThis.__csIsSiteAllowedSync = isOriginAllowedForTabSync),
  (globalThis.__csRegisterBulkSniffTab = (e, t) => {
    !Number.isInteger(e) ||
      e < 0 ||
      (t ? bulkSniffTabIds.add(e) : bulkSniffTabIds.delete(e));
  }));
const parseConc = (e, t = 10) => {
  if ("" === e || null == e) return t;
  const a = Number(e);
  return Number.isFinite(a) && a >= 0 ? Math.floor(a) : t;
};
let privacyOn = !1,
  decoySession = !1,
  notifEnabled = !0,
  crashOptIn = !1,
  queueConcurrency = parseConc(CONFIG.QUEUE_CONCURRENCY, 10),
  speedLimitBps = CONFIG.SPEED_LIMIT_BPS || 0,
  siteCache = {},
  siteCacheTimer = null;
function siteHostKey(e) {
  try {
    const t = new URL(e).hostname.replace(/^www\./, "").toLowerCase();
    return (
      ("undefined" != typeof Detect && Detect.rootHost && Detect.rootHost(t)) ||
      t
    );
  } catch {
    return "";
  }
}
function getSiteCacheHint(e) {
  const t = siteHostKey(e);
  return t && siteCache[t] ? { ...siteCache[t] } : null;
}
function recordSiteCache(e, t = {}) {
  if (privacyOn || decoySession) return;
  const a = siteHostKey(e);
  if (!a || /^(localhost|\d+\.\d+\.\d+\.\d+)$/.test(a)) return;
  if ("undefined" != typeof BlockedSites && BlockedSites.matchUrl(e)) return;
  const r = siteCache[a] || {},
    i = {
      strategy: t.strategy || r.strategy || "",
      hasKvs: !(!t.hasKvs && !r.hasKvs),
      hasVimeo: !(!t.hasVimeo && !r.hasVimeo),
      hasSubs: !(!t.hasSubs && !r.hasSubs),
      hitCount: (r.hitCount || 0) + 1,
      updatedAt: Date.now(),
    };
  siteCache[a] = i;
  const s = Object.keys(siteCache);
  if (s.length > 150) {
    s.sort(
      (e, t) => (siteCache[e].updatedAt || 0) - (siteCache[t].updatedAt || 0),
    );
    for (let e = 0; e < s.length - 150; e++) delete siteCache[s[e]];
  }
  (clearTimeout(siteCacheTimer),
    (siteCacheTimer = setTimeout(() => {
      chrome.storage.local
        .set({ snagly_site_cache: siteCache })
        .catch(() => {});
    }, 600)));
}
chrome.storage.local
  .get("snagly_site_cache")
  .then((e) => {
    e &&
      e.snagly_site_cache &&
      "object" == typeof e.snagly_site_cache &&
      (siteCache = e.snagly_site_cache);
  })
  .catch(() => {});
let iconBitmapPromise = null;
function loadBaseIconBitmap() {
  return (
    iconBitmapPromise ||
      (iconBitmapPromise = fetch(chrome.runtime.getURL("icons/48.png"))
        .then((e) => e.blob())
        .then((e) => createImageBitmap(e))
        .catch((e) => {
          throw ((iconBitmapPromise = null), e);
        })),
    iconBitmapPromise
  );
}
async function hasSystemCancelledVideos() {
  try {
    const [{ jobs: e = {} }, { bulk_jobs: t = [] }] = await Promise.all([
      chrome.storage.local.get("jobs"),
      chrome.storage.local.get("bulk_jobs"),
    ]);
    return (
      !!Object.values(e).some(
        (e) => e && ("failed" === e.status || !!e.systemCancelled),
      ) ||
      (Array.isArray(t) &&
        t.some((e) => e && ("error" === e.status || !!e.systemCancelled)))
    );
  } catch {
    return !1;
  }
}
async function drawAlertDotIcon(e) {
  const t = await loadBaseIconBitmap(),
    a = new OffscreenCanvas(e, e).getContext("2d");
  (a.clearRect(0, 0, e, e), a.drawImage(t, 0, 0, e, e));
  const r = Math.max(3, Math.round(0.22 * e)),
    i = e - r - 1,
    s = r + 1;
  return (
    a.beginPath(),
    a.arc(i, s, r + 1.2, 0, 2 * Math.PI),
    (a.fillStyle = "#ffffff"),
    a.fill(),
    a.beginPath(),
    a.arc(i, s, r, 0, 2 * Math.PI),
    (a.fillStyle = "#ef4444"),
    a.fill(),
    a.getImageData(0, 0, e, e)
  );
}
let alertIconQueued = !1;
async function updateActionAlertIcon() {
  if (!privacyOn && !decoySession)
    try {
      if (await hasSystemCancelledVideos()) {
        const [e, t] = await Promise.all([
          drawAlertDotIcon(16),
          drawAlertDotIcon(32),
        ]);
        (await chrome.action.setIcon({ imageData: { 16: e, 32: t } }),
          await chrome.action.setTitle({
            title: "Snagly: Video cancelled by system (click to retry)",
          }));
      } else
        (await chrome.action.setIcon({
          path: {
            16: "icons/16.png",
            48: "icons/48.png",
            128: "icons/128.png",
          },
        }),
          await chrome.action.setTitle({
            title: "Snagly Video Downloader: Trim, Bulk & Private Vault",
          }));
    } catch {}
}
async function setToolbarDisguise(e) {
  try {
    e || privacyOn || decoySession
      ? (await chrome.action.setIcon({
          path: {
            16: "icons/16.png",
            48: "icons/48.png",
            128: "icons/128.png",
          },
        }),
        await chrome.action.setTitle({
          title: "Snagly Video Downloader: Trim, Bulk & Private Vault",
        }))
      : await updateActionAlertIcon();
  } catch {}
}
async function activatePanicLock(e = !0) {
  track("feature", { k: "panic_lock" });
  ((privacyOn = !0),
    (decoySession = !1),
    chrome.storage.session.set({ decoyMode: !1 }).catch(() => {}),
    await chrome.storage.local.set({ privacyMode: !0 }),
    clearAllBadges(),
    rebuildContextMenus(),
    await setToolbarDisguise(!0),
    e && chrome.runtime.sendMessage({ type: "cs:closePanel" }).catch(() => {}),
    chrome.tabs
      .query({})
      .then((e) => {
        for (const t of e)
          t.id >= 0 &&
            chrome.tabs
              .sendMessage(t.id, { type: "snagly:privacyUpdated" })
              .catch(() => {});
      })
      .catch(() => {}),
    chrome.runtime
      .getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })
      .then((e) => {
        if (e && e.length)
          return chrome.runtime.sendMessage({
            target: "offscreen",
            type: "off:rtcStopAll",
          });
      })
      .catch(() => {}),
    (lastKnownRtcState = null));
}
globalThis.__csRefreshAlertIcon = () => {
  alertIconQueued ||
    ((alertIconQueued = !0),
    setTimeout(() => {
      ((alertIconQueued = !1), updateActionAlertIcon().catch(() => {}));
    }, 80));
};
let lastKnownRtcState = null;
const settingsReady = Promise.all([
  chrome.storage.local.get([
    "privacyMode",
    "notifEnabled",
    "crashOptIn",
    "queueConcurrency",
    "speedLimitBps",
  ]),
  chrome.storage.session.get("decoyMode").catch(() => ({})),
])
  .then(([e, t]) => {
    ((privacyOn = !!e.privacyMode),
      (decoySession = !(!t || !t.decoyMode)),
      (notifEnabled = !1 !== e.notifEnabled),
      (crashOptIn = !!e.crashOptIn),
      (queueConcurrency = parseConc(
        e.queueConcurrency,
        parseConc(CONFIG.QUEUE_CONCURRENCY, 10),
      )),
      Number.isFinite(+e.speedLimitBps) &&
        (speedLimitBps = Math.max(0, +e.speedLimitBps)),
      (privacyOn || decoySession) && clearAllBadges(),
      setToolbarDisguise(privacyOn || decoySession),
      rebuildContextMenus());
  })
  .catch(() => {});
async function clearAllBadges() {
  const e = await chrome.tabs.query({}).catch(() => []);
  for (const t of e)
    t.id >= 0 &&
      chrome.action.setBadgeText({ tabId: t.id, text: "" }).catch(() => {});
}
function rebuildContextMenus() {
  chrome.contextMenus.removeAll(() => {
    privacyOn ||
      (chrome.contextMenus.create({
        id: "open_panel",
        title: "Open Snagly",
        contexts: ["all"],
      }),
      chrome.contextMenus.create({
        id: "download_this_video",
        title: "Download this video",
        contexts: ["page", "video", "link"],
      }),
      chrome.contextMenus.create({
        id: "queue_page",
        title: "Bulk queue: video on this page",
        contexts: ["page", "video", "link"],
      }));
  });
}
async function runTempVaultCleanup() {
  const e = Date.now(),
    t = [],
    a = [];
  try {
    if ("undefined" != typeof CSDB && CSDB.listExpiredTempVideos) {
      const r = await CSDB.listExpiredTempVideos(e);
      for (const e of r || [])
        e &&
          e.id &&
          (a.push(e.id),
          e.vaultKey && t.push(e.vaultKey),
          e.audioVaultKey && t.push(e.audioVaultKey),
          await CSDB.deleteVideo(e.id).catch(() => {}));
    }
  } catch {}
  return (
    await mutate((r) => {
      for (const [i, s] of Object.entries(r)) {
        if (!s) continue;
        ((s.isTemp &&
          Number(s.tempExpiresAt) > 0 &&
          Number(s.tempExpiresAt) <= e &&
          "running" !== s.status) ||
          a.includes(i)) &&
          (s.vaultKey && t.push(s.vaultKey),
          s.audioVaultKey && t.push(s.audioVaultKey),
          a.includes(i) || a.push(i),
          delete r[i]);
      }
    }),
    (t.length || a.length) &&
      (await toOffscreen({
        type: "off:deleteVault",
        keys: [...new Set(t)],
        tempKeys: [],
        jobIds: [...new Set(a)],
      }).catch(() => {})),
    a.length
  );
}
async function setUninstallFeedbackUrl() {
  try {
    const e =
      CONFIG.UNINSTALL_URL ||
      (CONFIG.ANALYTICS_URL
        ? new URL(CONFIG.ANALYTICS_URL).origin + "/uninstall"
        : "");
    if (!e) return;
    const t = new URL(e);
    (t.searchParams.set("v", CONFIG.VERSION),
      t.searchParams.set("iid", await getAnonInstallId()),
      chrome.runtime.setUninstallURL(t.toString()));
  } catch {}
}
async function getAnonInstallId() {
  try {
    const e = await chrome.storage.local.get("snagly_anon_id");
    if (e.snagly_anon_id) return e.snagly_anon_id;
    const t = ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, (e) =>
      (
        e ^
        (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (e / 4)))
      ).toString(16),
    );
    return (await chrome.storage.local.set({ snagly_anon_id: t }), t);
  } catch {
    return "";
  }
}
function analyticsEndpoint() {
  try {
    return CONFIG.ANALYTICS_URL
      ? new URL(CONFIG.ANALYTICS_URL).origin + "/collect"
      : "";
  } catch {
    return "";
  }
}
const TELE_EVENTS = new Set([
    "install",
    "update",
    "ping",
    "download_start",
    "download_done",
    "download_fail",
    "download_cancel",
    "feature",
    "export",
    "limit_hit",
    "pro_modal",
    "pro_activated",
    "setting",
    "error",
  ]),
  TELE_KEYS = new Set([
    "k",
    "kind",
    "media",
    "q",
    "dur",
    "size",
    "ms",
    "conc",
    "code",
    "on",
    "comp",
    "type",
    "from",
    "src",
    "sv",
    "via",
    "n",
  ]);
let teleOff = !1,
  teleTheme = "system",
  teleEnvCache = null;
const teleLast = new Map();
function teleEnv() {
  if (teleEnvCache) return teleEnvCache;
  const e = navigator.userAgent || "",
    t = /Chrome\/(\d+)/.exec(e);
  let n = "";
  try {
    n = chrome.i18n.getUILanguage() || "";
  } catch {}
  return (teleEnvCache = {
    br: /Edg\//.test(e) ? "edge" : /OPR\//.test(e) ? "opera" : "chrome",
    bv: t ? +t[1] : 0,
    os: /Windows/i.test(e)
      ? "windows"
      : /CrOS/i.test(e)
        ? "chromeos"
        : /Mac/i.test(e)
          ? "mac"
          : /Linux/i.test(e)
            ? "linux"
            : "other",
    lang: n.slice(0, 12),
  });
}
function teleClean(e) {
  const t = {};
  if (e && "object" == typeof e)
    for (const n of Object.keys(e)) {
      if (!TELE_KEYS.has(n)) continue;
      const o = e[n];
      "number" == typeof o
        ? Number.isFinite(o) && (t[n] = Math.round(o))
        : "boolean" == typeof o
          ? (t[n] = o ? 1 : 0)
          : "string" == typeof o &&
            !/[\/\\?=@]/.test(o) &&
            (t[n] = o.replace(/[^\w.:+\-]/g, "").slice(0, 32));
    }
  return t;
}
async function sendAnalytics(e) {
  const t = analyticsEndpoint();
  if (t && !privacyOn && !teleOff)
    try {
      const n = Object.assign(
        {
          iid: await getAnonInstallId(),
          v: CONFIG.VERSION,
          plan: (await SnaglyLicense.isPro().catch(() => !1)) ? "pro" : "free",
          t: Date.now(),
          ui: uiMode,
          theme: teleTheme,
        },
        teleEnv(),
        e,
      );
      await fetch(t, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(n),
        credentials: "omit",
        keepalive: !0,
      });
    } catch {}
}
function track(e, t) {
  try {
    if (!TELE_EVENTS.has(e)) return;
    const n = teleClean(t);
    if (("feature" === e || "setting" === e) && !n.k) return;
    if (
      "feature" === e ||
      "setting" === e ||
      "limit_hit" === e ||
      "pro_modal" === e
    ) {
      const t = e + ":" + (n.k || n.code || ""),
        o = Date.now();
      if (o - (teleLast.get(t) || 0) < 2e3) return;
      teleLast.set(t, o);
    }
    return sendAnalytics({ event: e, ...n });
  } catch {}
}
(chrome.storage.local
  .get(["analyticsOff", "themeMode"])
  .then((e) => {
    ((teleOff = !!e.analyticsOff),
      (teleTheme = String(e.themeMode || "system").slice(0, 8)));
  })
  .catch(() => {}),
  (globalThis.snaglyTrack = track));
const teleQ = (e) =>
    (e = +e || 0) >= 2160
      ? "4K"
      : e >= 1440
        ? "1440p"
        : e >= 1080
          ? "1080p"
          : e >= 720
            ? "720p"
            : e >= 480
              ? "480p"
              : e > 0
                ? "sd"
                : "",
  teleDur = (e) =>
    (e = +e || 0) <= 0
      ? ""
      : e < 60
        ? "0-1"
        : e < 600
          ? "1-10"
          : e < 1800
            ? "10-30"
            : e < 3600
              ? "30-60"
              : "60+";
function teleJob(e) {
  const t = (e && e.req) || e || {},
    n = t.kind;
  return {
    kind:
      "file" === n
        ? /^(mp4|m4v|mov)$/i.test(t.ext || "")
          ? "mp4"
          : "other"
        : n || "",
    media: "sub" === n ? "subtitle" : t.audioOnly ? "audio" : "video",
    q:
      teleQ(t.srcHeight) ||
      String(t.label || (e && e.label) || "").replace(/[^\w]/g, ""),
    dur: teleDur(t.expectedDur || t.dur),
  };
}
function teleErr(e, t) {
  const n = String(t || "");
  if ((e = +e || 0) < 400 || e >= 600) {
    const t = /\b(401|403|404|410|429|5\d\d)\b/.exec(n);
    e = t ? +t[1] : 0;
  }
  return e >= 400 && e < 600
    ? String(e)
    : /drm|widevine|playready|fairplay|encrypt/i.test(n)
      ? "drm"
      : /time.?out|timed out/i.test(n)
        ? "timeout"
        : /network|failed to fetch|net::|offline|connection/i.test(n)
          ? "network"
          : /quota|storage|disk|space/i.test(n)
            ? "storage"
            : /decode|mux|ffmpeg|convert|codec/i.test(n)
              ? "processing"
              : "other";
}
const teleHasEdit = (e) =>
    !!e &&
    !!(
      (e.cropRatio && "original" !== e.cropRatio) ||
      e.rotateDeg ||
      e.flipH ||
      e.watermark ||
      e.burnSubs ||
      e.splitSec > 0 ||
      (e.blurBoxes && e.blurBoxes.length)
    ),
  teleEnded = new Map();
function teleOnce(e, t) {
  const n = e + ":" + t,
    o = Date.now();
  if (o - (teleEnded.get(n) || 0) < 5e3) return !1;
  if ((teleEnded.set(n, o), teleEnded.size > 200))
    for (const [e, t] of teleEnded) o - t > 6e4 && teleEnded.delete(e);
  return !0;
}
function teleFeatures(e, t) {
  try {
    if (!e) return;
    const n = [];
    (e.clip && n.push("trim"),
      e.cropRatio && "original" !== e.cropRatio && n.push("crop"),
      (e.rotateDeg || e.flipH) && n.push("rotate"),
      e.watermark && n.push("watermark"),
      e.burnSubs && n.push("burn_subs"),
      e.translateSubTo && n.push("translate"),
      e.splitSec > 0 && n.push("split30"),
      ((t && "startStudioJob" === t.type) || "local" === e.kind) &&
        n.push("studio"));
    for (const e of n) track("feature", { k: e });
  } catch {}
}
async function trackStart(e, t) {
  try {
    if (!e) return;
    if (t && t.scheduleMode && "now" !== t.scheduleMode) return;
    let n = 0;
    try {
      n = Object.values(
        (await chrome.storage.local.get("jobs")).jobs || {},
      ).filter((e) => "running" === e.status || "queued" === e.status).length;
    } catch {}
    track("download_start", {
      ...teleJob(e),
      conc: n,
      src: t && t.fromSchedule ? "sched" : "",
    });
  } catch {}
}
async function trackEnd(e, t, n) {
  try {
    if (!teleOnce(e, t)) return;
    const o = ((await chrome.storage.local.get("jobs")).jobs || {})[e];
    if (!o || (o.req && "local" === o.req.kind)) return;
    const a = teleJob(o);
    if ("cancelled" === t) return track("download_cancel", a);
    track("download_fail", {
      ...a,
      code: teleErr(n && n.httpStatus, (n && n.error) || o.error),
    });
  } catch {}
}
async function trackUsage(e) {
  try {
    if (!e) return;
    const t = e.req || {},
      n = Math.max(
        0,
        (e.finished || Date.now()) - (e.startedAt || e.created || Date.now()),
      );
    if ("local" === t.kind)
      return void track("export", { k: "studio", ms: n, size: e.bytes });
    (track("download_done", {
      ...teleJob(e),
      size: e.bytes,
      ms: n,
      sv: e.saved,
      via: e.webOnly ? "web" : "ext",
    }),
      t.clip
        ? track("export", { k: "trim", ms: n, size: e.bytes })
        : teleHasEdit(t) &&
          track("export", { k: "studio", ms: n, size: e.bytes }));
  } catch {}
}
function teleSettings(e) {
  try {
    (e.analyticsOff && (teleOff = !!e.analyticsOff.newValue),
      e.themeMode &&
        (teleTheme = String(e.themeMode.newValue || "system").slice(0, 8)));
    const t = {
      privacyMode: "privacy",
      notifEnabled: "notifications",
      crashOptIn: "crash_reports",
      hideStorageMeter: "hide_storage_meter",
    };
    for (const n in t) {
      if (!e[n]) continue;
      const o = "notifEnabled" === n ? (e) => !1 !== e : (e) => !!e,
        a = o(e[n].newValue);
      a !== o(e[n].oldValue) && track("setting", { k: t[n], on: a });
    }
    const n = e.snagly_save;
    if (n && n.newValue && "object" == typeof n.newValue) {
      const e = n.oldValue && "object" == typeof n.oldValue ? n.oldValue : {};
      for (const t of Object.keys(n.newValue))
        "boolean" == typeof n.newValue[t] &&
          n.newValue[t] !== e[t] &&
          track("setting", { k: "sp_" + t, on: n.newValue[t] });
    }
  } catch {}
}
globalThis.__csTrackBulk = (e) => {
  try {
    if (!e || !teleOnce(e.id, e.status)) return;
    const t = {
      kind: e.kind || "",
      media: "video",
      q: e.quality && e.quality.got ? teleQ(e.quality.got) : "",
      size: e.size || e.totalBytes || 0,
      src: "bulk",
    };
    "done" === e.status
      ? track("download_done", t)
      : "cancelled" === e.status
        ? track("download_cancel", t)
        : "error" === e.status &&
          track("download_fail", { ...t, code: teleErr(0, e.error) });
  } catch {}
};
(chrome.storage.onChanged.addListener((e, t) => {
  if ("session" === t && e.decoyMode)
    return (
      (decoySession = !!e.decoyMode.newValue),
      decoySession && clearAllBadges(),
      void setToolbarDisguise(privacyOn || decoySession)
    );
  if ("local" === t) {
    if (
      (e.privacyMode &&
        ((privacyOn = !!e.privacyMode.newValue),
        (privacyOn || decoySession) && clearAllBadges(),
        setToolbarDisguise(privacyOn || decoySession),
        rebuildContextMenus(),
        chrome.tabs
          .query({})
          .then((e) => {
            for (const t of e)
              t.id >= 0 &&
                chrome.tabs
                  .sendMessage(t.id, { type: "snagly:privacyUpdated" })
                  .catch(() => {});
          })
          .catch(() => {})),
      (e.license || e.snagly_credits || e.snagly_bonus) &&
        chrome.tabs
          .query({})
          .then((e) => {
            for (const t of e)
              t.id >= 0 &&
                chrome.tabs
                  .sendMessage(t.id, { type: "snagly:streamsUpdated" })
                  .catch(() => {});
          })
          .catch(() => {}),
      e.notifEnabled && (notifEnabled = !1 !== e.notifEnabled.newValue),
      e.crashOptIn && (crashOptIn = !!e.crashOptIn.newValue),
      teleSettings(e),
      e.queueConcurrency &&
        ((queueConcurrency = parseConc(e.queueConcurrency.newValue, 10)),
        pumpQueue(),
        "function" == typeof globalThis.__csBulkPump &&
          globalThis.__csBulkPump()),
      e.speedLimitBps &&
        (speedLimitBps = Math.max(0, +e.speedLimitBps.newValue || 0)),
      e.remembered_sites)
    ) {
      rememberedOrigins.clear();
      for (const [t, a] of Object.entries(e.remembered_sites.newValue || {}))
        !0 === a && originOfUrl(t) && rememberedOrigins.add(t);
    }
    if (e.bulk_sites) {
      bulkOrigins.clear();
      for (const [t, a] of Object.entries(e.bulk_sites.newValue || {}))
        !0 === a && originOfUrl(t) && bulkOrigins.add(t);
    }
  }
}),
  chrome.alarms.create("snagly_temp_cleanup", {
    delayInMinutes: 1,
    periodInMinutes: 15,
  }));
let lastHeartbeatAt = 0;
function trackHeartbeat(e = !1) {
  if (e || !(Date.now() - lastHeartbeatAt < 12e4))
    return ((lastHeartbeatAt = Date.now()), sendAnalytics({ event: "ping" }));
}
globalThis.__csTrackUsage = trackUsage;
try {
  chrome.alarms.create("snagly_heartbeat", {
    delayInMinutes: 0.5,
    periodInMinutes: 5,
  });
} catch {}
async function notifyDone(e, t, a) {
  if (!privacyOn && !decoySession && notifEnabled)
    try {
      const r = [
        t,
        a
          ? a >= 1e9
            ? (a / 1e9).toFixed(2) + " GB"
            : Math.round(a / 1048576) + " MB"
          : "",
        "Ready in Snagly",
      ]
        .filter(Boolean)
        .join(" · ");
      chrome.notifications.create("cs_done_" + Date.now(), {
        type: "basic",
        iconUrl: chrome.runtime.getURL("icons/128.png"),
        title: String(e || "Download complete").slice(0, 80),
        message: r,
      });
    } catch {}
}
async function appendHistory(e) {
  try {
    const { download_history: t = [] } =
        await chrome.storage.local.get("download_history"),
      a =
        e.urlHash ||
        (e.url
          ? Detect.fastHash(
              Detect.normUrlKey(e.url) + "|" + Math.round(e.size || 0),
            )
          : ""),
      r = [{ ...e, urlHash: a, t: e.t || Date.now() }, ...t].slice(0, 100);
    await chrome.storage.local.set({ download_history: r });
  } catch {}
}
async function recordCrash(e, t) {
  if (crashOptIn)
    try {
      track("error", { type: e, comp: t });
      const { crash_log: a = [] } = await chrome.storage.local.get("crash_log"),
        r = {
          errorType: String(e || "unknown").slice(0, 60),
          component: String(t || "worker").slice(0, 40),
          extensionVersion: CONFIG.VERSION,
          t: Date.now(),
        };
      await chrome.storage.local.set({ crash_log: [r, ...a].slice(0, 30) });
    } catch {}
}
(chrome.alarms.onAlarm.addListener((e) => {
  e && "snagly_heartbeat" === e.name && trackHeartbeat(!0);
}),
  setTimeout(() => trackHeartbeat(), 3e3),
  setUninstallFeedbackUrl(),
  chrome.runtime.onInstalled.addListener((e) => {
    !e ||
      ("install" !== e.reason && "update" !== e.reason) ||
      !0;
    e &&
      track(
        "install" === e.reason
          ? "install"
          : "update" === e.reason
            ? "update"
            : "",
        { from: e.previousVersion },
      );
    (interruptRunning(),
      rebuildContextMenus(),
      setToolbarDisguise(privacyOn),
      runTempVaultCleanup().catch(() => {}),
      chrome.tabs
        .query({})
        .then((e) => {
          for (const t of e)
            t &&
              t.id >= 0 &&
              isWeb(t.url) &&
              chrome.scripting
                .executeScript({
                  target: { tabId: t.id, allFrames: !0 },
                  files: ["m7/g1.js"],
                })
                .catch(() => {});
        })
        .catch(() => {}));
  }),
  chrome.runtime.onStartup.addListener(() => {
    SnaglyLicense.recheck(!1).catch(() => {});
    try {
      chrome.alarms.create("snagly_license_check", {
        delayInMinutes: 2,
        periodInMinutes: 720,
      });
    } catch {}
    (chrome.storage.local
      .get("browserStarts")
      .then((e) =>
        chrome.storage.local.set({
          browserStarts: (Number(e.browserStarts) || 0) + 1,
        }),
      )
      .catch(() => {}),
      interruptRunning(),
      "function" == typeof globalThis.__csBulkOnStartup &&
        globalThis.__csBulkOnStartup().catch(() => {}),
      chrome.storage.local
        .get("privacyMode")
        .then((e) => {
          ((privacyOn = !!e.privacyMode),
            privacyOn && clearAllBadges(),
            setToolbarDisguise(privacyOn),
            rebuildContextMenus());
        })
        .catch(() => {
          rebuildContextMenus();
        }),
      checkScheduledOnBoot(),
      runTempVaultCleanup().catch(() => {}),
      chrome.tabs
        .query({ url: QUEUE_URL_PATTERNS })
        .then((e) => {
          (e && e.length) || cleanupWebOnlyOnQueueTabClose().catch(() => {});
        })
        .catch(() => {}));
  }),
  chrome.contextMenus.onClicked.addListener(async (e, t) => {
    if (!privacyOn && t?.id)
      if ("open_panel" !== e.menuItemId) {
        if ("queue_page" === e.menuItemId)
          return (
            openUi(t.windowId),
            void (
              "function" == typeof globalThis.__csBulkQueuePage &&
              (await globalThis.__csBulkQueuePage(e, t))
            )
          );
        if ("download_this_video" === e.menuItemId) {
          if (BlockedSites.evaluate({ tabUrl: t.url }).blocked) return;
          const a =
              e.srcUrl && isWeb(e.srcUrl)
                ? e.srcUrl
                : e.linkUrl &&
                    /\.(mp4|m4v|webm|mov|m3u8|mpd)(\?|#|$)/i.test(e.linkUrl)
                  ? e.linkUrl
                  : "",
            r =
              (await chrome.storage.session.get(vKey(t.id)))[vKey(t.id)] || [],
            i = a
              ? {
                  url: a,
                  kind: Detect.classify(a, "")?.kind || "file",
                  ext: "mp4",
                  size: 0,
                }
              : r.find((e) => "hls" === e.kind || "dash" === e.kind) ||
                r[r.length - 1];
          if (!i) return void openUi(t.windowId);
          const s = await SavePrefs.get(),
            o = hostOfUrl(t.url || i.url),
            n = SavePrefs.formatName(
              s.template,
              {
                title: cleanName(t.title || "video"),
                resolution: "",
                host: o,
                site: o,
                ext: i.ext || "mp4",
                url: i.url,
              },
              s,
            ),
            l = {
              id: "j" + Date.now(),
              kind: i.kind || "hls",
              ext: i.ext || "mp4",
              size: i.size || 0,
              url: i.url,
              finalUrl: i.url,
              title: t.title || "video",
              name: n + "." + (i.ext || "mp4"),
              fallbackName: n + "." + (i.ext || "mp4"),
              label:
                "hls" === i.kind ? "HLS" : "dash" === i.kind ? "DASH" : "Video",
              conc: CONFIG.CONNECTIONS,
            },
            c = await startJob({ job: l, tabId: t.id, srcUrl: t.url });
          (c && c.limit && openUi(t.windowId),
            c &&
              c.duplicate &&
              chrome.notifications.create({
                type: "basic",
                iconUrl: "icons/128.png",
                title: "Snagly",
                message:
                  "You already downloaded this video. Open Snagly to download it again.",
              }));
        }
      } else openUi(t.windowId);
  }),
  chrome.commands.onCommand.addListener(async (e) => {
    if ("panic_lock" === e || "panic_hide" === e)
      return void (await activatePanicLock(!0));
    const [t] = await chrome.tabs.query({ active: !0, lastFocusedWindow: !0 });
    "toggle_bulk_bar" !== e
      ? "open_panel" === e && t?.windowId && openUi(t.windowId)
      : await toggleBulkBarForTab(t);
  }),
  (globalThis.__csNotifyDone = notifyDone),
  chrome.notifications.onClicked.addListener(async (e) => {
    chrome.notifications.clear(e).catch(() => {});
    const [t] = await chrome.tabs
      .query({ active: !0, lastFocusedWindow: !0 })
      .catch(() => []);
    t?.windowId && openUi(t.windowId);
  }),
  (globalThis.__csAppendHistory = appendHistory),
  (globalThis.__csRecordCrash = recordCrash));
let tq = Promise.resolve();
const serial = (e) => (tq = tq.then(e).catch(() => {})),
  hostOfUrl = (e) => {
    try {
      return new URL(e).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  };
function setBadge(e, t, a) {
  ((privacyOn || decoySession) && (t = ""),
    chrome.action
      .setBadgeBackgroundColor({ tabId: e, color: a })
      .catch(() => {}),
    chrome.action.setBadgeText({ tabId: e, text: t }).catch(() => {}));
}
async function markBlocked(e, t) {
  (await chrome.storage.session.remove([vKey(e), sKey(e)]),
    await chrome.storage.session.set({
      [bKey(e)]: { host: t.host, group: t.group },
    }),
    setBadge(e, "×", "#64748b"));
}
async function clearTab(e) {
  (overlayQuickCache.delete(e),
    await chrome.storage.session.remove([
      vKey(e),
      sKey(e),
      bKey(e),
      adKey(e),
      vimKey(e),
      ovKey(e),
    ]),
    setBadge(e, "", "#2563eb"));
}
const tabAdState = new Map();
function isTabAdVisible(e) {
  const t = tabAdState.get(e);
  return !!(t && t.adVisible && Date.now() - t.t < 2e4);
}
async function addVideo(e, t, a) {
  if (a && a.startsWith("chrome-extension://")) return;
  if (e < 0) {
    if (!a || !isWeb(a) || BlockedSites.matchUrl(a)) return;
    let e = "";
    try {
      e = new URL(a).origin;
    } catch {}
    let r = e ? await chrome.tabs.query({ url: e + "/*" }).catch(() => []) : [];
    r.length ||
      (r = await chrome.tabs
        .query({ active: !0, lastFocusedWindow: !0 })
        .catch(() => []));
    for (const e of r)
      e.id >= 0 &&
        (await isTabScanAllowed(e.id, a)) &&
        (await addVideo(e.id, t, a));
    return;
  }
  if (!(await isTabScanAllowed(e, a))) return;
  const r = await getTab(e);
  if (!r) return;
  const i = BlockedSites.evaluate({
    tabUrl: r.url,
    initiator: a,
    streamUrl: t.url,
    docUrl: t.docUrl || "",
  });
  i.blocked
    ? "service" === i.reason && (await markBlocked(e, i))
    : Detect.isJunk(t.url, a) ||
      Detect.isPreview(t.url) ||
      (await serial(async () => {
        const a = vKey(e),
          i = (await chrome.storage.session.get(a))[a] || [],
          s = i.find((e) => e.url === t.url);
        if (s) {
          let e = !1;
          return (
            t.size > (s.size || 0) && ((s.size = t.size), (e = !0)),
            t.reqHeaders &&
              (t.reqHeaders.origin || t.reqHeaders.referer) &&
              ((s.reqHeaders = { ...(s.reqHeaders || {}), ...t.reqHeaders }),
              (e = !0)),
            t.docUrl && !s.docUrl && ((s.docUrl = t.docUrl), (e = !0)),
            t.dur > 0 && t.dur !== s.dur && ((s.dur = t.dur), (e = !0)),
            t.w > 0 && !s.w && ((s.w = t.w), (e = !0)),
            t.h > 0 && !s.h && ((s.h = t.h), (e = !0)),
            t.hintLabel &&
              !s.hintLabel &&
              ((s.hintLabel = t.hintLabel), (e = !0)),
            t.thumb && !s.thumb && ((s.thumb = t.thumb), (e = !0)),
            t.title && !s.title && ((s.title = t.title), (e = !0)),
            t.drm && !s.drm && ((s.drm = !0), (e = !0)),
            t.vimeoId && !s.vimeoId && ((s.vimeoId = t.vimeoId), (e = !0)),
            t.igAsset && !s.igAsset && ((s.igAsset = t.igAsset), (e = !0)),
            t.audio && !s.audio && t.igAsset && ((s.audio = !0), (e = !0)),
            t.fromDom && !s.fromDom && ((s.fromDom = !0), (e = !0)),
            t.fromObserver &&
              !s.fromObserver &&
              ((s.fromObserver = !0), (e = !0)),
            t.fromEarlyConfig &&
              !s.fromEarlyConfig &&
              ((s.fromEarlyConfig = !0), (e = !0)),
            !t.adVisibleAtLoad ||
              s.adVisibleAtLoad ||
              s.fromEarlyConfig ||
              ((s.adVisibleAtLoad = !0), (e = !0)),
            t.postAdTransition &&
              !t.adVisibleAtLoad &&
              !t.inAdBox &&
              s.adVisibleAtLoad &&
              !s.inAdBox &&
              (t.dur >= 35 ||
                s.dur >= 35 ||
                "hls" === s.kind ||
                "dash" === s.kind) &&
              ((s.adVisibleAtLoad = !1), (e = !0)),
            t.inAdBox && !s.inAdBox && ((s.inAdBox = !0), (e = !0)),
            void (e && (await chrome.storage.session.set({ [a]: i })))
          );
        }
        (i.push(t),
          i.length > 60 && i.shift(),
          await chrome.storage.session.set({ [a]: i }),
          setBadge(e, i.length ? String(i.length) : "", "#2563eb"),
          chrome.tabs
            .sendMessage(e, { type: "snagly:streamsUpdated" })
            .catch(() => {}),
          isWeb(r.url) &&
            recordSiteCache(r.url, {
              strategy: "file" === t.kind ? "mp4" : t.kind,
              hasKvs: /\/get_file\//i.test(t.url),
              hasVimeo:
                "undefined" != typeof VimeoFix &&
                (VimeoFix.isVimeoUrl(r.url) || VimeoFix.isVimeoCdnUrl(t.url)),
            }));
      }));
}
async function addSubtitle(e, t, a) {
  if (!t || !t.url || (a && a.startsWith("chrome-extension://"))) return;
  if (e < 0) {
    if (!a || !isWeb(a) || BlockedSites.matchUrl(a)) return;
    let e = "";
    try {
      e = new URL(a).origin;
    } catch {}
    let r = e ? await chrome.tabs.query({ url: e + "/*" }).catch(() => []) : [];
    r.length ||
      (r = await chrome.tabs
        .query({ active: !0, lastFocusedWindow: !0 })
        .catch(() => []));
    for (const e of r)
      e.id >= 0 &&
        (await isTabScanAllowed(e.id, a)) &&
        (await addSubtitle(e.id, t, a));
    return;
  }
  if (!(await isTabScanAllowed(e, a))) return;
  const r = await getTab(e);
  if (!r) return;
  BlockedSites.evaluate({
    tabUrl: r.url,
    initiator: a,
    streamUrl: t.url,
    docUrl: t.docUrl || "",
  }).blocked ||
    Detect.isJunk(t.url, a) ||
    (await serial(async () => {
      const a = sKey(e),
        r = (await chrome.storage.session.get(a))[a] || [],
        i = r.find((e) => e.url === t.url);
      if (i) {
        let e = !1;
        return (
          t.lang && !i.lang && ((i.lang = t.lang), (e = !0)),
          t.name && !i.name && ((i.name = t.name), (e = !0)),
          t.reqHeaders &&
            (t.reqHeaders.origin || t.reqHeaders.referer) &&
            ((i.reqHeaders = { ...(i.reqHeaders || {}), ...t.reqHeaders }),
            (e = !0)),
          t.docUrl && !i.docUrl && ((i.docUrl = t.docUrl), (e = !0)),
          void (e && (await chrome.storage.session.set({ [a]: r })))
        );
      }
      (r.push(t),
        r.length > 40 && r.shift(),
        await chrome.storage.session.set({ [a]: r }));
    }));
}
globalThis.__csIsTabAdVisible = isTabAdVisible;
const types = ["xmlhttprequest", "media", "other", "object"];
(chrome.webRequest.onBeforeRequest.addListener(
  (e) => {
    if (e.initiator && e.initiator.startsWith("chrome-extension://")) return;
    if (
      e.tabId >= 0 &&
      gateReadyResolved &&
      tabOriginCache.has(e.tabId) &&
      !isOriginAllowedForTabSync(e.tabId, null)
    )
      return;
    let t = "";
    try {
      t = new URL(e.url).pathname.toLowerCase();
    } catch {
      t = String(e.url || "")
        .split(/[?#]/)[0]
        .toLowerCase();
    }
    if (t.endsWith(".m3u8"))
      return void addVideo(
        e.tabId,
        {
          url: e.url,
          kind: "hls",
          ext: "mp4",
          size: 0,
          frameId: e.frameId,
          docUrl: e.documentUrl || e.initiator || "",
          t: Date.now(),
        },
        e.initiator || e.documentUrl,
      );
    if (t.endsWith(".mpd"))
      return void addVideo(
        e.tabId,
        {
          url: e.url,
          kind: "dash",
          ext: "mp4",
          size: 0,
          frameId: e.frameId,
          docUrl: e.documentUrl || e.initiator || "",
          t: Date.now(),
        },
        e.initiator || e.documentUrl,
      );
    const a = Detect.classifySubtitle
      ? Detect.classifySubtitle(e.url, "")
      : null;
    if (a)
      return void addSubtitle(
        e.tabId,
        {
          url: e.url,
          format: a.ext,
          lang: "",
          name: "",
          frameId: e.frameId,
          docUrl: e.documentUrl || e.initiator || "",
          t: Date.now(),
        },
        e.initiator || e.documentUrl,
      );
    const r = Detect.classify(e.url, "");
    !r ||
      ("hls" !== r.kind && "dash" !== r.kind) ||
      addVideo(
        e.tabId,
        {
          url: e.url,
          kind: r.kind,
          ext: "mp4",
          size: 0,
          frameId: e.frameId,
          docUrl: e.documentUrl || e.initiator || "",
          t: Date.now(),
        },
        e.initiator || e.documentUrl,
      );
  },
  { urls: ["<all_urls>"], types },
),
  chrome.webRequest.onHeadersReceived.addListener(
    (e) => {
      if (e.initiator && e.initiator.startsWith("chrome-extension://")) return;
      if (
        e.tabId >= 0 &&
        gateReadyResolved &&
        tabOriginCache.has(e.tabId) &&
        !isOriginAllowedForTabSync(e.tabId, null)
      )
        return;
      if (200 !== e.statusCode && 206 !== e.statusCode) return;
      const t = (t) => {
          const a = (e.responseHeaders || []).find(
            (e) => e.name.toLowerCase() === t,
          );
          return a ? String(a.value || "") : "";
        },
        a = t("content-type"),
        r = getCapturedHeaders(e.url),
        i = Detect.classifySubtitle ? Detect.classifySubtitle(e.url, a) : null;
      if (i)
        return void addSubtitle(
          e.tabId,
          {
            url: e.url,
            format: i.ext,
            lang: "",
            name: "",
            frameId: e.frameId,
            reqHeaders: r,
            docUrl: e.documentUrl || e.initiator || "",
            t: Date.now(),
          },
          e.initiator || e.documentUrl,
        );
      const s = Detect.classify(e.url, a);
      if (!s || "hls" === s.kind || "dash" === s.kind)
        return void (
          s &&
          addVideo(
            e.tabId,
            {
              url: e.url,
              kind: s.kind,
              ext: "mp4",
              size: 0,
              frameId: e.frameId,
              reqHeaders: r,
              docUrl: e.documentUrl || e.initiator || "",
              t: Date.now(),
            },
            e.initiator || e.documentUrl,
          )
        );
      if ("undefined" != typeof VimeoFix && VimeoFix.isVimeoCdnUrl(e.url))
        return;
      let o = +t("content-length") || 0;
      const n = /\/(\d+)\s*$/.exec(t("content-range"));
      n && (o = +n[1]);
      const l =
        "undefined" != typeof SocialFix ? SocialFix.describe(e.url) : null;
      if (l) {
        const t = l.ranged ? (n ? +n[1] : 0) : o;
        return void addVideo(
          e.tabId,
          {
            url: l.url,
            kind: "file",
            ext: "mp4",
            audio: l.audio,
            size: t,
            igAsset: l.asset,
            igTag: l.tag,
            frameId: e.frameId,
            reqHeaders: r,
            docUrl: e.documentUrl || e.initiator || "",
            t: Date.now(),
          },
          e.initiator || e.documentUrl,
        );
      }
      (o && o < (CONFIG.MIN_FILE_BYTES || 0)) ||
        addVideo(
          e.tabId,
          {
            url: e.url,
            kind: "file",
            ext: s.ext,
            audio: s.audio,
            size: o,
            frameId: e.frameId,
            reqHeaders: r,
            docUrl: e.documentUrl || e.initiator || "",
            t: Date.now(),
          },
          e.initiator || e.documentUrl,
        );
    },
    { urls: ["<all_urls>"], types },
    ["responseHeaders"],
  ),
  chrome.tabs.onCreated.addListener((e) => {
    e &&
      e.id >= 0 &&
      isWeb(e.url) &&
      tabOriginCache.set(e.id, originOfUrl(e.url));
  }),
  chrome.tabs.onRemoved.addListener(async (e) => {
    (tabAdState.delete(e),
      tabOriginCache.delete(e),
      bulkSniffTabIds.delete(e),
      webOrphanSoon(),
      overlayQuickCache.delete(e),
      scannedTabOrigins.delete(e) && persistScannedTabs(),
      chrome.storage.session
        .remove([vKey(e), sKey(e), bKey(e), adKey(e), vimKey(e), ovKey(e)])
        .catch(() => {}));
    try {
      const { queueTabId: t } = await chrome.storage.session.get("queueTabId");
      if (t === e) {
        const e = await chrome.tabs
          .query({ url: QUEUE_URL_PATTERNS })
          .catch(() => []);
        e && e.length
          ? await chrome.storage.session
              .set({ queueTabId: e[0].id })
              .catch(() => {})
          : cleanupWebOnlyOnQueueTabClose().catch(() => {});
      }
    } catch {}
  }),
  chrome.tabs.onUpdated.addListener(async (e, t, a) => {
    const r = t.url || (a && a.url) || "";
    if (r) {
      try {
        if (t.url && isWeb(t.url) && !isQueuePageUrl(t.url)) {
          webOrphanSoon();
          const { queueTabId: t } = await chrome.storage.session
            .get("queueTabId")
            .catch(() => ({}));
          if (t === e) {
            const e = await chrome.tabs
              .query({ url: QUEUE_URL_PATTERNS })
              .catch(() => []);
            e && e.length
              ? await chrome.storage.session
                  .set({ queueTabId: e[0].id })
                  .catch(() => {})
              : cleanupWebOnlyOnQueueTabClose().catch(() => {});
          }
        }
      } catch {}
      const a = originOfUrl(r);
      (a ? tabOriginCache.set(e, a) : tabOriginCache.delete(e),
        scannedTabOrigins.has(e) &&
          scannedTabOrigins.get(e) !== a &&
          (scannedTabOrigins.delete(e), persistScannedTabs()));
    }
    if ("loading" !== t.status && "complete" !== t.status && !t.url) return;
    const i = await getTab(e);
    if (!i) return;
    const s = originOfUrl(i.url);
    (s ? tabOriginCache.set(e, s) : tabOriginCache.delete(e),
      scannedTabOrigins.has(e) &&
        scannedTabOrigins.get(e) !== s &&
        (scannedTabOrigins.delete(e), await persistScannedTabs()),
      "loading" === t.status &&
        (tabAdState.delete(e), await serial(() => clearTab(e))));
    const o = BlockedSites.evaluate({ tabUrl: i.url });
    o.blocked && "service" === o.reason
      ? await markBlocked(e, o)
      : (await chrome.storage.session.remove(bKey(e)),
        await gateReady,
        (await isTabScanAllowed(e, i.url)) &&
          (ensureMainPrerollHook(e),
          "undefined" != typeof VimeoFix &&
            (VimeoFix.isVimeoUrl(i.url) ||
              ("complete" === t.status &&
                siteCache[siteHostKey(i.url)]?.hasVimeo)) &&
            ensureVimeoHooks(e, 0),
          "complete" === t.status &&
            bulkOrigins.has(s) &&
            chrome.scripting
              .executeScript({
                target: { tabId: e },
                files: ["m1/a8.js", "m8/h5.js"],
              })
              .catch(() => {})));
  }));
let creating = null;
async function ensureOffscreen() {
  (await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] }))
    .length ||
    (creating ||
      (creating = chrome.offscreen
        .createDocument({
          url: "p2.html",
          reasons: ["BLOBS", "AUDIO_PLAYBACK", "WEB_RTC"],
          justification:
            "Download, record live streams, crop 9:16/16:9 video, convert formats, mux media, and transfer videos to phone",
        })
        .catch(() =>
          chrome.offscreen.createDocument({
            url: "p2.html",
            reasons: ["BLOBS", "AUDIO_PLAYBACK"],
            justification:
              "Download, record live streams, crop 9:16/16:9 video, convert formats, and mux media in the background",
          }),
        )
        .finally(() => {
          creating = null;
        })),
    await creating);
}
async function toOffscreen(e) {
  await ensureOffscreen();
  for (let t = 0; t < 15; t++) {
    const t = await chrome.runtime
      .sendMessage({ target: "offscreen", ...e })
      .catch(() => null);
    if (t && "object" == typeof t) return t;
    await new Promise((e) => setTimeout(e, 200));
  }
  return null;
}
let q = Promise.resolve();
const mutate = (e) =>
  (q = q
    .then(async () => {
      const t = (await chrome.storage.local.get("jobs")).jobs || {};
      (await e(t), await chrome.storage.local.set({ jobs: t }));
    })
    .catch(() => {}));
async function interruptRunning() {
  (await mutate((e) => {
    for (const t of Object.values(e))
      ("running" !== t.status && "queued" !== t.status) ||
        (t.req && "sub" !== t.req.kind && !t.req.isLive
          ? ((t.status = "paused"),
            (t.systemCancelled = !1),
            (t.error = "Paused after restart, select Resume to continue."))
          : ((t.status = "failed"),
            (t.systemCancelled = !0),
            (t.error = "Cancelled automatically because the browser closed.")),
        (t.finished = Date.now()));
  }),
    updateActionAlertIcon().catch(() => {}));
  const { jobs: e = {} } = await chrome.storage.local.get("jobs");
  for (const t of Object.values(e))
    "failed" === t.status &&
      t.charged &&
      !t.refunded &&
      (await refundIfFailed(t.id));
}
const cleanName = (e) =>
    String(e || "video")
      .replace(/[\\/:*?"<>|\r\n]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || "video",
  cleanFileName = (e, t = "mp4") =>
    "undefined" != typeof SavePrefs && SavePrefs.cleanFileKeepExt
      ? SavePrefs.cleanFileKeepExt(e, t)
      : cleanName(e).replace(/\.[^.]+$/, "") + "." + (t || "mp4"),
  okId = (e) => "string" == typeof e && /^j\d{6,16}$/.test(e),
  num = (e) => (Number.isFinite(e) && e >= 0 ? e : 0);
function normBlurBoxes(e) {
  return Array.isArray(e)
    ? e
        .slice(0, 24)
        .map((e, t) => {
          if (!e || "object" != typeof e) return null;
          const a = Math.max(0, Number(e.tStart) || 0),
            r =
              Number.isFinite(Number(e.tEnd)) && Number(e.tEnd) > a
                ? Number(e.tEnd)
                : 86400,
            i =
              Array.isArray(e.keyframes) && e.keyframes.length
                ? e.keyframes
                    .slice(0, 120)
                    .map((e) => ({
                      time: Math.max(0, Number(e?.time ?? e?.t) || 0),
                      x: Math.max(0, Math.min(0.98, Number(e?.x) || 0)),
                      y: Math.max(0, Math.min(0.98, Number(e?.y) || 0)),
                      width: Math.max(
                        0.02,
                        Math.min(1, Number(e?.width ?? e?.w) || 0.15),
                      ),
                      height: Math.max(
                        0.02,
                        Math.min(1, Number(e?.height ?? e?.h) || 0.15),
                      ),
                    }))
                    .sort((e, t) => e.time - t.time)
                : [
                    {
                      time: a,
                      x: Math.max(0, Math.min(0.98, Number(e.x) || 0.25)),
                      y: Math.max(0, Math.min(0.98, Number(e.y) || 0.25)),
                      width: Math.max(
                        0.02,
                        Math.min(1, Number(e.width ?? e.w) || 0.22),
                      ),
                      height: Math.max(
                        0.02,
                        Math.min(1, Number(e.height ?? e.h) || 0.22),
                      ),
                    },
                  ];
          return {
            id: String(e.id || "b" + t).slice(0, 24),
            tStart: a,
            tEnd: r,
            style: "pixel" === e.style ? "pixel" : "blur",
            strength: Math.max(
              4,
              Math.min(36, Math.round(Number(e.strength) || 18)),
            ),
            keyframes: i,
          };
        })
        .filter(Boolean)
    : [];
}
function normWatermark(e) {
  if (!e || "object" != typeof e || !e.enabled) return null;
  const t = String(e.text || "")
      .replace(/[\r\n]+/g, " ")
      .trim()
      .slice(0, 60),
    a =
      "string" == typeof e.logoDataUrl &&
      e.logoDataUrl.startsWith("data:image/")
        ? e.logoDataUrl.slice(0, 35e4)
        : "";
  return t || a
    ? {
        enabled: !0,
        text: t,
        logoDataUrl: a,
        pos: ["tl", "tr", "bl", "br", "c"].includes(e.pos) ? e.pos : "br",
        opacity: Number.isFinite(+e.opacity)
          ? Math.max(0.1, Math.min(1, +e.opacity))
          : 0.85,
        size: ["sm", "md", "lg"].includes(e.size) ? e.size : "md",
      }
    : null;
}
async function addScheduledJob(e) {
  track("feature", { k: "schedule" });
  const t = e && e.job,
    a =
      (e && isWeb(e.srcUrl) && e.srcUrl) ||
      (t && isWeb(t.docUrl) && t.docUrl) ||
      (t && isWeb(t.src) && t.src) ||
      "",
    r = !(!t || "page" !== t.kind || !a);
  if (!t || (!r && !isWeb(t.url))) return { ok: !1, error: "bad" };
  const i =
      Number.isInteger(e.tabId) && e.tabId >= 0 ? await getTab(e.tabId) : null,
    s = [
      i && i.url,
      e.srcUrl,
      t.url,
      t.finalUrl,
      t.docUrl,
      t.audioUrl,
      ...(Array.isArray(t.extraAudioUrls) ? t.extraAudioUrls : []),
      ...(Array.isArray(t.embedSubList)
        ? t.embedSubList.map((e) => e && e.url)
        : []),
    ].filter(Boolean),
    o = BlockedSites.evaluate({
      tabUrl: (i && i.url) || e.srcUrl || t.url || a,
      streamUrl: t.url || a,
      finalUrl: t.finalUrl || "",
      docUrl: t.docUrl || "",
      audioUrl: t.audioUrl || "",
      extraUrls: s,
    });
  if (o.blocked && "service" === o.reason) return { ok: !1, error: "blocked" };
  const { scheduled_jobs: n = [] } =
      await chrome.storage.local.get("scheduled_jobs"),
    l = {
      id: e.job.id,
      tabId: e.tabId,
      srcUrl: e.srcUrl || a || "",
      job: e.job,
      mode: "idle" === e.scheduleMode ? "idle" : "time",
      runAt: e.runAt || Date.now() + 6e4,
      created: Date.now(),
    };
  return (
    await chrome.storage.local.set({ scheduled_jobs: [...n, l] }),
    "time" === l.mode &&
      chrome.alarms.create("cs_sched_" + l.id, {
        when: Math.max(Date.now() + 1e3, l.runAt),
      }),
    { ok: !0, scheduled: !0 }
  );
}
async function runScheduledById(e) {
  const { scheduled_jobs: t = [] } =
      await chrome.storage.local.get("scheduled_jobs"),
    a = t.findIndex((t) => t.id === e);
  if (a < 0) return;
  const r = t[a];
  (t.splice(a, 1),
    await chrome.storage.local.set({ scheduled_jobs: t }),
    await startJob({
      job: r.job,
      tabId: r.tabId,
      srcUrl: r.srcUrl,
      fromSchedule: !0,
    }));
}
async function runIdleScheduled() {
  const { scheduled_jobs: e = [] } =
      await chrome.storage.local.get("scheduled_jobs"),
    t = e.filter((e) => "idle" === e.mode);
  if (t.length) {
    await chrome.storage.local.set({
      scheduled_jobs: e.filter((e) => "idle" !== e.mode),
    });
    for (const e of t)
      await startJob({
        job: e.job,
        tabId: e.tabId,
        srcUrl: e.srcUrl,
        fromSchedule: !0,
      });
  }
}
async function checkScheduledOnBoot() {
  const { scheduled_jobs: e = [] } =
      await chrome.storage.local.get("scheduled_jobs"),
    t = Date.now();
  for (const a of e)
    "time" === a.mode &&
      (a.runAt <= t
        ? await runScheduledById(a.id)
        : chrome.alarms.create("cs_sched_" + a.id, { when: a.runAt }));
}
chrome.alarms.onAlarm.addListener((e) => {
  "snagly_temp_cleanup" !== e.name
    ? "snagly_license_check" !== e.name
      ? e.name.startsWith("cs_sched_") && runScheduledById(e.name.slice(9))
      : SnaglyLicense.recheck(!1).catch(() => {})
    : runTempVaultCleanup().catch(() => {});
});
try {
  (chrome.idle.setDetectionInterval(60),
    chrome.idle.onStateChanged.addListener((e) => {
      "idle" === e && runIdleScheduled();
    }));
} catch {}
let nextQueueOrder = Date.now();
async function metaStripOn() {
  try {
    return !1 !== (await chrome.storage.local.get("stripMeta")).stripMeta;
  } catch {
    return !0;
  }
}
const HIST_KEY = "snagly_dl_history";
function dupKeys(e) {
  const t = e.job,
    a = [
      t.audioOnly ? "audio" : "video",
      t.clip ? t.clip.start + "-" + t.clip.end : "",
      t.cropRatio || "original",
    ].join(","),
    r = [];
  isWeb(t.url) && r.push("u|" + Detect.normUrlKey(t.url) + "|" + a);
  const i = e.srcUrl || t.docUrl || "",
    s = Math.round(num(t.expectedDur));
  return (
    isWeb(i) && s > 0 && r.push("p|" + i + "|" + s + "|" + a),
    r.map((e) => Detect.fastHash(e))
  );
}
const readHistory = async () =>
  (await chrome.storage.local.get(HIST_KEY))[HIST_KEY] || [];
async function forgetDownload(e) {
  const t = await readHistory();
  t.some((t) => t.id === e) &&
    (await chrome.storage.local.set({
      [HIST_KEY]: t.filter((t) => t.id !== e),
    }));
}
let lastManualDownloadAt = 0;
async function startJob(e, t = null) {
  const a = e && e.job,
    r = !(!t || !fromQueue(t));
  if (!e?.fromSchedule && !e?.allowDuplicate && !r) {
    const e = Date.now();
    if (e - lastManualDownloadAt < 500)
      return {
        ok: !1,
        debounced: !0,
        error: "Please wait a moment before starting another download.",
      };
    lastManualDownloadAt = e;
  }
  const i =
    !!a &&
    "sub" !== a.kind &&
    "local" !== a.kind &&
    !a.resumeId &&
    !e.fromSchedule
      ? dupKeys(e)
      : [];
  if (
    i.length &&
    !e.allowDuplicate &&
    (await readHistory()).some((e) => i.includes(e.k))
  )
    return {
      ok: !1,
      duplicate: !0,
      error: "You already downloaded this video.",
    };
  const s = await startJobInner(e);
  if (
    (s &&
      s.ok &&
      a &&
      ("local" !== a.kind && trackStart(a, e), teleFeatures(a, e)),
    s &&
      s.ok &&
      a &&
      a.id &&
      (s.adMode || a.webOnly) &&
      (await queueUpsert(a.id, a.title || a.name || "Video", "Downloading"),
      r || openQueueTab(!0)),
    i.length && s && s.ok)
  ) {
    const e = await readHistory();
    (e.push(...i.map((e) => ({ k: e, id: a.id }))),
      await chrome.storage.local.set({ [HIST_KEY]: e.slice(-1e3) }));
  }
  return s;
}
const LIMIT_MSG = {
  LIMIT_SINGLE:
    "You have used your 25 free downloads for today. They reset tomorrow, or go Pro for no download limit, and downloads that stay safe even if your PC shuts down.",
  LIMIT_SRT: "Subtitle limit reached. Go Pro for unlimited.",
  LIMIT_PHONE:
    "You have used your 25 free downloads for today. Go Pro to send unlimited videos to your phone.",
  PRO_QUALITY: "This quality needs Snagly Pro.",
  LIMIT_BULK_SELECT:
    "Free plan: select up to 10 videos at a time in bulk. Go Pro for unlimited bulk selection.",
  AD_MODE_PRO: "Upgrade to Snagly Pro to turn off this option.",
};
function limitReply(e) {
  track("limit_hit", { code: e });
  const t = LIMIT_MSG[e] || "Free limit reached.";
  return { ok: !1, limit: !0, code: e, error: t, message: t };
}
const FREE_MAX_H = () =>
  (CONFIG.FREE_LIMITS && CONFIG.FREE_LIMITS.maxHeight) || 4320;
async function gateJob(e, t, a) {
  if (await SnaglyLicense.isPro()) return { ok: !0, adMode: !1 };
  const r = "sub" === e.kind;
  if (!r && !e.audioOnly && !t && Number(e.srcHeight) > FREE_MAX_H() + 8)
    return limitReply("PRO_QUALITY");
  const i = r ? "srt" : "single";
  if (t || !a)
    return (await SnaglyCredits.canUse(i))
      ? { ok: !0, adMode: !0 }
      : limitReply(r ? "LIMIT_SRT" : "LIMIT_SINGLE");
  const s = await SnaglyCredits.consume(i, 1, e.id);
  return s.ok || (!r && s.adMode)
    ? { ok: !0, adMode: !0 }
    : limitReply(r ? "LIMIT_SRT" : "LIMIT_SINGLE");
}
const PHONE_DEFER_TYPES = new Set([
  "rtcStageDirect",
  "rtcStageBatchPages",
  "rtcStartShare",
]);
async function phoneGate(e = !1, t = null) {
  if (await SnaglyLicense.isPro()) return null;
  if (!(await SnaglyCredits.canUse("single"))) return limitReply("LIMIT_PHONE");
  if (e) return null;
  const a =
    "Free plan: opening My Downloads to show your phone QR. Go Pro to send to phone directly inside the extension.";
  if (t && PHONE_DEFER_TYPES.has(t.type) && !t.pickedKey)
    try {
      return (
        await chrome.storage.session.set({
          snagly_pending_phone: {
            msg: JSON.parse(JSON.stringify(t)),
            at: Date.now(),
          },
        }),
        openQueueTab(!0),
        { ok: !1, aborted: !0, openedQueue: !0, error: a, message: a }
      );
    } catch {}
  return (
    openQueueTab(!0),
    {
      ok: !1,
      openedQueue: !0,
      error:
        "Free plan: Send to Phone works from the My Downloads page. Opening it now.",
      message:
        "Free plan: Send to Phone works from the My Downloads page. Opening it now.",
    }
  );
}
const singlePausedIds = new Set(),
  singleCancelledIds = new Set();
async function startJobInner(e) {
  if (e && e.scheduleMode && "now" !== e.scheduleMode) {
    const t = e.job ? await gateJob(e.job, !1, !1) : { ok: !0 };
    return t.ok ? addScheduledJob(e) : t;
  }
  const t = e && e.job,
    a = e && e.tabId,
    r = !(!t || "local" !== t.kind || (!t.sourceVaultKey && !t.sourceTempKey)),
    i =
      (e && isWeb(e.srcUrl) && e.srcUrl) ||
      (t && isWeb(t.docUrl) && t.docUrl) ||
      (t && isWeb(t.src) && t.src) ||
      "",
    s = !(!t || "page" !== t.kind || (!isWeb(t.url) && !i));
  if (
    !t ||
    !okId(t.id) ||
    (!r && !s && !isWeb(t.url)) ||
    (t.audioUrl && !isWeb(t.audioUrl))
  )
    return { ok: !1, error: "bad" };
  (singlePausedIds.delete(t.id), singleCancelledIds.delete(t.id));
  const o = Number.isInteger(a) && a >= 0 ? await getTab(a) : null;
  if (!r) {
    const a = [
        o && o.url,
        e.srcUrl,
        t.url,
        t.finalUrl,
        t.docUrl,
        t.audioUrl,
        ...(Array.isArray(t.extraAudioUrls) ? t.extraAudioUrls : []),
        ...(Array.isArray(t.embedSubList)
          ? t.embedSubList.map((e) => e && e.url)
          : []),
      ].filter(Boolean),
      r = BlockedSites.evaluate({
        tabUrl: (o && o.url) || e.srcUrl || t.url || i,
        streamUrl: t.url || i,
        finalUrl: t.finalUrl || "",
        docUrl: t.docUrl || "",
        audioUrl: t.audioUrl || "",
        extraUrls: a,
      });
    if (r.blocked && "service" === r.reason)
      return { ok: !1, error: "blocked" };
    if ("string" == typeof e.srcUrl && BlockedSites.matchUrl(e.srcUrl))
      return { ok: !1, error: "blocked" };
  }
  const n = await gateJob(t, r, !0);
  if (!n.ok) return n;
  const l = Math.max(
      1,
      Math.min(16, Math.floor(num(t.conc)) || CONFIG.CONNECTIONS || 8),
    ),
    c =
      t.clip &&
      Number.isFinite(t.clip.start) &&
      Number.isFinite(t.clip.end) &&
      t.clip.end > t.clip.start
        ? {
            start: Math.max(0, t.clip.start),
            end: t.clip.end,
            label: String(t.clip.label || "").slice(0, 24),
          }
        : null,
    d = await SavePrefs.get(),
    u = void 0 !== t.isTemp ? !!t.isTemp : !!d.tempAutoDeleteDefault,
    m = Math.max(
      1,
      Math.min(720, Number(t.tempHours) || Number(d.tempAutoDeleteHours) || 48),
    ),
    h =
      !(!u && !t.forceVault) ||
      (void 0 !== t.vault
        ? !!t.vault || privacyOn
        : !1 !== d.vault || privacyOn),
    f = ["file", "hls", "dash", "sub", "local", "page"].includes(t.kind)
      ? t.kind
      : "hls",
    p = t.audioOnly
      ? t.audioFmt || "m4a"
      : "sub" === f
        ? "srt"
        : /^[a-z0-9]{2,4}$/i.test(t.ext || "")
          ? t.ext.toLowerCase()
          : "mp4",
    g = SavePrefs.sanitizeMediaExt(p, "sub" === f ? "srt" : "mp4"),
    b = cleanFileName(t.fallbackName || t.name || t.title || "video", g),
    y = b.replace(/\.[^.]+$/, "") || "video",
    w = h
      ? t.vaultKey ||
        t.id + "_" + y.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 72) + "." + g
      : null,
    v = (() => {
      const a = o && isWeb(o.url) ? o.url.slice(0, 2e3) : "",
        r =
          "string" == typeof e.srcUrl && isWeb(e.srcUrl)
            ? e.srcUrl.slice(0, 2e3)
            : "",
        s = isWeb(t.docUrl) ? t.docUrl.slice(0, 2e3) : "",
        n = "string" == typeof t.src && isWeb(t.src) ? t.src.slice(0, 2e3) : "";
      return r && r !== t.url ? r : a || (s && s !== t.url ? s : n) || i;
    })(),
    S = Detect.fastHash(
      Detect.normUrlKey(t.url || v || b) + "|" + Math.round(num(t.size)),
    ),
    k = Math.max(
      144,
      Math.min(
        (await SnaglyLicense.isPro()) ? 4320 : FREE_MAX_H(),
        Number(t.wantedQuality) || 1080,
      ),
    ),
    U = ["original", "16:9", "9:16", "1:1"].includes(t.cropRatio)
      ? t.cropRatio
      : "original",
    I =
      t.catMeta && "object" == typeof t.catMeta
        ? t.catMeta
        : Detect.categorizeMedia({
            url: t.url || v || "",
            pageUrl: v,
            title: cleanName(t.title || y),
            channel: t.channel || "",
            dur: num(t.expectedDur),
            isLive: !!t.isLive,
            audio: !!t.audioOnly,
            cropRatio: U,
          });
  let A = String(t.folder || "")
    .trim()
    .slice(0, 48);
  if ((!A || "General" === A) && d.autoCategorize && I) {
    const e = SavePrefs.computeCategoryPath(d, I);
    e && (A = e.slice(0, 48));
  }
  A || (A = "General");
  let _ = Array.isArray(t.tags)
    ? t.tags
        .map((e) =>
          String(e || "")
            .trim()
            .slice(0, 24),
        )
        .filter(Boolean)
    : [];
  if (!1 !== d.autoTag && !t.noAutoTag && I && Array.isArray(I.suggestedTags)) {
    const e = new Set(_.map((e) => e.toLowerCase()));
    for (const t of I.suggestedTags)
      t &&
        !e.has(t.toLowerCase()) &&
        (e.add(t.toLowerCase()), _.push(String(t).slice(0, 24)));
  }
  _ = _.slice(0, 12);
  const x = "string" == typeof t.thumb ? t.thumb.slice(0, 2e3) : "",
    C = await metaStripOn(),
    T = Array.isArray(t.extraAudioUrls)
      ? t.extraAudioUrls.filter(isWeb).slice(0, 6)
      : [],
    D = Array.isArray(t.embedSubList)
      ? t.embedSubList.filter((e) => e && isWeb(e.url)).slice(0, 8)
      : [],
    O =
      t.cropPan && "object" == typeof t.cropPan
        ? { x: Number(t.cropPan.x) || 0.5, y: Number(t.cropPan.y) || 0.5 }
        : { x: 0.5, y: 0.5 },
    L = [0, 90, 180, 270].includes(Number(t.rotateDeg))
      ? Number(t.rotateDeg)
      : 0,
    M = !!t.flipH,
    R = 30 === Number(t.splitSec) ? 30 : 0,
    B = normBlurBoxes(t.blurBoxes),
    N = normWatermark(
      t.watermark && t.watermark.enabled
        ? t.watermark
        : t.useWatermark
          ? d.watermarkPrefs
          : null,
    ),
    P =
      void 0 !== t.autoConvertMp4
        ? !!t.autoConvertMp4
        : !1 !== d.autoConvertMp4,
    H = void 0 !== t.cryptoManifest ? !!t.cryptoManifest : !!d.cryptoManifest,
    E = {
      id: t.id,
      title: cleanName(t.title || y),
      name: h ? b : cleanFileName(t.name || b, g),
      label: String(t.label || "").slice(0, 14),
      clip: c ? c.label : "",
      isLive: !!t.isLive,
      liveSec: 0,
      folder: A,
      tags: _,
      thumb: x,
      catMeta: I,
      channel: (I && I.channel) || "",
      isTemp: u,
      tempHours: u ? m : 0,
      tempExpiresAt: 0,
      cropRatio: U,
      rotateDeg: L,
      flipH: M,
      splitSec: R,
      removeAudio: !!t.removeAudio,
      burnSubs: !!t.burnSubs,
      translateSubTo: String(t.translateSubTo || "").slice(0, 16),
      status: "queued",
      queueOrder: ++nextQueueOrder,
      tabId: Number.isInteger(a) ? a : -1,
      bytes: 0,
      done: 0,
      total: "file" === f || "local" === f ? num(t.size) : 0,
      speed: 0,
      etaSec: 0,
      conc: l,
      created: Date.now(),
      queuedAt: Date.now(),
      waitedInQueue: !!e.fromSchedule,
      fromSchedule: !!e.fromSchedule,
      resolving: !1,
      stage: "",
      wantedQuality: k,
      resumeBaselineBytes: 0,
      resumeBaselineDone: 0,
      resumeBaselineTotal: 0,
      src: v,
      vaultKey: w,
      useVault: h,
      saved: h ? "vault" : void 0,
      urlHash: S,
      recoveryAttempted: 0,
      req: {
        kind: f,
        ext: g,
        size: num(t.size),
        url: t.url || "",
        finalUrl: t.finalUrl || t.url || "",
        audioUrl: t.audioUrl || null,
        wantedQuality: k,
        sourceVaultKey: t.sourceVaultKey || "",
        sourceTempKey: t.sourceTempKey || "",
        extraAudioUrls: T,
        audioOnly: !!t.audioOnly,
        audioFmt: t.audioFmt || "m4a",
        toSrt: !0,
        subFmt: "srt",
        expectedDur: num(t.expectedDur),
        isLive: !!t.isLive,
        liveVariantIdx: num(t.liveVariantIdx),
        embedSubUrl: t.embedSubUrl || null,
        embedSubLang: t.embedSubLang || "",
        embedSubList: D,
        removeAudio: !!t.removeAudio,
        burnSubs: !!t.burnSubs,
        translateSubTo: String(t.translateSubTo || "").slice(0, 16),
        cropRatio: U,
        cropPan: O,
        rotateDeg: L,
        flipH: M,
        splitSec: R,
        blurBoxes: B,
        watermark: N,
        srcWidth: num(t.srcWidth),
        srcHeight: num(t.srcHeight),
        codecs: String(t.codecs || "").slice(0, 60),
        resolution: String(t.resolution || "").slice(0, 24),
        autoConvertMp4: P,
        cryptoManifest: H,
        isTemp: u,
        tempHours: m,
        resumeId: t.resumeId || t.id,
        dashSegs: Array.isArray(t.dashSegs) ? t.dashSegs : null,
        dashAudioSegs: Array.isArray(t.dashAudioSegs) ? t.dashAudioSegs : null,
        reqHeaders: t.reqHeaders || null,
        docUrl: t.docUrl || v || "",
        fallbackName: b,
        name: cleanFileName(t.name || b, g),
        title: cleanName(t.title || y),
        label: String(t.label || "").slice(0, 14),
        clip: c,
      },
      stripMeta: C,
      webOnly: !!n.adMode || !!t.webOnly,
    };
  return (
    await mutate((e) => {
      e[E.id] = E;
    }),
    await pumpQueue(),
    { ok: !0, adMode: !!n.adMode || !!E.webOnly }
  );
}
async function pumpQueue() {
  await settingsReady;
  const e = [];
  await mutate((t) => {
    const a = Object.values(t).filter((e) => "running" === e.status).length,
      r =
        queueConcurrency <= 0
          ? Number.MAX_SAFE_INTEGER
          : Math.max(0, queueConcurrency - a),
      i = Object.values(t)
        .filter((e) => "queued" === e.status)
        .sort(
          (e, t) => (e.queueOrder || e.created) - (t.queueOrder || t.created),
        ),
      s = i.slice(0, r),
      o = i.slice(r);
    for (const e of o)
      ((e.waitedInQueue = !0), (e.queuedAt = e.queuedAt || Date.now()));
    for (const t of s)
      ((t.status = "running"),
        (t.startedAt = Date.now()),
        (t.error = ""),
        (t.stage =
          t.req && "page" === t.req.kind
            ? "Getting resolutions, please wait…"
            : ""),
        e.push({ ...t, req: { ...t.req } }));
  });
  for (const t of e) dispatchJob(t).catch(() => {});
}
async function probeSingleUrlFreshness(e) {
  const t = e.req || {};
  if (!isWeb(t.url)) return { expired: !0, definite: !0 };
  let a = null;
  const r = new AbortController(),
    i = setTimeout(() => r.abort(), 4500);
  try {
    a = await addDlRule(
      t.url,
      t.finalUrl || t.url,
      e.src || t.docUrl || "",
      ["xmlhttprequest", "other", "media"],
      t.reqHeaders || null,
    );
    const i = "file" === t.kind ? { Range: "bytes=0-0" } : {},
      s = await fetch(t.url, {
        method: "GET",
        headers: i,
        credentials: "include",
        signal: r.signal,
      });
    try {
      s.body?.cancel?.();
    } catch {}
    if (
      401 === s.status ||
      403 === s.status ||
      404 === s.status ||
      410 === s.status
    )
      return { expired: !0, definite: !0, status: s.status };
    const o = (s.headers.get("content-type") || "").toLowerCase();
    return s.ok && /\btext\/html\b|\bapplication\/xhtml\+xml\b/.test(o)
      ? { expired: !0, definite: !0, status: s.status }
      : "hls" === t.kind && s.ok
        ? { expired: !1 }
        : { expired: !s.ok && s.status >= 400, definite: s.status >= 400 };
  } catch {
    return {
      expired: Date.now() - (e.queuedAt || e.created || Date.now()) >= 45e3,
      definite: !1,
    };
  } finally {
    (clearTimeout(i), clearDlRule(a));
  }
}
async function resolveFreshSingleJob(e, t = {}) {
  const a = e.req || {},
    r = (isWeb(e.src) && e.src) || (isWeb(a.docUrl) && a.docUrl) || "";
  if (!r || "function" != typeof globalThis.__csResolvePageVideo)
    throw new Error("Could not refresh video link for this download.");
  const i = async (t) => {
    await mutate((a) => {
      const r = a[e.id];
      r &&
        "running" === r.status &&
        ((r.resolving = !0),
        (r.stage = String(t || "Getting resolutions, please wait…").slice(
          0,
          48,
        )));
    });
  };
  await i("Getting resolutions, please wait…");
  let s = null;
  if (Number.isInteger(e.tabId) && e.tabId >= 0) {
    const t = await getTab(e.tabId).catch(() => null);
    t && isWeb(t.url) && t.url.split("#")[0] === r.split("#")[0] && (s = t.id);
  }
  const o = await globalThis.__csResolvePageVideo({
    id: "sq_" + e.id,
    pageUrl: r,
    tabId: s,
    quality: a.wantedQuality || e.wantedQuality || 1080,
    deepFallback: !0,
    isStopped: () => singlePausedIds.has(e.id) || singleCancelledIds.has(e.id),
    onStage: (e) => {
      i(e).catch(() => {});
    },
  });
  if (singlePausedIds.has(e.id) || singleCancelledIds.has(e.id))
    return { aborted: !0 };
  if (!o || !o.url) throw new Error("No video found on this page.");
  const n = "page" === a.kind || !isWeb(a.url),
    l = "mp4" === o.kind ? "file" : "dash" === o.kind ? "dash" : "hls",
    c = !n && l === a.kind && "mp4" !== o.kind,
    d =
      "file" === l
        ? SavePrefs.sanitizeMediaExt(
            /\.(webm|m4v|mov|mkv)(?:$|\?)/i.exec(o.url)?.[1] || "mp4",
            "mp4",
          )
        : "mp4",
    u = o.title ? cleanName(o.title) : "",
    m = !e.title || "video" === e.title || /^https?:/i.test(e.title),
    h =
      o.quality && o.quality.got
        ? o.quality.got >= 2160
          ? "4K"
          : o.quality.got + "p"
        : o.videoH >= 2160
          ? "4K"
          : o.videoH
            ? o.videoH + "p"
            : "hls" === l
              ? "HLS"
              : "dash" === l
                ? "DASH"
                : "MP4";
  await mutate((t) => {
    const a = t[e.id];
    if (a && a.req) {
      if (
        ((a.resolving = !1),
        (a.stage = ""),
        (a.waitedInQueue = !1),
        (a.fromSchedule = !1),
        n && u && m)
      ) {
        a.title = u;
        const e = cleanFileName(u, d);
        ((a.name = e),
          (a.req.fallbackName = e),
          (a.req.name = e),
          (a.req.title = u));
      }
      (n && h && ((a.label = String(h).slice(0, 14)), (a.req.label = a.label)),
        c ||
          ((a.resumeBaselineBytes = 0),
          (a.resumeBaselineDone = 0),
          (a.resumeBaselineTotal = 0),
          (a.bytes = 0),
          (a.done = 0)),
        (a.req.kind = l),
        (a.req.ext = d),
        (a.req.url = o.url),
        (a.req.finalUrl = o.url),
        (a.req.audioUrl = o.audioUrl || null),
        (a.req.dashSegs = Array.isArray(o.dashSegs) ? o.dashSegs : null),
        (a.req.dashAudioSegs = Array.isArray(o.dashAudioSegs)
          ? o.dashAudioSegs
          : null),
        (a.req.size = num(o.estBytes || o.size || a.req.size)),
        (a.req.expectedDur = num(o.dur || a.req.expectedDur)),
        (a.req.docUrl = o.docUrl || a.req.docUrl || r),
        "file" === l && a.req.size > 0 && (a.total = a.req.size));
    }
  });
  const f = (await chrome.storage.local.get("jobs")).jobs?.[e.id];
  return { ok: !0, rec: f || e };
}
async function dispatchJob(e) {
  let t = e;
  const a = t.req;
  if (!a) return;
  if (singlePausedIds.has(t.id) || singleCancelledIds.has(t.id)) return;
  const r =
    "page" === a.kind ||
    (!isWeb(a.url) && "local" !== a.kind && "sub" !== a.kind);
  let i = r,
    s = r;
  if (
    !i &&
    "local" !== a.kind &&
    "sub" !== a.kind &&
    !a.isLive &&
    !t.fromRecovery &&
    isWeb(t.src || a.docUrl) &&
    (t.waitedInQueue || t.fromSchedule)
  ) {
    const e = await probeSingleUrlFreshness(t).catch(() => ({ expired: !1 }));
    e && e.expired && ((i = !0), (s = !!e.definite));
  }
  if (i)
    try {
      const e = await resolveFreshSingleJob(t);
      if (!e || e.aborted) return;
      e.rec && (t = e.rec);
    } catch (e) {
      if (singlePausedIds.has(t.id) || singleCancelledIds.has(t.id)) return;
      if (
        (await mutate((e) => {
          e[t.id] && ((e[t.id].resolving = !1), (e[t.id].stage = ""));
        }),
        s || r)
      )
        return void (await finish(t.id, "failed", {
          error: String(
            (e && e.message) || "Could not detect video on this page.",
          ).slice(0, 200),
          resolving: !1,
          stage: "",
        }));
    }
  else
    (t.waitedInQueue || t.fromSchedule || t.fromRecovery) &&
      (await mutate((e) => {
        e[t.id] &&
          ((e[t.id].waitedInQueue = !1),
          (e[t.id].fromSchedule = !1),
          (e[t.id].fromRecovery = !1));
      }));
  if (singlePausedIds.has(t.id) || singleCancelledIds.has(t.id)) return;
  const o = t.req || a,
    n = !!t.useVault;
  let l =
    "local" !== o.kind && isWeb(o.url)
      ? await addDlRule(
          o.url,
          o.finalUrl,
          t.src || o.docUrl,
          ["xmlhttprequest", "other", "media"],
          o.reqHeaders,
        )
      : null;
  l &&
    (await mutate((e) => {
      e[t.id] && (e[t.id].ruleId = l);
    }));
  const c =
    n || "sub" === o.kind
      ? null
      : "tmp_" +
        (o.resumeId || t.id) +
        "." +
        SavePrefs.sanitizeMediaExt(o.ext || "mp4", "mp4");
  (await toOffscreen({
    type: "off:start",
    job: {
      id: t.id,
      resumeId: o.resumeId || t.id,
      kind: o.kind,
      ext: o.ext || "mp4",
      url: o.url,
      audioUrl: o.audioUrl || null,
      sourceVaultKey: o.sourceVaultKey || "",
      sourceTempKey: o.sourceTempKey || "",
      extraAudioUrls: o.extraAudioUrls || [],
      audioOnly: !!o.audioOnly,
      toSrt: !0,
      subFmt: "srt",
      expectedDur: o.expectedDur || 0,
      isLive: !!o.isLive,
      liveVariantIdx: o.liveVariantIdx || 0,
      embedSubUrl: o.embedSubUrl || null,
      embedSubLang: o.embedSubLang || "",
      embedSubList: o.embedSubList || [],
      removeAudio: !!o.removeAudio,
      burnSubs: !!o.burnSubs,
      translateSubTo: o.translateSubTo || "",
      cropRatio: o.cropRatio || "original",
      cropPan: o.cropPan || { x: 0.5, y: 0.5 },
      rotateDeg: o.rotateDeg || 0,
      flipH: !!o.flipH,
      splitSec: o.splitSec || 0,
      blurBoxes: o.blurBoxes || [],
      watermark: o.watermark || null,
      srcWidth: o.srcWidth || 0,
      srcHeight: o.srcHeight || 0,
      codecs: o.codecs || "",
      resolution: o.resolution || "",
      pageUrl: t.src || o.docUrl || "",
      autoConvertMp4: !1 !== o.autoConvertMp4,
      cryptoManifest: !!o.cryptoManifest,
      resumeBaselineBytes: num(t.resumeBaselineBytes || t.bytes),
      resumeBaselineDone: num(t.resumeBaselineDone || t.done),
      resumeBaselineTotal: num(t.resumeBaselineTotal || t.total),
      size: num(o.size),
      dashSegs: o.dashSegs,
      dashAudioSegs: o.dashAudioSegs,
      fallbackName: t.name || o.fallbackName,
      conc: t.conc,
      clip: o.clip,
      stripMeta: !!t.stripMeta,
      vault: n,
      vaultKey: t.vaultKey,
      tempKey: c,
      site: hostOfUrl(t.src || o.url),
      speedLimitBps,
    },
  })) ||
    singleCancelledIds.has(t.id) ||
    singlePausedIds.has(t.id) ||
    (await finish(t.id, "failed", {
      error: "Could not start the background downloader.",
    }));
}
async function recoverExpiredJob(e) {
  let t =
    Number.isInteger(e.tabId) && e.tabId >= 0 ? await getTab(e.tabId) : null;
  if (!t && e.src) {
    const a = await chrome.tabs.query({}).catch(() => []),
      r = e.src.split("#")[0];
    t = a.find((e) => e.url && e.url.split("#")[0] === r) || null;
  }
  const a = Detect.stemKey(e.req.url);
  let r = null,
    i = e.req.kind,
    s = e.req.audioUrl || null,
    o = e.req.dashSegs || null,
    n = e.req.dashAudioSegs || null;
  if (t && t.id) {
    const i = new Set(),
      s = (await chrome.storage.session.get(vKey(t.id)))[vKey(t.id)] || [];
    for (const e of s) e.url && i.add(e.url);
    try {
      const e = await chrome.scripting.executeScript({
        target: { tabId: t.id, allFrames: !0 },
        func: () => {
          const e = [];
          for (const t of document.querySelectorAll("video, source"))
            (t.currentSrc && e.push(t.currentSrc), t.src && e.push(t.src));
          try {
            for (const t of performance.getEntriesByType("resource"))
              /\.(m3u8|mpd|mp4|webm|m4v|mov)(\?|#|$)/i.test(t.name) &&
                e.push(t.name);
          } catch {}
          return e;
        },
      });
      for (const t of e || [])
        for (const e of t.result || []) isWeb(e) && i.add(e);
    } catch {}
    const o = [...i].filter(
      (t) =>
        !Detect.isJunk(t, e.src) &&
        !Detect.isPreview(t) &&
        !BlockedSites.matchUrl(t),
    );
    r =
      o.find((t) => t !== e.req.url && Detect.stemKey(t) === a) ||
      o.find((t) => {
        const a = Detect.classify(t, "");
        return a && a.kind === e.req.kind && t !== e.req.url;
      });
  }
  const l =
    (isWeb(e.src) && e.src) || (isWeb(e.req?.docUrl) && e.req.docUrl) || "";
  if (!r && l && "function" == typeof globalThis.__csResolvePageVideo)
    try {
      const a = await globalThis.__csResolvePageVideo({
        id: "rec_" + e.id,
        pageUrl: l,
        tabId: t && t.id ? t.id : null,
        quality: e.wantedQuality || e.req?.wantedQuality || 1080,
        deepFallback: !0,
      });
      a &&
        a.url &&
        ((r = a.url),
        (i = "mp4" === a.kind ? "file" : "dash" === a.kind ? "dash" : "hls"),
        (s = a.audioUrl || null),
        (o = Array.isArray(a.dashSegs) ? a.dashSegs : null),
        (n = Array.isArray(a.dashAudioSegs) ? a.dashAudioSegs : null));
    } catch {}
  return (
    !!r &&
    (await mutate((t) => {
      const a = t[e.id];
      a &&
        a.req &&
        ((a.recoveryAttempted = 1),
        (a.fromRecovery = !0),
        (a.resolving = !1),
        (a.stage = ""),
        (a.req.kind = i),
        (a.req.url = r),
        (a.req.finalUrl = r),
        (a.req.audioUrl = s),
        (a.req.dashSegs = o),
        (a.req.dashAudioSegs = n),
        (a.req.resumeId = a.req.resumeId || a.id),
        (a.resumeBaselineBytes = num(a.bytes)),
        (a.resumeBaselineDone = num(a.done)),
        (a.resumeBaselineTotal = num(a.total)),
        (a.status = "queued"),
        (a.error = ""));
    }),
    await pumpQueue(),
    !0)
  );
}
const dlJobs = new Map();
let dlRuleSeq = 0;
const DYNAMIC_ACTIVE_RULE_ID = 9001,
  DYNAMIC_HOST_RULE_BASE = 9100,
  EXCLUDED_EXT_DOMAINS = ["127.0.0.1", "localhost"],
  urlHeaders = new Map(),
  pathHeaders = new Map(),
  hdrSeen = new Map();
function rememberLru(e, t, a, r = 400) {
  if (t)
    for (e.has(t) && e.delete(t), e.set(t, a); e.size > r;)
      e.delete(e.keys().next().value);
}
function getCapturedHeaders(e) {
  if (!e) return null;
  const t = urlHeaders.get(e);
  if (t) return t;
  try {
    const t = new URL(e),
      a = pathHeaders.get(t.origin + t.pathname);
    if (a) return a;
    const r = hdrSeen.get(t.hostname);
    if (r) return r;
    const i = hdrSeen.get(Detect.rootHost(t.hostname));
    if (i) return i;
  } catch {}
  return null;
}
function resolveCapturedHeaders(e, t, a) {
  let r = null;
  a && (a.origin || a.referer) ? (r = a) : e && (r = getCapturedHeaders(e));
  let i = "";
  if (isWeb(t))
    try {
      i = new URL(t).origin;
    } catch {}
  else if (isWeb(e))
    try {
      i = new URL(e).origin;
    } catch {}
  if (r && (r.origin || r.referer)) {
    let e = r.origin || "";
    if (!e && r.referer)
      try {
        e = new URL(r.referer).origin;
      } catch {}
    return {
      origin: e || i,
      referer: r.referer || (e ? e + "/" : i ? i + "/" : ""),
      fromCapture: !0,
    };
  }
  return { origin: i, referer: i ? i + "/" : "", fromCapture: !1 };
}
function mirroredHeaders(e, t, a, r) {
  const i = resolveCapturedHeaders(a || (e ? "https://" + e + "/" : ""), t, r);
  return { origin: i.origin, referer: i.referer };
}
function buildHeaderModifyList(e) {
  const t = [];
  return (
    e &&
      e.referer &&
      t.push({ header: "Referer", operation: "set", value: e.referer }),
    e &&
      e.origin &&
      t.push({ header: "Origin", operation: "set", value: e.origin }),
    t
  );
}
chrome.webRequest.onBeforeSendHeaders.addListener(
  (e) => {
    if (
      (!e.initiator || !e.initiator.startsWith("chrome-extension://")) &&
      gateReadyResolved
    ) {
      if (e.tabId >= 0) {
        if (
          tabOriginCache.has(e.tabId) &&
          !isOriginAllowedForTabSync(e.tabId, null)
        )
          return;
        if (!tabOriginCache.has(e.tabId)) return;
      } else {
        const t = isWeb(e.initiator)
            ? e.initiator
            : isWeb(e.documentUrl)
              ? e.documentUrl
              : "",
          a = originOfUrl(t);
        if (!a || !isOriginActiveAnywhere(a)) return;
      }
      try {
        const t = new URL(e.url),
          a = t.pathname.toLowerCase(),
          r = a.endsWith(".m3u8"),
          i = a.endsWith(".mpd"),
          s = Detect.classifySubtitle
            ? Detect.classifySubtitle(e.url, "")
            : null,
          o =
            r || i ? { kind: r ? "hls" : "dash" } : Detect.classify(e.url, ""),
          n =
            (/\.(ts|m4s|cmfv|cmfa|aac|key)$/i.test(a),
            (t) =>
              (
                (e.requestHeaders || []).find(
                  (e) => e.name && e.name.toLowerCase() === t,
                ) || {}
              ).value || "");
        let l = n("referer"),
          c = n("origin");
        const d = isWeb(e.initiator)
          ? e.initiator
          : isWeb(e.documentUrl)
            ? e.documentUrl
            : "";
        if (!c && d)
          try {
            c = new URL(d).origin;
          } catch {}
        if (
          (!l && isWeb(e.documentUrl)
            ? (l = e.documentUrl)
            : !l && c && (l = c + "/"),
          c || l)
        ) {
          const a = {
            origin: c,
            referer: l,
            initiator: e.initiator || "",
            documentUrl: e.documentUrl || "",
            t: Date.now(),
          };
          (rememberLru(urlHeaders, e.url, a),
            rememberLru(pathHeaders, t.origin + t.pathname, a),
            rememberLru(hdrSeen, t.hostname, a),
            rememberLru(hdrSeen, Detect.rootHost(t.hostname), a),
            (r || i || o || s) &&
              updateHostDynamicRule(t.hostname, a).catch(() => {}));
        }
        if (s) {
          const t =
            c || l ? { origin: c, referer: l } : getCapturedHeaders(e.url);
          addSubtitle(
            e.tabId,
            {
              url: e.url,
              format: s.ext,
              lang: "",
              name: "",
              frameId: e.frameId,
              reqHeaders: t || null,
              docUrl: e.documentUrl || e.initiator || "",
              t: Date.now(),
            },
            e.initiator || e.documentUrl,
          );
        } else if (r || i || (o && ("hls" === o.kind || "dash" === o.kind))) {
          const t = i || (o && "dash" === o.kind) ? "dash" : "hls",
            a = c || l ? { origin: c, referer: l } : getCapturedHeaders(e.url);
          addVideo(
            e.tabId,
            {
              url: e.url,
              kind: t,
              ext: "mp4",
              size: 0,
              frameId: e.frameId,
              reqHeaders: a || null,
              docUrl: e.documentUrl || e.initiator || "",
              t: Date.now(),
            },
            e.initiator || e.documentUrl,
          );
        }
      } catch {}
    }
  },
  {
    urls: ["<all_urls>"],
    types: ["xmlhttprequest", "media", "other", "object"],
  },
  ["requestHeaders", "extraHeaders"],
);
const hostRuleIds = new Map();
async function updateHostDynamicRule(e, t) {
  try {
    if (!e) return null;
    const a = buildHeaderModifyList(t);
    if (!a.length) return null;
    const r = [...new Set([e, Detect.rootHost(e)].filter(Boolean))];
    let i = hostRuleIds.get(e);
    return (
      i ||
        ((dlRuleSeq = (dlRuleSeq + 1) % 850),
        (i = DYNAMIC_HOST_RULE_BASE + dlRuleSeq),
        hostRuleIds.set(e, i)),
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [i],
        addRules: [
          {
            id: i,
            priority: 2,
            action: { type: "modifyHeaders", requestHeaders: a },
            condition: {
              requestDomains: r,
              initiatorDomains: [chrome.runtime.id],
              excludedRequestDomains: EXCLUDED_EXT_DOMAINS,
              resourceTypes: ["xmlhttprequest", "media", "other", "object"],
            },
          },
        ],
      }),
      i
    );
  } catch {
    return null;
  }
}
async function setActiveDynamicHeaders(e) {
  try {
    const t = buildHeaderModifyList(e);
    if (!t.length)
      return void (await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [9001],
      }));
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [9001],
      addRules: [
        {
          id: 9001,
          priority: 1,
          action: { type: "modifyHeaders", requestHeaders: t },
          condition: {
            initiatorDomains: [chrome.runtime.id],
            excludedRequestDomains: EXCLUDED_EXT_DOMAINS,
            resourceTypes: ["xmlhttprequest", "media", "other", "object"],
          },
        },
      ],
    });
  } catch {}
}
async function setProbeReferer(e, t, a) {
  const r = resolveCapturedHeaders(t || "", e || "", a);
  if ((await setActiveDynamicHeaders(r), t))
    try {
      await updateHostDynamicRule(new URL(t).hostname, r);
    } catch {}
}
async function prepareProbeHeaders(e, t = []) {
  let a = null;
  for (const r of t || []) {
    if (!r || !r.url) continue;
    const t = resolveCapturedHeaders(
      r.url,
      r.docUrl || e || "",
      r.reqHeaders || null,
    );
    (!t.fromCapture && a) || (a = t);
    try {
      const e = new URL(r.url).hostname;
      await updateHostDynamicRule(e, t);
    } catch {}
  }
  await setActiveDynamicHeaders(a || resolveCapturedHeaders("", e || "", null));
}
async function addDlRule(
  e,
  t,
  a,
  r = ["xmlhttprequest", "other", "media"],
  i = null,
) {
  try {
    const s = new URL(e),
      o = resolveCapturedHeaders(e, a, i);
    await setActiveDynamicHeaders(o);
    const n = buildHeaderModifyList(o);
    if (!n.length) return null;
    const l = isWeb(t) ? new URL(t).hostname : "",
      c = [
        ...new Set(
          [
            s.hostname,
            Detect.rootHost(s.hostname),
            l,
            l ? Detect.rootHost(l) : "",
          ].filter(Boolean),
        ),
      ];
    dlRuleSeq = (dlRuleSeq + 1) % 850;
    const d = DYNAMIC_HOST_RULE_BASE + dlRuleSeq;
    return (
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [d],
        addRules: [
          {
            id: d,
            priority: 2,
            action: { type: "modifyHeaders", requestHeaders: n },
            condition: {
              requestDomains: c,
              initiatorDomains: [chrome.runtime.id],
              excludedRequestDomains: EXCLUDED_EXT_DOMAINS,
              resourceTypes: r,
            },
          },
        ],
      }),
      d
    );
  } catch {
    return null;
  }
}
function clearDlRule(e) {
  e &&
    (chrome.declarativeNetRequest
      .updateDynamicRules({ removeRuleIds: [e] })
      .catch(() => {}),
    chrome.declarativeNetRequest
      .updateSessionRules({ removeRuleIds: [e] })
      .catch(() => {}));
}
async function clearAllDynamicHeaderRules() {
  try {
    const e = (await chrome.declarativeNetRequest.getDynamicRules())
      .map((e) => e.id)
      .filter((e) => e >= 9e3);
    (e.length &&
      (await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: e,
      })),
      hostRuleIds.clear());
  } catch {}
}
async function startDirect(e) {
  const t = e.req,
    a = SavePrefs.sanitizeMediaExt(t.ext || "mp4", "mp4"),
    r = cleanFileName(t.fallbackName, a);
  let i = null;
  try {
    try {
      const a = new URL(t.url),
        r = buildHeaderModifyList(
          resolveCapturedHeaders(t.url, e.src || t.docUrl, t.reqHeaders),
        );
      if (r.length) {
        const s = isWeb(t.finalUrl) ? new URL(t.finalUrl).hostname : "",
          o = [
            ...new Set(
              [
                a.hostname,
                Detect.rootHost(a.hostname),
                s,
                s ? Detect.rootHost(s) : "",
                isWeb(e.src) ? new URL(e.src).hostname : "",
              ].filter(Boolean),
            ),
          ];
        ((dlRuleSeq = (dlRuleSeq + 1) % 850),
          (i = DYNAMIC_HOST_RULE_BASE + dlRuleSeq),
          await chrome.declarativeNetRequest.updateDynamicRules({
            removeRuleIds: [i],
            addRules: [
              {
                id: i,
                priority: 2,
                action: { type: "modifyHeaders", requestHeaders: r },
                condition: {
                  requestDomains: o,
                  resourceTypes: ["other", "media", "main_frame", "sub_frame"],
                },
              },
            ],
          }));
      }
    } catch {
      i = null;
    }
    const a = await SavePrefs.target(
      r,
      hostOfUrl(e.src || t.url),
      e.catMeta || null,
    );
    a &&
      a.filename &&
      (registerExpectedDownloadFilename(t.url, a.filename),
      t.finalUrl &&
        t.finalUrl !== t.url &&
        registerExpectedDownloadFilename(t.finalUrl, a.filename));
    const s = await chrome.downloads.download({
      url: t.url,
      ...a,
      conflictAction: "uniquify",
    });
    return (
      null != s && a && a.filename && registerExpectedDownloadId(s, a.filename),
      dlJobs.set(s, e.id),
      await mutate((a) => {
        a[e.id] &&
          Object.assign(a[e.id], {
            name: r,
            direct: !0,
            dlId: s,
            ruleId: i,
            total: num(t.size),
          });
      }),
      pollDirect(),
      { ok: !0 }
    );
  } catch (e) {
    return (
      clearDlRule(i),
      { ok: !1, error: (e && e.message) || "download failed" }
    );
  }
}
globalThis.__snaglyHeaders = {
  resolve: resolveCapturedHeaders,
  mirroredHeaders,
  setActive: setActiveDynamicHeaders,
  updateHostRule: updateHostDynamicRule,
  addDlRule,
  clearDlRule,
};
let polling = !1;
async function pollDirect() {
  if (!polling) {
    polling = !0;
    try {
      for (; dlJobs.size;) {
        for (const [e, t] of [...dlJobs]) {
          const [a] = await chrome.downloads.search({ id: e }).catch(() => []);
          if (a)
            if ("complete" === a.state) {
              dlJobs.delete(e);
              const r = a.finalUrl || a.url || "";
              r && BlockedSites.matchUrl(r)
                ? (a.id && chrome.downloads.removeFile(a.id).catch(() => {}),
                  await finish(t, "failed", {
                    error: "Downloads are disabled on this streaming service.",
                  }))
                : await finish(t, "done", {
                    bytes: num(a.fileSize || a.bytesReceived),
                    saved: "downloads",
                    diskPath: a.filename || "",
                    verifyStatus: "verified",
                  });
            } else if ("interrupted" === a.state)
              (dlJobs.delete(e),
                "USER_CANCELED" === a.error
                  ? await finish(t, "cancelled")
                  : a.canResume
                    ? await finish(t, "paused", {
                        error: "Paused, select Resume to continue.",
                        pausedAt: Date.now(),
                      })
                    : await finish(t, "failed", {
                        error: a.error || "Download interrupted.",
                      }));
            else {
              const r = a.finalUrl || a.url || "";
              r && BlockedSites.matchUrl(r)
                ? (dlJobs.delete(e),
                  chrome.downloads.cancel(e).catch(() => {}),
                  await finish(t, "failed", {
                    error: "Downloads are disabled on this streaming service.",
                  }))
                : await mutate((e) => {
                    const r = e[t];
                    r &&
                      "running" === r.status &&
                      Object.assign(r, {
                        bytes: num(a.bytesReceived),
                        total: num(a.totalBytes) || r.total,
                        done: num(a.bytesReceived),
                      });
                  });
            }
          else
            (dlJobs.delete(e),
              await finish(t, "failed", { error: "Download disappeared." }));
        }
        await new Promise((e) => setTimeout(e, 800));
      }
    } finally {
      polling = !1;
    }
  }
}
async function refundIfFailed() {}
async function finish(e, t, a = {}) {
  let r = null;
  (queueUpdateStatus(e, mapQueueStatus(t)),
    ("failed" !== t && "cancelled" !== t) ||
      (trackEnd(e, t, a),
      SnaglyCredits.refund(e).catch(() => {}),
      forgetDownload(e).catch(() => {})),
    await mutate((i) => {
      const s = i[e];
      if (!s) return;
      clearDlRule(s.ruleId);
      const o = "failed" === t && !a.manual;
      if (
        (Object.assign(
          s,
          { status: t, systemCancelled: o, finished: Date.now() },
          a,
        ),
        "done" === t)
      ) {
        if (s.isTemp && !s.tempExpiresAt) {
          const e = Math.max(1, Number(s.tempHours) || 48);
          s.tempExpiresAt = Date.now() + 3600 * e * 1e3;
        }
        r = { ...s };
      }
    }),
    r
      ? (r.webOnly ||
          (await appendHistory({
            id: r.id,
            title: r.name || r.title,
            label: r.label,
            kind: r.req?.kind || "video",
            size: r.bytes || 0,
            saved: r.saved || "vault",
            url: r.req?.url || r.src || "",
            urlHash: r.urlHash || "",
            sha256: r.sha256 || "",
          })),
        trackUsage(r),
        await notifyDone(r.name || r.title, r.label, r.bytes))
      : "failed" === t &&
        recordCrash(a.error ? "download_error" : "interrupted", "offscreen"),
    updateActionAlertIcon().catch(() => {}),
    await pumpQueue());
}
const pendingBlobFilenames = new Map(),
  pendingDirectFilenames = new Map(),
  blobTempCleanups = new Map();
function registerExpectedDownloadFilename(e, t) {
  e &&
    t &&
    (pendingBlobFilenames.set(e, t),
    setTimeout(() => pendingBlobFilenames.delete(e), 9e4));
}
function registerExpectedDownloadId(e, t) {
  null != e &&
    t &&
    (pendingDirectFilenames.set(e, t),
    setTimeout(() => pendingDirectFilenames.delete(e), 9e4));
}
((globalThis.__snaglyRegisterDlFilename = (e, t, a) => {
  (e && t && registerExpectedDownloadFilename(e, t),
    null != a && t && registerExpectedDownloadId(a, t));
}),
  chrome.downloads.onDeterminingFilename.addListener((e, t) => {
    const a =
      (null != e.id ? pendingDirectFilenames.get(e.id) : "") ||
      pendingBlobFilenames.get(e.url) ||
      (e.finalUrl ? pendingBlobFilenames.get(e.finalUrl) : "");
    a &&
      (null != e.id && pendingDirectFilenames.delete(e.id),
      pendingBlobFilenames.delete(e.url),
      e.finalUrl && pendingBlobFilenames.delete(e.finalUrl),
      t({ filename: a, conflictAction: "uniquify" }));
  }),
  chrome.downloads.onChanged.addListener((e) => {
    if (!e.state) return;
    const t = e.state.current;
    if ("complete" !== t && "interrupted" !== t) return;
    const a = blobTempCleanups.get(e.id);
    (a &&
      (blobTempCleanups.delete(e.id),
      a.fallbackTimer && clearTimeout(a.fallbackTimer),
      toOffscreen({
        type: "off:cleanupTempBlob",
        tempKeys: a.tempKey ? [a.tempKey] : [],
        blobUrl: a.blobUrl || "",
      }).catch(() => {})),
      mutate((a) => {
        const r = Object.values(a).find(
          (t) => t.dlId === e.id && "running" === t.status,
        );
        r &&
          (dlJobs.delete(e.id),
          clearDlRule(r.ruleId),
          (r.finished = Date.now()),
          "complete" === t
            ? (queueUpdateStatus(r.id, "Done"),
              (r.status = "done"),
              (r.systemCancelled = !1),
              (r.saved = "downloads"),
              (r.verifyStatus = r.verifyStatus || "verified"),
              chrome.downloads
                .search({ id: e.id })
                .then(([t]) => {
                  if (!t) return;
                  const a = t.finalUrl || t.url || "";
                  if (a && BlockedSites.matchUrl(a))
                    return (
                      chrome.downloads.removeFile(e.id).catch(() => {}),
                      void finish(r.id, "failed", {
                        error:
                          "Downloads are disabled on this streaming service.",
                      }).catch(() => {})
                    );
                  t.filename &&
                    mutate((e) => {
                      e[r.id] && (e[r.id].diskPath = t.filename);
                    });
                })
                .catch(() => {}),
              r.webOnly ||
                appendHistory({
                  id: r.id,
                  title: r.name || r.title,
                  label: r.label,
                  kind: "file",
                  size: r.bytes || r.total || 0,
                  saved: "downloads",
                  url: r.req?.url || "",
                  urlHash: r.urlHash || "",
                }),
              notifyDone(r.name || r.title, r.label, r.bytes || r.total))
            : e.error && "USER_CANCELED" === e.error.current
              ? (queueUpdateStatus(r.id, "Cancelled"),
                (r.status = "cancelled"),
                (r.systemCancelled = !1))
              : (queueUpdateStatus(r.id, "Failed"),
                (r.status = "failed"),
                (r.systemCancelled = !0),
                (r.error =
                  e.error?.current ||
                  "Download interrupted by browser/system."),
                recordCrash("chrome_download_interrupted", "downloads")));
      })
        .catch(() => {})
        .then(() => (updateActionAlertIcon().catch(() => {}), pumpQueue())));
  }));
const fromPanel = (e) =>
    e && e.id === chrome.runtime.id && String(e.url || "").startsWith(PANEL),
  QUEUE_PAGE = chrome.runtime.getURL("queue.html"),
  fromQueue = (e) =>
    e &&
    e.id === chrome.runtime.id &&
    String(e.url || "").startsWith(QUEUE_PAGE),
  fromOff = (e) =>
    e &&
    e.id === chrome.runtime.id &&
    String(e.url || "").startsWith(OFFSCREEN);
function syncTabAdSession(e, t, a) {
  try {
    if (!Number.isInteger(e) || e < 0) return;
    const r = Date.now();
    (tabAdState.set(e, { adVisible: !!t, t: r }),
      chrome.storage.session
        .set({ [adKey(e)]: { adVisible: !!t, t: r, src: String(a || "") } })
        .catch(() => {}));
  } catch {}
}
chrome.runtime.onMessage.addListener((e, t, a) => {
  if (
    e &&
    "object" == typeof e &&
    "offscreen" !== e.target &&
    ("string" != typeof e.type || !e.type.startsWith("bulk:"))
  )
    return (
      (async () => {
        if (t && t.id === chrome.runtime.id && "snagly:track" === e.type)
          return (track(e.event, e.props), a(!0));
        if (
          t &&
          t.id === chrome.runtime.id &&
          ("panicLock" === e.type || "cs:PANIC_LOCK" === e.type)
        )
          return (await activatePanicLock(!1 !== e.closePanel), a(!0));
        if ("snagly:claimRewards" === e.type)
          return a({ ok: !1, error: "Rewards removed in v2.4.0" });
        if (t && t.id === chrome.runtime.id && "openExtension" === e.type)
          return a(await openUi(t.tab && t.tab.windowId));
        if (t && t.id === chrome.runtime.id && "toggleBulkBar" === e.type)
          return a(await toggleBulkBarForTab(t.tab));
        if (
          t &&
          t.id === chrome.runtime.id &&
          t.tab &&
          t.tab.id >= 0 &&
          "snagly:adState" === e.type
        )
          return (await isTabScanAllowed(t.tab.id, t.tab.url))
            ? (syncTabAdSession(t.tab.id, !!e.adVisible, "content_adState"),
              ensureMainPrerollHook(t.tab.id),
              a(!0))
            : a(!1);
        if (
          t &&
          t.id === chrome.runtime.id &&
          t.tab &&
          t.tab.id >= 0 &&
          "snagly:mediaObserved" === e.type
        ) {
          const r = t.tab.id;
          if (!(await isTabScanAllowed(r, e.pageUrl || t.tab.url)))
            return a(!1);
          "boolean" == typeof e.adVisible &&
            syncTabAdSession(r, e.adVisible, "content_media");
          const i =
              "string" == typeof e.pageUrl && isWeb(e.pageUrl)
                ? e.pageUrl
                : t.tab.url || "",
            s = Array.isArray(e.items) ? e.items.slice(0, 30) : [];
          for (const e of s) {
            if (!e || "string" != typeof e.url || !isWeb(e.url)) continue;
            let a = Detect.classify(e.url, "");
            if (
              ((a && "hls" === a.kind) ||
                "hls" !== e.kind ||
                !e.fromEarlyConfig ||
                (a = { kind: "hls", ext: "mp4", audio: !1 }),
              !a || ("file" === a.kind && a.audio))
            )
              continue;
            const s = getCapturedHeaders(e.url);
            await addVideo(
              r,
              {
                url: e.url,
                kind: a.kind,
                ext: a.ext || "mp4",
                audio: !!a.audio,
                size: 0,
                dur: Number.isFinite(+e.dur) && +e.dur > 0 ? +e.dur : 0,
                w: Number.isFinite(+e.w) && +e.w > 0 ? +e.w : 0,
                h: Number.isFinite(+e.h) && +e.h > 0 ? +e.h : 0,
                hintLabel:
                  "string" == typeof e.hintLabel
                    ? e.hintLabel.slice(0, 32)
                    : "",
                frameId: t.frameId || 0,
                reqHeaders: s || null,
                docUrl: i,
                fromDom: !!e.fromDom,
                fromObserver: !!e.fromObserver,
                fromEarlyConfig: !!e.fromEarlyConfig,
                postAdTransition: !!e.postAdTransition,
                adVisibleAtLoad: !!e.adVisibleAtLoad && !e.fromEarlyConfig,
                inAdBox: !!e.inAdBox,
                t: Date.now(),
              },
              i,
            );
          }
          return a(!0);
        }
        if (
          t &&
          t.id === chrome.runtime.id &&
          t.tab &&
          t.tab.id >= 0 &&
          "snagly:vimeoConfig" === e.type
        )
          return (await isTabScanAllowed(t.tab.id, t.tab.url))
            ? (await handleVimeoConfigMessage(t.tab.id, t.frameId || 0, e),
              chrome.tabs
                .sendMessage(t.tab.id, { type: "snagly:streamsUpdated" })
                .catch(() => {}),
              a(!0))
            : a(!1);
        if (
          t &&
          t.id === chrome.runtime.id &&
          t.tab &&
          t.tab.id >= 0 &&
          "snagly:overlayGetState" === e.type
        )
          return a(await handleOverlayGetState(t.tab, e));
        if (
          t &&
          t.id === chrome.runtime.id &&
          t.tab &&
          t.tab.id >= 0 &&
          "snagly:overlayResolveResolutions" === e.type
        )
          return a(await handleOverlayResolveResolutions(t.tab, e));
        if (
          t &&
          t.id === chrome.runtime.id &&
          t.tab &&
          t.tab.id >= 0 &&
          "snagly:overlayStartDownload" === e.type
        )
          return a(await handleOverlayStartDownload(t.tab, e));
        if (
          t &&
          t.id === chrome.runtime.id &&
          t.tab &&
          t.tab.id >= 0 &&
          "snagly:overlayOpenPro" === e.type
        ) {
          const r = (e && e.code) || "PRO_QUALITY";
          track("pro_modal", { code: r, src: "overlay" });
          return (
            await chrome.storage.session
              .set({
                pendingProModal: {
                  code: r,
                  message: LIMIT_MSG[r] || LIMIT_MSG.PRO_QUALITY,
                  at: Date.now(),
                },
              })
              .catch(() => {}),
            await openUi(t.tab.windowId),
            a({ ok: !0 })
          );
        }
        if (fromPanel(t) || fromQueue(t)) {
          switch (e.type) {
            case "getVideos": {
              if ((await gateReady, !Number.isInteger(e.tabId)))
                return a({
                  blocked: !1,
                  isWeb: !1,
                  host: "",
                  origin: "",
                  scanAllowed: !1,
                  remembered: !1,
                  videos: [],
                  subtitles: [],
                  vimeo: [],
                  siteHint: null,
                });
              const t = await getTab(e.tabId),
                r = BlockedSites.evaluate({ tabUrl: t && t.url }),
                i = (await chrome.storage.session.get(bKey(e.tabId)))[
                  bKey(e.tabId)
                ];
              if (i || (r.blocked && "service" === r.reason))
                return a({
                  blocked: !0,
                  isWeb: !(!t || !isWeb(t.url)),
                  host: (i && i.host) || r.host,
                  origin: originOfUrl(t && t.url),
                  scanAllowed: !1,
                  remembered: !1,
                  videos: [],
                  subtitles: [],
                  vimeo: [],
                  siteHint: null,
                });
              const s = !(!t || !isWeb(t.url)),
                o = originOfUrl(t && t.url),
                n = hostOfUrl(t && t.url),
                l = !(!o || !rememberedOrigins.has(o)),
                c = !!s && (await isTabScanAllowed(e.tabId, t.url));
              if (!s || !c)
                return a({
                  blocked: !1,
                  isWeb: s,
                  host: n,
                  origin: o,
                  scanAllowed: !1,
                  remembered: l,
                  videos: [],
                  subtitles: [],
                  vimeo: [],
                  siteHint: null,
                });
              const d = await chrome.storage.session.get([
                vKey(e.tabId),
                sKey(e.tabId),
                vimKey(e.tabId),
              ]);
              return a({
                blocked: !1,
                isWeb: !0,
                host: n,
                origin: o,
                scanAllowed: !0,
                remembered: l,
                videos: d[vKey(e.tabId)] || [],
                subtitles: d[sKey(e.tabId)] || [],
                vimeo: d[vimKey(e.tabId)] || [],
                siteHint: getSiteCacheHint(t && t.url),
              });
            }
            case "scanCurrentSite": {
              await gateReady;
              const t =
                Number.isInteger(e.tabId) && e.tabId >= 0
                  ? await getTab(e.tabId)
                  : null;
              if (!t || !isWeb(t.url))
                return a({ ok: !1, error: "Open a regular webpage first." });
              const r = BlockedSites.evaluate({ tabUrl: t.url });
              if (r.blocked && "service" === r.reason)
                return (
                  await markBlocked(t.id, r),
                  a({ ok: !1, blocked: !0, host: r.host })
                );
              const i = originOfUrl(t.url);
              if (!i) return a({ ok: !1, error: "Invalid website origin." });
              if (
                (tabOriginCache.set(t.id, i),
                scannedTabOrigins.set(t.id, i),
                await persistScannedTabs(),
                e.remember)
              ) {
                rememberedOrigins.add(i);
                const { remembered_sites: e = {} } = await chrome.storage.local
                  .get("remembered_sites")
                  .catch(() => ({}));
                ((e[i] = !0),
                  await chrome.storage.local.set({ remembered_sites: e }));
              }
              return (
                ensureMainPrerollHook(t.id),
                "undefined" != typeof VimeoFix &&
                  (ensureVimeoHooks(t.id, 0), vimeoRescan(t.id)),
                a({
                  ok: !0,
                  origin: i,
                  host: hostOfUrl(t.url),
                  remembered: rememberedOrigins.has(i),
                })
              );
            }
            case "setSiteRemembered": {
              await gateReady;
              const t =
                  Number.isInteger(e.tabId) && e.tabId >= 0
                    ? await getTab(e.tabId)
                    : null,
                r = originOfUrl(e.origin || e.url || (t && t.url));
              if (!r) return a({ ok: !1 });
              if (e.remember && BlockedSites.matchUrl(r + "/"))
                return a({ ok: !1, blocked: !0 });
              const { remembered_sites: i = {} } = await chrome.storage.local
                .get("remembered_sites")
                .catch(() => ({}));
              if (e.remember)
                ((i[r] = !0),
                  rememberedOrigins.add(r),
                  t &&
                    t.id >= 0 &&
                    originOfUrl(t.url) === r &&
                    (tabOriginCache.set(t.id, r),
                    ensureMainPrerollHook(t.id),
                    "undefined" != typeof VimeoFix &&
                      (ensureVimeoHooks(t.id, 0), vimeoRescan(t.id))));
              else if (
                (delete i[r],
                rememberedOrigins.delete(r),
                e.keepCurrentTab && t && t.id >= 0 && originOfUrl(t.url) === r)
              )
                (scannedTabOrigins.set(t.id, r), await persistScannedTabs());
              else if (!e.keepCurrentTab) {
                let e = !1;
                for (const [t, a] of [...scannedTabOrigins.entries()])
                  a === r && (scannedTabOrigins.delete(t), (e = !0));
                e && (await persistScannedTabs());
              }
              return (
                await chrome.storage.local.set({ remembered_sites: i }),
                a({ ok: !0, origin: r, remembered: rememberedOrigins.has(r) })
              );
            }
            case "getRememberedSites": {
              await gateReady;
              const e = [...rememberedOrigins]
                .sort((e, t) => e.localeCompare(t))
                .map((e) => ({ origin: e, host: hostOfUrl(e) }));
              return a({ ok: !0, sites: e });
            }
            case "clearRememberedSites":
              return (
                await gateReady,
                rememberedOrigins.clear(),
                await chrome.storage.local.set({ remembered_sites: {} }),
                a({ ok: !0 })
              );
            case "switchUiMode": {
              const t = "side" === e.mode ? "side" : "popup";
              return (
                (uiMode = t),
                await chrome.storage.local.set({ uiMode: t }),
                await applyUiMode(),
                "side" === t
                  ? await openUi(e.windowId).catch(() => {})
                  : e.reopenAfterClose &&
                    setTimeout(() => {
                      chrome.action
                        .openPopup(e.windowId ? { windowId: e.windowId } : {})
                        .catch(() => {});
                    }, 160),
                a({ ok: !0, mode: t })
              );
            }
            case "openExtensionUi":
              return (await openUi(e.windowId), a({ ok: !0 }));
            case "setProbeReferer":
              return (
                await setProbeReferer(
                  e.pageUrl || "",
                  e.streamUrl || "",
                  e.reqHeaders || null,
                ),
                a(!0)
              );
            case "prepareProbeHeaders":
              return (
                await prepareProbeHeaders(e.pageUrl || "", e.streams || []),
                a(!0)
              );
            case "cacheOverlayEntries":
              return (
                Number.isInteger(e.tabId) &&
                  e.tabId >= 0 &&
                  isWeb(e.tabUrl || "") &&
                  (await chrome.storage.session
                    .set({
                      [ovKey(e.tabId)]: {
                        tabUrl: e.tabUrl,
                        updatedAt: Date.now(),
                        entries: Array.isArray(e.entries) ? e.entries : [],
                      },
                    })
                    .catch(() => {}),
                  chrome.tabs
                    .sendMessage(e.tabId, { type: "snagly:streamsUpdated" })
                    .catch(() => {})),
                a(!0)
              );
            case "openQueueForPhone":
              return fromPanel(t)
                ? (openQueueTab(!0), a({ ok: !0 }))
                : a({ ok: !1 });
            case "startJob":
            case "startStudioJob":
              return (
                fromQueue(t) &&
                  e.job &&
                  !(await SnaglyLicense.isPro()) &&
                  (e.job.webOnly = !0),
                a(await startJob(e, t))
              );
            case "renameJob": {
              if (!okId(e.id)) return a({ ok: !1 });
              const t = cleanName(e.name || "");
              if (!t) return a({ ok: !1 });
              let r = t;
              return (
                await mutate((a) => {
                  const i = a[e.id];
                  if (!i) return;
                  const s =
                      (i.name && /\.[a-z0-9]{2,5}$/i.exec(i.name)?.[0]) ||
                      (i.req?.ext ? "." + i.req.ext : ".mp4"),
                    o = /\.[a-z0-9]{2,5}$/i.test(t),
                    n = o ? t.replace(/\.[^.]+$/, "") : t;
                  ((r = o ? t : n + s),
                    (i.name = r),
                    (i.title = n),
                    i.req &&
                      ((i.req.name = r),
                      (i.req.fallbackName = r),
                      (i.req.title = n)));
                }),
                queueRename(e.id, r),
                "undefined" != typeof CSDB &&
                  CSDB.updateVideo &&
                  (await CSDB.updateVideo(e.id, {
                    name: r,
                    title: r.replace(/\.[^.]+$/, ""),
                  }).catch(() => {})),
                chrome.runtime
                  .sendMessage({
                    target: "offscreen",
                    type: "off:renameJob",
                    id: e.id,
                    name: r,
                  })
                  .catch(() => {}),
                a({ ok: !0, name: r })
              );
            }
            case "markJobSavedToPc": {
              if (!okId(e.id)) return a({ ok: !1 });
              const t = Date.now();
              return (
                await mutate((a) => {
                  const r = a[e.id];
                  r && ((r.savedToPc = !0), (r.savedToPcAt = t));
                }),
                "undefined" != typeof CSDB &&
                  CSDB.updateVideo &&
                  (await CSDB.updateVideo(e.id, {
                    savedToPc: !0,
                    savedToPcAt: t,
                  }).catch(() => {})),
                a({ ok: !0 })
              );
            }
            case "stopLiveJob":
              return (
                okId(e.id) &&
                  (await toOffscreen({ type: "off:stopLive", id: e.id })),
                a(!0)
              );
            case "keepTempForever":
              return okId(e.id)
                ? (await mutate((t) => {
                    const a = t[e.id];
                    a &&
                      ((a.isTemp = !1),
                      (a.tempExpiresAt = 0),
                      (a.tempHours = 0));
                  }),
                  "undefined" != typeof CSDB &&
                    CSDB.updateVideo &&
                    (await CSDB.updateVideo(e.id, {
                      isTemp: !1,
                      tempExpiresAt: 0,
                      tempHours: 0,
                    }).catch(() => {})),
                  a({ ok: !0 }))
                : a({ ok: !1 });
            case "deleteTempVideoNow": {
              if (!okId(e.id)) return a({ ok: !1 });
              const t = [];
              return (
                await mutate((a) => {
                  const r = a[e.id];
                  r &&
                    (r.vaultKey && t.push(r.vaultKey),
                    r.audioVaultKey && t.push(r.audioVaultKey),
                    delete a[e.id]);
                }),
                "undefined" != typeof CSDB &&
                  CSDB.deleteVideo &&
                  (await CSDB.deleteVideo(e.id).catch(() => {})),
                t.length &&
                  (await toOffscreen({
                    type: "off:deleteVault",
                    keys: t,
                    tempKeys: [],
                    jobIds: [e.id],
                  }).catch(() => {})),
                a({ ok: !0 })
              );
            }
            case "runTempCleanup": {
              const e = await runTempVaultCleanup();
              return a({ ok: !0, removed: e });
            }
            case "savePartialJob": {
              if (!okId(e.id))
                return a({ ok: !1, error: "Invalid download ID." });
              const t = ((await chrome.storage.local.get("jobs")).jobs || {})[
                e.id
              ];
              if (!t) return a({ ok: !1, error: "Download not found." });
              if ([...dlJobs].some(([, t]) => t === e.id) && !t.vaultKey)
                return a({
                  ok: !1,
                  error: "Chrome's direct download cannot export mid-stream.",
                });
              const r = await SavePrefs.get(),
                i = (t.req && t.req.ext) || "mp4",
                s = (t.req && t.req.kind) || "hls",
                o =
                  !(!t.req || !t.req.forceVault) ||
                  ("boolean" == typeof t.useVault ? t.useVault : r.vault),
                n =
                  o || "sub" === s
                    ? null
                    : "tmp_" + ((t.req && t.req.resumeId) || t.id) + "." + i,
                l = await toOffscreen({
                  type: "off:savePartial",
                  id: e.id,
                  force: !!e.force,
                  job: t.req || {},
                  meta: {
                    id: t.id,
                    vaultKey: t.vaultKey || (o ? t.id + "." + i : null),
                    tempKey: n,
                    site: hostOfUrl(t.src || (t.req && t.req.url) || ""),
                    name: t.name || t.title || "video.mp4",
                    ext: i,
                    kind: s,
                    vault: o,
                  },
                });
              return a(
                l || { ok: !1, error: "Could not inspect partial download." },
              );
            }
            case "resetExtension": {
              const t = "cleanAll" === e.mode,
                r = await chrome.storage.local.get(null);
              if (t) {
                for (const [e] of dlJobs)
                  await chrome.downloads.cancel(e).catch(() => {});
                dlJobs.clear();
                const e = r.jobs || {};
                for (const t of Object.values(e))
                  (t &&
                    "running" === t.status &&
                    (await toOffscreen({ type: "off:cancel", id: t.id }).catch(
                      () => {},
                    )),
                    clearDlRule(t?.ruleId));
                ("function" == typeof globalThis.__csBulkClearAll &&
                  (await globalThis.__csBulkClearAll().catch(() => {})),
                  await toOffscreen({ type: "off:clearAllVault" }).catch(
                    () => {},
                  ),
                  await clearAllDynamicHeaderRules(),
                  urlHeaders.clear(),
                  pathHeaders.clear(),
                  hdrSeen.clear(),
                  await chrome.alarms.clearAll().catch(() => {}),
                  chrome.alarms.create("snagly_temp_cleanup", {
                    delayInMinutes: 1,
                    periodInMinutes: 15,
                  }),
                  Object.keys(r).length && (await chrome.storage.local.clear()),
                  await chrome.storage.session.clear());
              } else {
                const e = new Set([
                    "privacyPinHash",
                    "decoyPinHash",
                    "browserStarts",
                    "reviewDone",
                    "pcFolderLabel",
                    "pcFolderUpdatedAt",
                    "receiverBaseUrl",
                    "receiverBaseCustom",
                  ]),
                  t = r.jobs || {},
                  a = {};
                for (const [e, r] of Object.entries(t))
                  if (
                    r &&
                    "done" === r.status &&
                    "vault" === r.saved &&
                    r.vaultKey
                  )
                    a[e] = r;
                  else if (r && "running" === r.status) {
                    const t = [...dlJobs].find(([, t]) => t === e);
                    (t
                      ? (await chrome.downloads.cancel(t[0]).catch(() => {}),
                        dlJobs.delete(t[0]))
                      : await toOffscreen({ type: "off:cancel", id: e }).catch(
                          () => {},
                        ),
                      clearDlRule(r.ruleId));
                  }
                "function" == typeof globalThis.__csBulkClearNonVault &&
                  (await globalThis.__csBulkClearNonVault().catch(() => {}));
                const i = Object.keys(r).filter(
                  (t) => !e.has(t) && "jobs" !== t,
                );
                (i.length && (await chrome.storage.local.remove(i)),
                  await chrome.storage.local.set({ jobs: a }));
                const s = await chrome.storage.session.get(null),
                  o = {};
                for (const e of Object.keys(s))
                  (e.startsWith("v_") ||
                    e.startsWith("s_") ||
                    e.startsWith("b_") ||
                    e.startsWith("vim_")) &&
                    (o[e] = s[e]);
                (await chrome.storage.session.clear(),
                  Object.keys(o).length &&
                    (await chrome.storage.session.set(o)));
              }
              return (
                (privacyOn = !1),
                (decoySession = !1),
                (siteCache = {}),
                rememberedOrigins.clear(),
                bulkOrigins.clear(),
                scannedTabOrigins.clear(),
                bulkSniffTabIds.clear(),
                mainPrerollHookLastInject.clear(),
                vimeoHookLastInject.clear(),
                (notifEnabled = !0),
                (crashOptIn = !1),
                (queueConcurrency = parseConc(CONFIG.QUEUE_CONCURRENCY, 10)),
                (speedLimitBps = CONFIG.SPEED_LIMIT_BPS || 0),
                (uiMode = "popup"),
                await applyUiMode(),
                await setToolbarDisguise(!1),
                rebuildContextMenus(),
                a({ ok: !0, mode: t ? "cleanAll" : "keepVault" })
              );
            }
            case "runScheduledNow":
              return (await runScheduledById(e.id), a(!0));
            case "cancelScheduled": {
              chrome.alarms.clear("cs_sched_" + e.id).catch(() => {});
              const { scheduled_jobs: t = [] } =
                await chrome.storage.local.get("scheduled_jobs");
              return (
                await chrome.storage.local.set({
                  scheduled_jobs: t.filter((t) => t.id !== e.id),
                }),
                a(!0)
              );
            }
            case "pauseJob": {
              if (!okId(e.id)) return a(!0);
              singlePausedIds.add(e.id);
              let t = !1;
              if (
                (await mutate((a) => {
                  const r = a[e.id];
                  r &&
                    ("queued" === r.status ||
                      ("running" === r.status && r.resolving)) &&
                    ((r.status = "paused"),
                    (r.resolving = !1),
                    (r.stage = ""),
                    (r.error = "Paused, select Resume to continue."),
                    (r.finished = Date.now()),
                    (r.pausedAt = Date.now()),
                    (t = !0));
                }),
                t)
              )
                await pumpQueue();
              else {
                const t = [...dlJobs].find(([, t]) => t === e.id);
                t
                  ? (await chrome.downloads.pause(t[0]).catch(() => {}),
                    await mutate((t) => {
                      const a = t[e.id];
                      a &&
                        "running" === a.status &&
                        ((a.status = "paused"),
                        (a.error = "Paused, select Resume to continue."),
                        (a.pausedAt = Date.now()));
                    }))
                  : await toOffscreen({ type: "off:pause", id: e.id });
              }
              return a(!0);
            }
            case "resumeJob": {
              if (!okId(e.id)) return a(!1);
              (singlePausedIds.delete(e.id), singleCancelledIds.delete(e.id));
              const t = ((await chrome.storage.local.get("jobs")).jobs || {})[
                e.id
              ];
              if (t && null != t.dlId) {
                const [r] = await chrome.downloads
                  .search({ id: t.dlId })
                  .catch(() => []);
                if (
                  r &&
                  r.canResume &&
                  (r.paused ||
                    "interrupted" === r.state ||
                    "in_progress" === r.state)
                )
                  try {
                    return (
                      await chrome.downloads.resume(r.id),
                      dlJobs.set(r.id, e.id),
                      await mutate((t) => {
                        const a = t[e.id];
                        a &&
                          ((a.status = "running"),
                          (a.error = ""),
                          (a.stage = ""));
                      }),
                      queueUpdateStatus(e.id, "Downloading"),
                      pollDirect(),
                      a({ ok: !0, resumedDirect: !0 })
                    );
                  } catch {}
              }
              return (
                await mutate((t) => {
                  const a = t[e.id];
                  a &&
                    a.req &&
                    ((a.resumeBaselineBytes = Math.max(
                      num(a.bytes),
                      num(a.resumeBaselineBytes),
                    )),
                    (a.resumeBaselineDone = Math.max(
                      num(a.done),
                      num(a.resumeBaselineDone),
                    )),
                    (a.resumeBaselineTotal = Math.max(
                      num(a.total),
                      num(a.resumeBaselineTotal),
                    )),
                    (a.waitedInQueue = !0),
                    (a.resolving = !1),
                    (a.stage = ""),
                    (a.recoveryAttempted = 0),
                    (a.status = "queued"),
                    (a.systemCancelled = !1),
                    (a.error = ""),
                    (a.queueOrder = ++nextQueueOrder),
                    (a.req.resumeId = a.req.resumeId || a.id));
                }),
                queueUpdateStatus(e.id, "Queued"),
                updateActionAlertIcon().catch(() => {}),
                await pumpQueue(),
                a({ ok: !0 })
              );
            }
            case "setConcurrency": {
              const t = parseConc(e.value, queueConcurrency);
              return (
                (queueConcurrency = t),
                await chrome.storage.local
                  .set({ queueConcurrency: t })
                  .catch(() => {}),
                await pumpQueue(),
                "function" == typeof globalThis.__csBulkPump &&
                  globalThis.__csBulkPump(),
                a({ ok: !0, value: t })
              );
            }
            case "reorderQueue":
              return (
                await mutate((t) => {
                  if (Array.isArray(e.order))
                    e.order.forEach((e, a) => {
                      t[e] && (t[e].queueOrder = a + 1);
                    });
                  else if (okId(e.id) && ("up" === e.dir || "down" === e.dir)) {
                    const a = Object.values(t)
                        .filter((e) => "queued" === e.status)
                        .sort(
                          (e, t) =>
                            (e.queueOrder || e.created) -
                            (t.queueOrder || t.created),
                        ),
                      r = a.findIndex((t) => t.id === e.id),
                      i = "up" === e.dir ? r - 1 : r + 1;
                    if (r >= 0 && i >= 0 && i < a.length) {
                      const e = a[r].queueOrder || a[r].created;
                      ((a[r].queueOrder = a[i].queueOrder || a[i].created),
                        (a[i].queueOrder = e));
                    }
                  }
                }),
                a(!0)
              );
            case "cancelJob": {
              if (!okId(e.id)) return a(!0);
              (singleCancelledIds.add(e.id), singlePausedIds.delete(e.id));
              const t = [...dlJobs].find(([, t]) => t === e.id);
              t &&
                (dlJobs.delete(t[0]),
                await chrome.downloads.cancel(t[0]).catch(() => {}));
              const r = await chrome.runtime
                .getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })
                .catch(() => []);
              return (
                r &&
                  r.length &&
                  chrome.runtime
                    .sendMessage({
                      target: "offscreen",
                      type: "off:cancel",
                      id: e.id,
                    })
                    .catch(() => {}),
                await mutate((t) => {
                  const a = t[e.id];
                  a &&
                    "done" !== a.status &&
                    (clearDlRule(a.ruleId),
                    (a.ruleId = null),
                    (a.status = "cancelled"),
                    (a.resolving = !1),
                    (a.stage = "Cancelled"),
                    (a.systemCancelled = !1),
                    (a.speed = 0),
                    (a.etaSec = 0),
                    (a.error = ""),
                    (a.finished = Date.now()),
                    a.req && (a.req.resumeId = a.req.resumeId || a.id),
                    (a.resumeBaselineBytes = Math.max(
                      num(a.bytes),
                      num(a.resumeBaselineBytes),
                    )),
                    (a.resumeBaselineDone = Math.max(
                      num(a.done),
                      num(a.resumeBaselineDone),
                    )),
                    (a.resumeBaselineTotal = Math.max(
                      num(a.total),
                      num(a.resumeBaselineTotal),
                    )));
                }),
                queueUpdateStatus(e.id, "Cancelled"),
                SnaglyCredits.refund(e.id).catch(() => {}),
                forgetDownload(e.id).catch(() => {}),
                updateActionAlertIcon().catch(() => {}),
                await pumpQueue(),
                a(!0)
              );
            }
            case "openSource": {
              const t = String(e.url || "");
              return (
                isWeb(t) &&
                  !BlockedSites.matchUrl(t) &&
                  (await chrome.tabs.create({ url: t })),
                a(!0)
              );
            }
            case "panicLock":
              return (await activatePanicLock(!!e.closePanel), a(!0));
            case "removeJobs": {
              const t = [],
                r = [],
                i = [];
              return (
                Array.isArray(e.ids) &&
                  (await mutate((a) => {
                    for (const s of e.ids)
                      if (okId(s) && a[s] && "running" !== a[s].status) {
                        if (
                          (i.push(s),
                          a[s].vaultKey && t.push(a[s].vaultKey),
                          a[s].audioVaultKey && t.push(a[s].audioVaultKey),
                          !a[s].useVault && a[s].req && "sub" !== a[s].req.kind)
                        ) {
                          const e = a[s].req.resumeId || s;
                          r.push("tmp_" + e + "." + (a[s].req.ext || "mp4"));
                        }
                        delete a[s];
                      } else okId(s) && !a[s] && i.push(s);
                  })),
                i.length && queueRemoveIds(i),
                updateActionAlertIcon().catch(() => {}),
                (t.length || r.length || i.length) &&
                  toOffscreen({
                    type: "off:deleteVault",
                    keys: t,
                    tempKeys: r,
                    jobIds: i,
                  }).catch(() => {}),
                a(!0)
              );
            }
            case "registerBlobDownload": {
              const t = String(e.url || ""),
                r = String(e.filename || "")
                  .split(/[\\/]+/)
                  .map((e) => e.replace(/[:*?"<>|\x00-\x1f]/g, "_").trim())
                  .filter(Boolean);
              if (r.length) {
                const e = r.length - 1,
                  t = (/\.[a-z0-9]{2,5}$/i.exec(r[e])?.[0] || "")
                    .replace(".", "")
                    .toLowerCase(),
                  a =
                    "json" === t ||
                    "srt" === t ||
                    "vtt" === t ||
                    "ass" === t ||
                    "zip" === t
                      ? t
                      : SavePrefs.sanitizeMediaExt(t, "mp4");
                r[e] = SavePrefs.cleanFileKeepExt(r[e], a);
              }
              const i = r.join("/");
              return (
                t &&
                  i &&
                  (pendingBlobFilenames.set(t, i),
                  setTimeout(() => pendingBlobFilenames.delete(t), 6e4)),
                a(!0)
              );
            }
            case "resolveJobFile": {
              const t = String(e.id || "");
              let r = null;
              if (!!e.bulk) {
                const { bulk_jobs: e = [] } = await chrome.storage.local
                  .get("bulk_jobs")
                  .catch(() => ({}));
                r = e.find((e) => e.id === t) || null;
              } else {
                r =
                  ((await chrome.storage.local.get("jobs")).jobs || {})[t] ||
                  null;
              }
              if (!r) return a({ ok: !1 });
              const i = cleanName(r.name || r.title || "video.mp4"),
                s = r.vaultKey || null,
                o = r.src || (r.req && r.req.url) || "",
                n =
                  null != r.dlId
                    ? r.dlId
                    : null != r.downloadId
                      ? r.downloadId
                      : null;
              if (null != n) {
                const [e] = await chrome.downloads
                  .search({ id: n })
                  .catch(() => []);
                if (e && e.filename && !1 !== e.exists)
                  return a({
                    ok: !0,
                    filePath: e.filename,
                    filename: e.filename.split(/[\\/]/).pop() || i,
                    exists: !0,
                    vaultKey: s,
                    src: o,
                  });
              }
              if (r.diskPath || r.path) {
                const e = r.diskPath || r.path;
                return a({
                  ok: !0,
                  filePath: e,
                  filename: e.split(/[\\/]/).pop() || i,
                  vaultKey: s,
                  src: o,
                });
              }
              const l = await chrome.downloads
                  .search({
                    state: "complete",
                    exists: !0,
                    orderBy: ["-startTime"],
                    limit: 50,
                  })
                  .catch(() => []),
                c = i.replace(/\.[^.]+$/, "").toLowerCase(),
                d = l.find((e) => {
                  if (!e.filename) return !1;
                  const t = e.filename.split(/[\\/]/).pop() || "",
                    a = t.replace(/ \(\d+\)(\.[^.]+)$/, "$1");
                  return (
                    t.toLowerCase() === i.toLowerCase() ||
                    a.toLowerCase() === i.toLowerCase() ||
                    (c && t.toLowerCase().startsWith(c))
                  );
                });
              return d && d.filename
                ? a({
                    ok: !0,
                    filePath: d.filename,
                    filename: d.filename.split(/[\\/]/).pop() || i,
                    exists: !0,
                    vaultKey: s,
                    src: o,
                  })
                : a({
                    ok: !1,
                    needsFilenameFallback: !0,
                    filename: i,
                    vaultKey: s,
                    src: o,
                  });
            }
            case "openPickFileWindow": {
              const t = new URLSearchParams();
              (t.set("standalone", "1"),
                t.set("pickFile", "1"),
                e.pickStudio && t.set("pickStudio", "1"),
                e.filename &&
                  t.set("pickName", String(e.filename).slice(0, 140)));
              const r = chrome.runtime.getURL("p1.html?" + t.toString());
              try {
                return (
                  await chrome.windows.create({
                    url: r,
                    type: "popup",
                    width: 440,
                    height: 640,
                  }),
                  a({ ok: !0 })
                );
              } catch {
                try {
                  return (await chrome.tabs.create({ url: r }), a({ ok: !0 }));
                } catch {
                  return a({ ok: !1 });
                }
              }
            }
            case "rtcStartShare":
              track("feature", { k: "phone" });
              {
                {
                  const r = await phoneGate(fromQueue(t), e);
                  if (r) return a(r);
                }
                const r = {
                  type: "off:rtcStart",
                  mode: "zip" === e.mode ? "zip" : "queue",
                  startIndex: Number(e.startIndex) || 0,
                  items: Array.isArray(e.items) ? e.items : null,
                  vaultKey: e.vaultKey || "",
                  tempOpfsKey: e.tempOpfsKey || "",
                  tempIdbKey: e.tempIdbKey || "",
                  pickedKey: e.pickedKey || "",
                  filename: e.filename || "video.mp4",
                  receiverBase: e.receiverBase || "",
                };
                let i = await toOffscreen(r);
                if (!i) {
                  if (
                    !(await chrome.runtime
                      .sendMessage({ target: "offscreen", type: "off:ping" })
                      .catch(() => null))
                  ) {
                    try {
                      await chrome.offscreen.closeDocument();
                    } catch {}
                    i = await toOffscreen(r);
                  }
                }
                return (
                  i && i.state && (lastKnownRtcState = i.state),
                  a(i || { ok: !1, error: "Could not start phone transfer." })
                );
              }
            case "resolvePastedPage": {
              const t = String(e.pageUrl || "");
              if (!isWeb(t) || BlockedSites.matchUrl(t))
                return a({ ok: !1, error: "This page is not supported." });
              if ("function" != typeof globalThis.__csResolvePageVideo)
                return a({ ok: !1, error: "Page resolver is unavailable." });
              try {
                const r = await globalThis.__csResolvePageVideo({
                  id: "paste_" + Date.now(),
                  pageUrl: t,
                  quality: Number(e.quality) || 1080,
                  deepFallback: !0,
                  removeAds: !1 !== e.removeAds,
                });
                return r && r.url
                  ? a({
                      ok: !0,
                      title: r.title || "",
                      best: {
                        url: r.url,
                        kind: "mp4" === r.kind ? "file" : r.kind || "hls",
                        ext: (r.kind, "mp4"),
                        size: num(r.estBytes || r.size),
                        dur: num(r.dur),
                        audioUrl: r.audioUrl || null,
                        dashSegs: r.dashSegs || null,
                        dashAudioSegs: r.dashAudioSegs || null,
                        docUrl: r.docUrl || t,
                        label: r.quality?.got
                          ? r.quality.got >= 2160
                            ? "4K"
                            : r.quality.got + "p"
                          : r.videoH >= 2160
                            ? "4K"
                            : r.videoH
                              ? r.videoH + "p"
                              : (r.kind || "Video").toUpperCase(),
                      },
                      candidates: Array.isArray(r.candidates)
                        ? r.candidates.slice(0, 12)
                        : [],
                    })
                  : a({ ok: !1, error: "No video detected on this URL." });
              } catch (e) {
                return a({
                  ok: !1,
                  error: String(
                    (e && e.message) || "Could not detect video on this URL.",
                  ),
                });
              }
            }
            case "rtcStageDirect":
              track("feature", { k: "phone" });
              {
                {
                  const r = await phoneGate(fromQueue(t), e);
                  if (r) return a(r);
                }
                const r = e.job || {},
                  i = String(e.stageId || "s" + Date.now());
                let s = null,
                  o = null;
                try {
                  (r.url &&
                    (s = await addDlRule(
                      r.url,
                      r.finalUrl || r.url,
                      e.srcUrl || r.docUrl || "",
                      ["xmlhttprequest", "other", "media"],
                      r.reqHeaders || null,
                    )),
                    r.audioUrl &&
                      (o = await addDlRule(
                        r.audioUrl,
                        r.audioUrl,
                        e.srcUrl || r.docUrl || "",
                        ["xmlhttprequest", "other", "media"],
                        r.reqHeaders || null,
                      )));
                  const t = {
                    type: "off:rtcStageDirect",
                    stageId: i,
                    job: r,
                    receiverBase: e.receiverBase || "",
                  };
                  let n = await toOffscreen(t);
                  if (!n) {
                    if (
                      !(await chrome.runtime
                        .sendMessage({ target: "offscreen", type: "off:ping" })
                        .catch(() => null))
                    ) {
                      try {
                        await chrome.offscreen.closeDocument();
                      } catch {}
                      n = await toOffscreen(t);
                    }
                  }
                  return (
                    n && n.state && (lastKnownRtcState = n.state),
                    a(
                      n || {
                        ok: !1,
                        error: "Could not prepare video for phone.",
                      },
                    )
                  );
                } finally {
                  (clearDlRule(s), clearDlRule(o));
                }
              }
            case "rtcStageBatchPages":
              track("feature", { k: "phone" });
              {
                {
                  const r = await phoneGate(fromQueue(t), e);
                  if (r) return a(r);
                }
                const r = Array.isArray(e.pages)
                  ? e.pages.filter((e) => e && isWeb(e.pageUrl)).slice(0, 25)
                  : [];
                if (!r.length)
                  return a({
                    ok: !1,
                    error: "Select at least one video first.",
                  });
                if ("function" != typeof globalThis.__csResolvePageVideo)
                  return a({ ok: !1, error: "Resolver unavailable." });
                const i = String(e.stageId || "bs" + Date.now());
                globalThis.__snaglyBatchStage &&
                  ((globalThis.__snaglyBatchStage.aborted = !0),
                  globalThis.__snaglyBatchStage.tempKeys.length &&
                    toOffscreen({
                      type: "off:deleteVault",
                      keys: [],
                      tempKeys: globalThis.__snaglyBatchStage.tempKeys,
                      jobIds: [],
                    }).catch(() => {}));
                const s = {
                  stageId: i,
                  aborted: !1,
                  tempKeys: [],
                  snapshot: null,
                };
                globalThis.__snaglyBatchStage = s;
                const o = (e, t, a) => {
                    globalThis.__snaglyBatchStage !== s ||
                      s.aborted ||
                      ((s.snapshot = {
                        active: !0,
                        status: "staging",
                        stageId: i,
                        filename: e || "Videos",
                        sent: 0,
                        total: 0,
                        pct: Math.max(0, Math.min(100, Math.round(t || 0))),
                        message: String(a || "Preparing videos for phone…"),
                      }),
                      chrome.runtime
                        .sendMessage({ type: "rtc:state", state: s.snapshot })
                        .catch(() => {}));
                  },
                  n = await chrome.runtime
                    .getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })
                    .catch(() => []);
                n &&
                  n.length &&
                  (await toOffscreen({
                    type: "off:rtcCancelStage",
                    stageId: "",
                  }).catch(() => {}),
                  await toOffscreen({ type: "off:rtcStopAll" }).catch(
                    () => {},
                  ));
                const l = [],
                  c = await SavePrefs.get(),
                  d = await metaStripOn(),
                  u = 30 === Number(e.splitSec) ? 30 : 0;
                let m = "";
                for (let t = 0; t < r.length; t++) {
                  if (s.aborted || globalThis.__snaglyBatchStage !== s)
                    return (
                      s.tempKeys.length &&
                        toOffscreen({
                          type: "off:deleteVault",
                          keys: [],
                          tempKeys: s.tempKeys,
                          jobIds: [],
                        }).catch(() => {}),
                      a({ ok: !1, aborted: !0, error: "Cancelled." })
                    );
                  const n = r[t],
                    h = cleanName(n.title || "Video_" + (t + 1)),
                    f = Math.round((t / r.length) * 100);
                  o(
                    h + ".mp4",
                    f,
                    `Video ${t + 1}/${r.length} · Getting resolutions, please wait…`,
                  );
                  let p = null;
                  try {
                    p = await globalThis.__csResolvePageVideo({
                      id: i + "_r" + t,
                      pageUrl: n.pageUrl,
                      tabId:
                        Number.isInteger(e.tabId) && e.tabId >= 0
                          ? e.tabId
                          : null,
                      quality: Number(n.quality || e.quality) || 1080,
                      deepFallback: !0,
                      isStopped: () =>
                        s.aborted || globalThis.__snaglyBatchStage !== s,
                      onStage: (e) =>
                        o(
                          h + ".mp4",
                          f,
                          `Video ${t + 1}/${r.length} · ${e || "Getting resolutions, please wait…"}`,
                        ),
                    });
                  } catch (e) {
                    m = (e && e.message) || String(e || "");
                  }
                  if (s.aborted || globalThis.__snaglyBatchStage !== s)
                    return (
                      s.tempKeys.length &&
                        toOffscreen({
                          type: "off:deleteVault",
                          keys: [],
                          tempKeys: s.tempKeys,
                          jobIds: [],
                        }).catch(() => {}),
                      a({ ok: !1, aborted: !0, error: "Cancelled." })
                    );
                  if (!p || !p.url) continue;
                  const g =
                      "mp4" === p.kind
                        ? "file"
                        : "dash" === p.kind
                          ? "dash"
                          : "hls",
                    b =
                      "file" === g
                        ? SavePrefs.sanitizeMediaExt(
                            /\.(webm|m4v|mov|mkv)(?:$|\?)/i.exec(p.url)?.[1] ||
                              "mp4",
                            "mp4",
                          )
                        : "mp4",
                    y = cleanName(p.title || n.title || "Video_" + (t + 1)),
                    w = cleanFileName(y, b);
                  let v = null,
                    S = null;
                  try {
                    ((v = await addDlRule(
                      p.url,
                      p.url,
                      p.docUrl || n.pageUrl,
                      ["xmlhttprequest", "other", "media"],
                      null,
                    )),
                      p.audioUrl &&
                        (S = await addDlRule(
                          p.audioUrl,
                          p.audioUrl,
                          p.docUrl || n.pageUrl,
                          ["xmlhttprequest", "other", "media"],
                          null,
                        )));
                    const o = await toOffscreen({
                      type: "off:rtcStageDirect",
                      stageId: i + "_" + t,
                      parentStageId: i,
                      stageOnly: !0,
                      batchLabel: `Video ${t + 1}/${r.length}`,
                      receiverBase: e.receiverBase || "",
                      job: {
                        kind: g,
                        ext: b,
                        url: p.url,
                        audioUrl: p.audioUrl || null,
                        dashSegs: Array.isArray(p.dashSegs) ? p.dashSegs : null,
                        dashAudioSegs: Array.isArray(p.dashAudioSegs)
                          ? p.dashAudioSegs
                          : null,
                        size: num(p.estBytes || p.size),
                        docUrl: p.docUrl || n.pageUrl,
                        fallbackName: w,
                        name: w,
                        splitSec: u,
                        stripMeta: d,
                        autoConvertMp4: !1 !== c.autoConvertMp4,
                        conc: CONFIG.CONNECTIONS || 8,
                      },
                    });
                    if (o && o.ok && Array.isArray(o.stagedItems))
                      for (const e of o.stagedItems)
                        e &&
                          e.tempOpfsKey &&
                          (s.tempKeys.push(e.tempOpfsKey),
                          l.push({
                            tempOpfsKey: e.tempOpfsKey,
                            filename: e.filename || w,
                          }));
                    else {
                      if (o && o.aborted)
                        return (
                          s.tempKeys.length &&
                            toOffscreen({
                              type: "off:deleteVault",
                              keys: [],
                              tempKeys: s.tempKeys,
                              jobIds: [],
                            }).catch(() => {}),
                          a({ ok: !1, aborted: !0, error: "Cancelled." })
                        );
                      o && o.error && (m = o.error);
                    }
                  } finally {
                    (clearDlRule(v), clearDlRule(S));
                  }
                }
                if (s.aborted || globalThis.__snaglyBatchStage !== s)
                  return (
                    s.tempKeys.length &&
                      toOffscreen({
                        type: "off:deleteVault",
                        keys: [],
                        tempKeys: s.tempKeys,
                        jobIds: [],
                      }).catch(() => {}),
                    a({ ok: !1, aborted: !0, error: "Cancelled." })
                  );
                if (((globalThis.__snaglyBatchStage = null), !l.length))
                  return (
                    chrome.runtime
                      .sendMessage({ type: "rtc:state", state: { active: !1 } })
                      .catch(() => {}),
                    a({
                      ok: !1,
                      error:
                        m || "No selected videos could be prepared for phone.",
                    })
                  );
                s.tempKeys = [];
                const h = await toOffscreen({
                  type: "off:rtcStart",
                  mode: "queue",
                  startIndex: 0,
                  items: l,
                  filename: l[0].filename,
                  receiverBase: e.receiverBase || "",
                });
                return a(
                  h || { ok: !1, error: "Could not start phone transfer." },
                );
              }
            case "rtcCancelStage": {
              const t = globalThis.__snaglyBatchStage;
              if (t && (!e.stageId || t.stageId === e.stageId)) {
                t.aborted = !0;
                const e = t.tempKeys ? t.tempKeys.splice(0) : [];
                ((globalThis.__snaglyBatchStage = null),
                  e.length &&
                    toOffscreen({
                      type: "off:deleteVault",
                      keys: [],
                      tempKeys: e,
                      jobIds: [],
                    }).catch(() => {}));
              }
              const r = await chrome.runtime
                .getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })
                .catch(() => []);
              return (
                r &&
                  r.length &&
                  (await toOffscreen({
                    type: "off:rtcCancelStage",
                    stageId: e.stageId || "",
                  }).catch(() => {})),
                chrome.runtime
                  .sendMessage({ type: "rtc:state", state: { active: !1 } })
                  .catch(() => {}),
                a({ ok: !0 })
              );
            }
            case "rtcGetStatus": {
              const e = await chrome.runtime
                .getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })
                .catch(() => []);
              if (e && e.length) {
                const e = await toOffscreen({ type: "off:rtcStatus" });
                if (e && e.state) {
                  if (e.state.active)
                    return ((lastKnownRtcState = e.state), a(e));
                  lastKnownRtcState &&
                    "staging" !== lastKnownRtcState.status &&
                    (lastKnownRtcState = null);
                }
              } else lastKnownRtcState = null;
              const t = globalThis.__snaglyBatchStage;
              return t && !t.aborted && t.snapshot
                ? a({ ok: !0, state: t.snapshot })
                : lastKnownRtcState && lastKnownRtcState.active
                  ? a({ ok: !0, state: lastKnownRtcState })
                  : a({ ok: !0, state: { active: !1 } });
            }
            case "showDownload":
              if (null != e.dlId)
                try {
                  return (
                    await chrome.downloads.show(Number(e.dlId)),
                    a({ ok: !0 })
                  );
                } catch {}
              return a({ ok: !1 });
            case "clearWebDownloads": {
              const e = [],
                t = [],
                r = [];
              (await mutate((a) => {
                for (const [i, s] of Object.entries(a))
                  if (
                    s &&
                    s.webOnly &&
                    "running" !== s.status &&
                    "queued" !== s.status
                  ) {
                    if (
                      (r.push(i),
                      s.vaultKey && e.push(s.vaultKey),
                      s.audioVaultKey && e.push(s.audioVaultKey),
                      !s.useVault && s.req && "sub" !== s.req.kind)
                    ) {
                      const e = s.req.resumeId || i;
                      t.push("tmp_" + e + "." + (s.req.ext || "mp4"));
                    }
                    delete a[i];
                  }
              }),
                r.length && queueRemoveIds(r),
                updateActionAlertIcon().catch(() => {}),
                (e.length || t.length || r.length) &&
                  toOffscreen({
                    type: "off:deleteVault",
                    keys: e,
                    tempKeys: t,
                    jobIds: r,
                  }).catch(() => {}));
              const { snagly_queue: i = [] } = await chrome.storage.session
                .get("snagly_queue")
                .catch(() => ({}));
              return (
                Array.isArray(i) &&
                  i.length &&
                  (await chrome.storage.session
                    .set({
                      snagly_queue: i.filter(
                        (e) =>
                          e &&
                          ("Downloading" === e.status ||
                            "Queued" === e.status ||
                            "Paused" === e.status),
                      ),
                    })
                    .catch(() => {})),
                a({ ok: !0 })
              );
            }
            case "rtcStopShare": {
              lastKnownRtcState = null;
              const e = globalThis.__snaglyBatchStage;
              if (e) {
                e.aborted = !0;
                const t = e.tempKeys ? e.tempKeys.splice(0) : [];
                ((globalThis.__snaglyBatchStage = null),
                  t.length &&
                    toOffscreen({
                      type: "off:deleteVault",
                      keys: [],
                      tempKeys: t,
                      jobIds: [],
                    }).catch(() => {}));
              }
              const t = await chrome.runtime
                .getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })
                .catch(() => []);
              return (
                t &&
                  t.length &&
                  (await toOffscreen({ type: "off:rtcStopAll" }).catch(
                    () => {},
                  )),
                a({ ok: !0 })
              );
            }
          }
          return a(!1);
        }
        if (fromOff(t))
          switch (e.type) {
            case "rtc:state":
              return (
                (lastKnownRtcState =
                  e.state && e.state.active ? e.state : null),
                a(!0)
              );
            case "progress":
              return (
                !okId(e.id) ||
                  singleCancelledIds.has(e.id) ||
                  singlePausedIds.has(e.id) ||
                  (await mutate((t) => {
                    const a = t[e.id];
                    if (a && "running" === a.status) {
                      e.resetOffset &&
                        ((a.resumeBaselineBytes = 0),
                        (a.resumeBaselineDone = 0),
                        (a.resumeBaselineTotal = 0));
                      const t =
                        a.req &&
                        ("hls" === a.req.kind || "dash" === a.req.kind);
                      let r;
                      if (e.resetOffset) r = num(e.total);
                      else if (e.allowUnknownTotal && 0 === num(e.total)) r = 0;
                      else if (!e.burningSubs || num(e.total) > 0) {
                        const i = num(e.total),
                          s = num(a.total);
                        r =
                          !t && s > 1024 && i > 0 && i <= 100
                            ? s
                            : Math.max(i, s, num(a.resumeBaselineTotal));
                      } else r = num(a.total);
                      const i = e.resetOffset
                          ? num(e.done)
                          : Math.max(
                              num(e.done),
                              num(a.done),
                              num(a.resumeBaselineDone),
                            ),
                        s = num(e.speed),
                        o = e.resetOffset
                          ? num(e.bytes)
                          : Math.max(
                              num(e.bytes),
                              num(a.bytes),
                              num(a.resumeBaselineBytes),
                            );
                      !t && r > 0 && r < i && (r = i);
                      const n =
                          r > i && i > 0 && o > 0 ? Math.round((o / i) * r) : 0,
                        l = num(e.totalBytes),
                        c = t
                          ? i >= 3 && n
                            ? n
                            : a.req?.size || n
                          : !e.allowUnknownTotal || num(e.total) > 0
                            ? Math.max(l || r || a.req?.size || n || 0, o)
                            : 0,
                        d =
                          s > 0 && c > o
                            ? Math.max(1, Math.round((c - o) / s))
                            : 0;
                      Object.assign(a, {
                        done: i,
                        total: r,
                        bytes: o,
                        totalBytes: c,
                        speed: s,
                        etaSec: d,
                        conc: num(e.conc) || a.conc,
                        ...(null != e.liveSec
                          ? { liveSec: num(e.liveSec) }
                          : {}),
                        ...(e.burningSubs ? { burningSubs: !0 } : {}),
                        ...(e.processingLocal ? { processingLocal: !0 } : {}),
                      });
                    }
                  })),
                a(!0)
              );
            case "jobDone":
              if (okId(e.id)) {
                const t =
                    ((await chrome.storage.local.get("jobs")).jobs || {})[
                      e.id
                    ] || {},
                  a = t.name || "",
                  r = t.req && "sub" === t.req.kind,
                  i = e.ext
                    ? SavePrefs.sanitizeMediaExt(e.ext, r ? "srt" : "mp4")
                    : r
                      ? "srt"
                      : "mp4",
                  s = a
                    ? cleanFileName(a.replace(/\.[^.]+$/, "") + "." + i, i)
                    : "";
                await finish(e.id, "done", {
                  ...(s ? { name: s } : {}),
                  bytes: num(e.bytes),
                  etaSec: 0,
                  resumeBaselineBytes: 0,
                  resumeBaselineDone: 0,
                  resumeBaselineTotal: 0,
                  saved:
                    "vault" === e.mode
                      ? "vault"
                      : "downloads" === e.mode || "both" === e.mode
                        ? e.mode
                        : "file",
                  vaultKey: e.vaultKey || null,
                  audioVaultKey: e.audioVaultKey || null,
                  verifyStatus: e.verifyStatus || "",
                  verifyNote: e.verifyNote || "",
                  sha256: e.sha256 || "",
                  manifestJson: e.manifestJson || "",
                });
              }
              return a(!0);
            case "off:jobSplitPart":
              if (e.vault && e.vaultKey) {
                const t = (await chrome.storage.local.get("jobs")).jobs || {},
                  a = (okId(e.parentId) && t[e.parentId]) || {},
                  r = Math.max(1, Math.min(99, Number(e.partIdx) || 1)),
                  i =
                    "j" +
                    String(Date.now()).slice(-11) +
                    String(r).padStart(2, "0"),
                  s = SavePrefs.sanitizeMediaExt(e.ext || "mp4", "mp4"),
                  o = cleanFileName(e.filename || "Part_" + r + "." + s, s),
                  n = [
                    ...new Set([
                      ...(Array.isArray(a.tags) ? a.tags : []),
                      "30s Clip",
                    ]),
                  ].slice(0, 10);
                await mutate((t) => {
                  t[i] = {
                    id: i,
                    title: o.replace(/\.[^.]+$/, ""),
                    name: o,
                    label: e.label || "30s",
                    status: "done",
                    bytes: num(e.bytes),
                    totalBytes: num(e.bytes),
                    created: Date.now() + r,
                    finished: Date.now() + r,
                    folder: a.folder || "General",
                    tags: n,
                    thumb: a.thumb || "",
                    src: a.src || "",
                    catMeta: a.catMeta || null,
                    channel: a.channel || "",
                    vaultKey: e.vaultKey,
                    useVault: !0,
                    saved: "vault",
                    webOnly: !!a.webOnly,
                    isTemp: !!a.isTemp,
                    tempHours: a.tempHours || 0,
                    tempExpiresAt: a.tempExpiresAt || 0,
                    verifyStatus: "verified",
                    verifyNote: "",
                    req: {
                      ext: s,
                      kind: "local",
                      cropRatio: a.cropRatio || "original",
                    },
                  };
                });
              }
              return a(!0);
            case "jobPaused":
              if (okId(e.id)) {
                if (singleCancelledIds.has(e.id))
                  return (
                    await finish(e.id, "cancelled", { manual: !0 }),
                    a(!0)
                  );
                const t = e.partialSaved
                  ? "Paused, saved partial video to watch. Select Resume to continue."
                  : "Paused, select Resume to continue.";
                await finish(e.id, "paused", {
                  error: t,
                  pausedAt: Date.now(),
                  speed: 0,
                  etaSec: 0,
                  ...(num(e.bytes) > 0
                    ? { bytes: Math.max(num(e.bytes), 0) }
                    : {}),
                });
              }
              return a(!0);
            case "jobCancelled":
              return (
                okId(e.id) && (await finish(e.id, "cancelled", { manual: !0 })),
                a(!0)
              );
            case "jobFailed":
              if (okId(e.id)) {
                if (singleCancelledIds.has(e.id))
                  return (
                    await finish(e.id, "cancelled", { manual: !0 }),
                    a(!0)
                  );
                if (
                  401 === e.httpStatus ||
                  403 === e.httpStatus ||
                  404 === e.httpStatus ||
                  410 === e.httpStatus
                ) {
                  const t = ((await chrome.storage.local.get("jobs")).jobs ||
                    {})[e.id];
                  if (
                    t &&
                    !t.recoveryAttempted &&
                    t.req &&
                    "sub" !== t.req.kind
                  ) {
                    if (await recoverExpiredJob(t).catch(() => !1))
                      return a(!0);
                  }
                }
                const t = e.resumable ? "paused" : "failed";
                await finish(e.id, t, {
                  error: String(e.error || "").slice(0, 200),
                  httpStatus: +e.httpStatus || 0,
                  pausedAt: Date.now(),
                });
              }
              return a(!0);
            case "saveBlob":
              if ("string" == typeof e.url && e.url.startsWith("blob:")) {
                let t = e.filename || "video.mp4",
                  a = null;
                if (okId(e.jobId)) {
                  const r = ((await chrome.storage.local.get("jobs")).jobs ||
                    {})[e.jobId];
                  if ((r && (a = r.catMeta || null), r && r.name)) {
                    const a = (
                        /\.[a-z0-9]{2,5}$/i.exec(e.filename || "")?.[0] ||
                        ".mp4"
                      )
                        .replace(".", "")
                        .toLowerCase(),
                      i = /^(srt|vtt|ass|ssa|ttml)$/i.test(a)
                        ? a
                        : SavePrefs.sanitizeMediaExt(a, "mp4"),
                      s = cleanName(r.name).replace(/\.[^.]+$/, "");
                    !(
                      /\.evidence\.json$/i.test(e.filename || "") ||
                      / \(audio\)\.[^.]+$/i.test(e.filename || "") ||
                      / \(partial\)\.[^.]+$/i.test(e.filename || "") ||
                      / \[Part \d+ of \d+\]\.[^.]+$/i.test(e.filename || "")
                    ) &&
                      s &&
                      (t = s + "." + i);
                  }
                }
                const r = (/\.[a-z0-9]{2,5}$/i.exec(t || "")?.[0] || "")
                    .replace(".", "")
                    .toLowerCase(),
                  i =
                    "json" === r ||
                    "srt" === r ||
                    "vtt" === r ||
                    "ass" === r ||
                    "zip" === r
                      ? r
                      : "mp4",
                  s = SavePrefs.cleanFileKeepExt(t, i),
                  o = "string" == typeof e.tempKey ? e.tempKey : "",
                  n = (t) => {
                    const a = setTimeout(() => {
                      (null != t && blobTempCleanups.delete(t),
                        toOffscreen({
                          type: "off:cleanupTempBlob",
                          tempKeys: o ? [o] : [],
                          blobUrl: e.url,
                        }).catch(() => {}));
                    }, 144e5);
                    null != t &&
                      blobTempCleanups.set(t, {
                        tempKey: o,
                        blobUrl: e.url,
                        fallbackTimer: a,
                      });
                  };
                SavePrefs.target(s, e.site || "", a)
                  .then((t) => {
                    const a = (t && t.filename) || s;
                    return (
                      pendingBlobFilenames.set(e.url, a),
                      setTimeout(() => pendingBlobFilenames.delete(e.url), 6e4),
                      chrome.downloads.download({
                        url: e.url,
                        ...t,
                        conflictAction: "uniquify",
                      })
                    );
                  })
                  .then((e) => n(e))
                  .catch(
                    () => (
                      pendingBlobFilenames.set(e.url, s),
                      setTimeout(() => pendingBlobFilenames.delete(e.url), 6e4),
                      chrome.downloads
                        .download({
                          url: e.url,
                          filename: s,
                          conflictAction: "uniquify",
                        })
                        .then((e) => n(e))
                        .catch(() => {
                          n(null);
                        })
                    ),
                  );
              }
              return a(!0);
          }
        a(!1);
      })(),
      !0
    );
});
const mainPrerollHookLastInject = new Map();
function snaglyMainWorldPrerollHook() {
  try {
    if (window.__snaglyPrerollNetHook) return;
    window.__snaglyPrerollNetHook = !0;
    const e = 6e5,
      t = new Set(),
      a =
        /\.(mp4|m4v|webm|mov|m4s|ts|cmfv|cmfa|aac|mp3|ogg|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|css|wasm)(\?|#|$)/i,
      r =
        /(?:^|[\/._-])(vast|vmap|preroll|midroll|postroll|doubleclick|googlesyndication|googleadservices|imasdk|adserver|adserve|adtag|adunit|ad_?url|exoclick|juicyads|trafficjunky|popads|sponsor|commercial|companion)(?:[\/._-]|$)/i,
      i =
        /(?:preroll|midroll|postroll|vast|vmap|doubleclick|ad_?(?:url|tag|src|file|video|media|unit|slot|break|pod)|ads?|sponsor|companion|preview|thumb|thumbnail|poster|teaser|trailer)["']?\s*[:=]\s*["']?$/i,
      s = /<(?:VAST|VMAP)(?:[\s>]|$)/i,
      o =
        /(?:https?:)?\/\/[^\s"'<>\\()]+?\.(?:mp4|m3u8|mpd)(?![a-z0-9])(?:\?[^\s"'<>\\()]*)?/gi,
      n =
        /["']((?:\/|\.\/)[^"'\s<>\\()]+?\.(?:mp4|m3u8|mpd)(?:\?[^"'\s<>\\()]*)?)["']/gi,
      l = (e) =>
        String(e || "")
          .replace(/\\u0026/gi, "&")
          .replace(/\\u002F/gi, "/")
          .replace(/\\x2F/gi, "/")
          .replace(/\\\//g, "/")
          .replace(/&amp;/g, "&"),
      c = (e) => {
        try {
          return e
            .replace(/<Ad\b[\s\S]*?<\/Ad>/gi, " ")
            .replace(/<vmap:AdBreak\b[\s\S]*?<\/vmap:AdBreak>/gi, " ")
            .replace(/<AdBreak\b[\s\S]*?<\/AdBreak>/gi, " ");
        } catch {
          return e;
        }
      },
      d = (a, d) => {
        const u = [];
        try {
          if (!a || "string" != typeof a || a.length > e) return u;
          if (d && r.test(String(d))) return u;
          const m = a.slice(0, 1200);
          if (s.test(m) && !/<vmap:/i.test(m)) return u;
          if (!/\.(?:mp4|m3u8|mpd)/i.test(a)) return u;
          const h = l(c(a));
          if (
            /<VAST[\s>]/i.test(h.slice(0, 1200)) &&
            !/<vmap:/i.test(h.slice(0, 1200))
          )
            return u;
          const f = (e, a, s) => {
            try {
              if (!e || /^(?:data|blob|javascript):/i.test(e)) return;
              const o = s.slice(Math.max(0, a - 80), a);
              if (i.test(o)) return;
              if (
                /"(?:preroll|midroll|postroll|vast|vmap|ad_?(?:url|tag|break|pod)|ads)"\s*:\s*(?:\{\s*[^}]{0,60})?["']?$/i.test(
                  o,
                )
              )
                return;
              const n = s.slice(
                Math.max(0, a - 140),
                Math.min(s.length, a + e.length + 140),
              );
              if (
                /<(?:Ad|InLine|Wrapper|VAST|AdParameters|TrackingEvents)\b/i.test(
                  n,
                )
              )
                return;
              const l = e.startsWith("//") ? location.protocol + e : e,
                c = new URL(l, location.href).href;
              if (!/^https?:$/i.test(new URL(c).protocol)) return;
              if (r.test(c)) return;
              const d = c.split("#")[0];
              if (t.has(d)) return;
              (t.add(d), t.size > 250 && t.delete(t.keys().next().value));
              const m =
                /(?:label|quality|res|height)["']?\s*[:=]\s*["']?([^"',}\]]{1,20})/i.exec(
                  n,
                );
              u.push({ url: c, hintLabel: m ? m[1] : "" });
            } catch {}
          };
          for (const e of h.matchAll(o)) f(e[0], e.index, h);
          for (const e of h.matchAll(n)) f(e[1], e.index, h);
        } catch {}
        return u;
      },
      u = async (e) => {
        try {
          const t = e.clone().body.getReader(),
            a = await t.read();
          if (
            !a.value ||
            !/^\s*#EXTM3U/i.test(
              new TextDecoder().decode(a.value.subarray(0, 64)),
            )
          ) {
            try {
              t.cancel();
            } catch {}
            return "";
          }
          const r = [a.value];
          let i = a.value.length;
          for (; i < 3e5;) {
            const e = await t.read();
            if (e.done) break;
            (r.push(e.value), (i += e.value.length));
          }
          try {
            t.cancel();
          } catch {}
          return await new Blob(r).text();
        } catch {
          return "";
        }
      },
      m = (e, t) => {
        try {
          if (
            !e ||
            "string" != typeof e ||
            !/^\s*#EXTM3U/i.test(e.slice(0, 64))
          )
            return;
          if (
            !/#EXT-X-(?:STREAM-INF|TARGETDURATION|MEDIA-SEQUENCE|MEDIA:)/i.test(
              e.slice(0, 8e3),
            )
          )
            return;
          const a = new URL(t, location.href).href;
          if (!/^https?:/i.test(a) || r.test(a)) return;
          let i = "";
          try {
            i = new URL(a).pathname.toLowerCase();
          } catch {}
          if (i.endsWith(".m3u8")) return;
          window.postMessage(
            {
              __snaglyEarlyMedia: !0,
              urls: [{ url: a, hintLabel: "", forceKind: "hls" }],
              pageUrl: location.href,
            },
            "*",
          );
        } catch {}
      },
      h = (e, t) => {
        try {
          if (!e || "string" != typeof e) return;
          const a = String(t || "");
          if (
            !/player\.vimeo\.com\/video\/\d+(?:\/[a-z0-9]+)?\/config/i.test(
              a,
            ) &&
            !/(^|\.)vimeo\.com$/i.test(location.hostname)
          )
            return;
          const r = e.trim();
          if (!r || "{" !== r[0]) return;
          const i = JSON.parse(r);
          i &&
            (i.request?.files || i.files || i.config_url) &&
            window.postMessage(
              {
                __snaglyVimeoConfig: !0,
                config: i,
                reqUrl: a,
                pageUrl: location.href,
              },
              "*",
            );
        } catch {}
      },
      f = (e, t) => {
        try {
          const a = d(e, t);
          (a.length &&
            window.postMessage(
              { __snaglyEarlyMedia: !0, urls: a, pageUrl: location.href },
              "*",
            ),
            h(e, t));
        } catch {}
      };
    if ("function" == typeof window.fetch) {
      const t = window.fetch;
      window.fetch = function (...i) {
        const s = t.apply(this, i);
        try {
          const t = "string" == typeof i[0] ? i[0] : (i[0] && i[0].url) || "";
          a.test(String(t)) ||
            r.test(String(t)) ||
            s
              .then((a) => {
                try {
                  if (!a || !a.ok || "function" != typeof a.clone) return;
                  const r = (
                    (a.headers && a.headers.get("content-type")) ||
                    ""
                  ).toLowerCase();
                  if (
                    (r &&
                      /(octet-stream|binary)/i.test(r) &&
                      Number(
                        (a.headers && a.headers.get("content-length")) || 0,
                      ) <= 15e5 &&
                      u(a)
                        .then((e) => {
                          e && m(e, t);
                        })
                        .catch(() => {}),
                    r &&
                      !/(json|xml|javascript|text|x-www-form-urlencoded)/i.test(
                        r,
                      ))
                  )
                    return;
                  if (
                    Number(
                      (a.headers && a.headers.get("content-length")) || 0,
                    ) > e
                  )
                    return;
                  a.clone()
                    .text()
                    .then((e) => {
                      (f(e, t), m(e, t));
                    })
                    .catch(() => {});
                } catch {}
              })
              .catch(() => {});
        } catch {}
        return s;
      };
    }
    if (window.XMLHttpRequest && window.XMLHttpRequest.prototype) {
      const e = window.XMLHttpRequest.prototype.open,
        t = window.XMLHttpRequest.prototype.send;
      ((window.XMLHttpRequest.prototype.open = function (t, a) {
        try {
          this.__snaglyReqUrl = "string" == typeof a ? a : String(a || "");
        } catch {}
        return e.apply(this, arguments);
      }),
        (window.XMLHttpRequest.prototype.send = function () {
          try {
            const e = this,
              t = e.__snaglyReqUrl || "";
            a.test(t) ||
              r.test(t) ||
              e.addEventListener(
                "loadend",
                function () {
                  try {
                    if (e.status < 200 || e.status >= 300) return;
                    const a = (
                      e.getResponseHeader &&
                      (e.getResponseHeader("content-type") || "")
                    ).toLowerCase();
                    if (
                      a &&
                      /(octet-stream|binary)/i.test(a) &&
                      (!e.responseType || "text" === e.responseType)
                    ) {
                      const a = e.responseText || "";
                      a.length <= 3e5 && m(a, t);
                    }
                    if (
                      a &&
                      !/(json|xml|javascript|text|x-www-form-urlencoded)/i.test(
                        a,
                      )
                    )
                      return;
                    let r = "";
                    (e.responseType && "text" !== e.responseType
                      ? "document" === e.responseType &&
                        e.responseXML &&
                        e.responseXML.documentElement
                        ? (r = e.responseXML.documentElement.outerHTML || "")
                        : "json" === e.responseType &&
                          e.response &&
                          "object" == typeof e.response &&
                          (r = JSON.stringify(e.response))
                      : (r = e.responseText || ""),
                      r && (f(r, t), m(r, t)));
                  } catch {}
                },
                { once: !0 },
              );
          } catch {}
          return t.apply(this, arguments);
        }));
    }
  } catch {}
}
function ensureMainPrerollHook(e) {
  try {
    if (!Number.isInteger(e) || e < 0) return;
    const t = Date.now();
    if (t - (mainPrerollHookLastInject.get(e) || 0) < 1e3) return;
    (mainPrerollHookLastInject.set(e, t),
      mainPrerollHookLastInject.size > 120 &&
        mainPrerollHookLastInject.delete(
          mainPrerollHookLastInject.keys().next().value,
        ),
      getTab(e)
        .then((t) => {
          t &&
            isWeb(t.url) &&
            (BlockedSites.evaluate({ tabUrl: t.url }).blocked ||
              chrome.scripting
                .executeScript({
                  target: { tabId: e, allFrames: !0 },
                  world: "MAIN",
                  injectImmediately: !0,
                  func: snaglyMainWorldPrerollHook,
                })
                .catch(() => {}));
        })
        .catch(() => {}));
  } catch {}
}
function snaglyVimeoMainHook() {
  try {
    if (window.__snaglyVimeoMainHooked || window.__mvdVimeoC3) return;
    window.__snaglyVimeoMainHooked = !0;
    const e = new Set(),
      t =
        /(?:player\.vimeo\.com\/video\/\d+(?:\/[a-z0-9_-]+)?\/config|vimeo\.com\/(?:video\/\d+(?:\/[a-z0-9_-]+)?\/config|api\/v2\/video\/\d+|.*clip_page_config)|api\.vimeo\.com\/videos\/\d+)/i,
      a = (e) =>
        String(e || "")
          .replace(/\\u0026/gi, "&")
          .replace(/\\u002F/gi, "/")
          .replace(/\\x2F/gi, "/")
          .replace(/\\u003A/gi, ":")
          .replace(/\\u003F/gi, "?")
          .replace(/\\u003D/gi, "=")
          .replace(/\\\//g, "/")
          .replace(/&amp;/g, "&"),
      r = (e) => {
        if (typeof e != "string" || !e) return "";
        const t =
          /\/videos?\/(\d{5,14})(?:[/?#]|$)/i.exec(e) ||
          /[?&](?:clip_id|video_id)=(\d{5,14})/i.exec(e) ||
          /^https?:\/\/(?:www\.)?vimeo\.com\/(?:[^/]+\/review\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/|(?:album|showcase)\/\d+\/video\/|manage\/videos\/|video\/|event\/|ondemand\/[^/]+\/)?(\d{5,14})(?:[/?#]|$)/i.exec(
            e,
          );
        return t ? t[1] || t[2] || "" : "";
      },
      i = (t, a) => {
        try {
          if (!t || "object" != typeof t) return;
          const i =
              (t.video && t.video.id) ||
              (t.clip && t.clip.id) ||
              r(a || t.config_url || ""),
            s =
              t.request && t.request.files
                ? JSON.stringify(t.request.files).length
                : 0,
            o = String(i) + "|" + String(a || t.config_url || "") + "|" + s;
          if (e.has(o)) return;
          (e.add(o),
            e.size > 40 && e.delete(e.keys().next().value),
            window.postMessage(
              {
                __snaglyVimeoConfig: !0,
                config: t,
                reqUrl: a || "",
                pageUrl: location.href,
              },
              "*",
            ));
        } catch {}
      },
      s = (e, t = 0) => {
        if (!e || "object" != typeof e || t > 5) return null;
        if (e.clip && e.player && "object" == typeof e.player) {
          const a = s(e.player, t + 1) || e.player;
          return Object.assign({}, a, {
            video: Object.assign({}, e.clip, a.video || {}),
            config_url:
              a.config_url || e.player.config_url || e.config_url || "",
          });
        }
        return (e.request && e.request.files) ||
          (e.files && (e.files.progressive || e.files.hls)) ||
          (e.video &&
            (e.video.files ||
              /^https?:\/\//i.test(String(e.config_url || "")))) ||
          (e.config_url && /vimeo\.com/i.test(String(e.config_url)))
          ? e
          : s(e.clip_page_config, t + 1) ||
              s(e.playerConfig, t + 1) ||
              s(e.player, t + 1) ||
              s(e.v, t + 1) ||
              s(e.props && e.props.pageProps, t + 1) ||
              null;
      },
      o = () => {
        let e = !1;
        try {
          const t = [
            window.playerConfig,
            window.vimeo && window.vimeo.clip_page_config,
            window.vimeo,
            window.VIMEO_CONFIG,
            window.__VIMEO_CONFIG__,
            window.vimeo_config,
            window.__INITIAL_STATE__,
            window._vimeoConfig,
            window.__NEXT_DATA__,
          ];
          for (const a of t) {
            const t = s(a);
            t && (i(t, t.config_url || location.href), (e = !0));
          }
          for (const t of document.querySelectorAll(
            "[data-config-url],[data-vimeo-config-url],[data-player-config]",
          )) {
            const a =
              t.getAttribute("data-config-url") ||
              t.getAttribute("data-vimeo-config-url") ||
              "";
            if (a && /vimeo\.com/i.test(a)) {
              const s =
                t.getAttribute("data-vimeo-id") || r(a) || r(location.href);
              (i({ video: s ? { id: s } : void 0, config_url: a }, a),
                (e = !0));
            }
            const o = t.getAttribute("data-player-config");
            if (o && o.trim().startsWith("{"))
              try {
                const t = s(JSON.parse(o));
                t && (i(t, t.config_url || location.href), (e = !0));
              } catch {}
          }
          const o = document.getElementById("__NEXT_DATA__");
          if (o && o.textContent)
            try {
              const t = s(JSON.parse(o.textContent));
              t && (i(t, t.config_url || location.href), (e = !0));
            } catch {}
          for (const t of document.querySelectorAll("script:not([src])")) {
            const s = t.textContent || "";
            if (
              s.length < 40 ||
              s.length > 5e5 ||
              !/player\.vimeo\.com|clip_page_config|playerConfig|config_url/i.test(
                s,
              )
            )
              continue;
            const o = a(s);
            for (const t of o.matchAll(
              /https?:\/\/player\.vimeo\.com\/video\/(\d{5,14})(?:\/[a-z0-9_-]+)?\/config(?:\?[^"'\s<>\\()]*)?/gi,
            ))
              (i({ video: { id: t[1] }, config_url: t[0] }, t[0]), (e = !0));
            for (const t of o.matchAll(
              /"config_url"\s*:\s*"(https?:\/\/[^"]+)"/gi,
            )) {
              const a = r(t[1]) || r(location.href);
              (i({ video: a ? { id: a } : void 0, config_url: t[1] }, t[1]),
                (e = !0));
            }
          }
        } catch {}
        return e;
      };
    if ("function" == typeof window.fetch) {
      const e = window.fetch;
      window.fetch = function (...a) {
        const r = e.apply(this, a);
        try {
          const e = "string" == typeof a[0] ? a[0] : (a[0] && a[0].url) || "";
          t.test(e) &&
            r
              .then((t) => {
                t &&
                  t.ok &&
                  "function" == typeof t.clone &&
                  t
                    .clone()
                    .json()
                    .then((t) => {
                      const a = s(t);
                      a && i(a, e);
                    })
                    .catch(() => {});
              })
              .catch(() => {});
        } catch {}
        return r;
      };
    }
    if (
      window.Response &&
      window.Response.prototype &&
      window.Response.prototype.json
    ) {
      const e = Response.prototype.json;
      Response.prototype.json = function () {
        const t = e.apply(this, arguments);
        try {
          t.then((e) => {
            if (!e || "object" != typeof e || Array.isArray(e)) return;
            const t = s(e);
            t && i(t, this.url || t.config_url || "");
          }).catch(() => {});
        } catch {}
        return t;
      };
    }
    const n = JSON.parse;
    JSON.parse = function () {
      const e = n.apply(this, arguments);
      try {
        if (
          e &&
          "object" == typeof e &&
          !Array.isArray(e) &&
          (e.video ||
            e.request ||
            e.player ||
            e.clip_page_config ||
            e.playerConfig ||
            e.config_url)
        ) {
          const t = s(e);
          t && i(t, t.config_url || "");
        }
      } catch {}
      return e;
    };
    if (window.XMLHttpRequest && window.XMLHttpRequest.prototype) {
      const e = window.XMLHttpRequest.prototype.open,
        a = window.XMLHttpRequest.prototype.send;
      ((window.XMLHttpRequest.prototype.open = function (t, a) {
        try {
          this.__snaglyVimUrl = "string" == typeof a ? a : String(a || "");
        } catch {}
        return e.apply(this, arguments);
      }),
        (window.XMLHttpRequest.prototype.send = function () {
          try {
            const e = this,
              a = e.__snaglyVimUrl || "";
            (t.test(a) || "json" === e.responseType) &&
              e.addEventListener(
                "loadend",
                () => {
                  try {
                    if (e.status < 200 || e.status >= 300) return;
                    const t =
                        "json" === e.responseType
                          ? e.response
                          : n(e.responseText || "null"),
                      r = s(t);
                    r && i(r, a);
                  } catch {}
                },
                { once: !0 },
              );
          } catch {}
          return a.apply(this, arguments);
        }));
    }
    for (const e of ["pushState", "replaceState"])
      try {
        const t = history[e];
        "function" == typeof t &&
          (history[e] = function () {
            const e = t.apply(this, arguments);
            return (setTimeout(o, 120), e);
          });
      } catch {}
    (window.addEventListener("popstate", () => setTimeout(o, 120)),
      window.addEventListener("message", (t) => {
        try {
          t.source === window &&
            t.data &&
            !0 === t.data.__snaglyVimeoRescan &&
            (e.clear(), o());
        } catch {}
      }),
      o() || (setTimeout(o, 450), setTimeout(o, 1500), setTimeout(o, 3500)));
  } catch {}
}
function snaglyVimeoIsolatedBridge() {
  try {
    if (window.__snaglyVimeoBridgeAttached || window.__snaglyVimeoStaticBridge)
      return;
    ((window.__snaglyVimeoBridgeAttached = !0),
      window.addEventListener("message", (e) => {
        try {
          if (
            e.source !== window ||
            !e.data ||
            !0 !== e.data.__snaglyVimeoConfig
          )
            return;
          chrome.runtime.sendMessage(
            {
              type: "snagly:vimeoConfig",
              config: e.data.config,
              reqUrl: e.data.reqUrl || "",
              pageUrl: e.data.pageUrl || location.href,
            },
            () => {
              chrome.runtime.lastError;
            },
          );
        } catch {}
      }),
      chrome.runtime.onMessage.addListener((e) => {
        e &&
          "snagly:vimeoRescan" === e.type &&
          window.postMessage({ __snaglyVimeoRescan: !0 }, "*");
      }));
  } catch {}
}
globalThis.__csEnsureMainPrerollHook = ensureMainPrerollHook;
const vimeoHookLastInject = new Map();
function vimeoRescan(e) {
  try {
    Number.isInteger(e) &&
      e >= 0 &&
      chrome.tabs
        .sendMessage(e, { type: "snagly:vimeoRescan" })
        .catch(() => {});
  } catch {}
}
function ensureVimeoHooks(e, t = 0) {
  try {
    if (!Number.isInteger(e) || e < 0 || "undefined" == typeof VimeoFix) return;
    const a = e + "|" + (Number.isInteger(t) ? t : 0),
      r = Date.now();
    if (r - (vimeoHookLastInject.get(a) || 0) < 1e3) return;
    (vimeoHookLastInject.set(a, r),
      vimeoHookLastInject.size > 120 &&
        vimeoHookLastInject.delete(vimeoHookLastInject.keys().next().value),
      getTab(e)
        .then((a) => {
          if (!a || !isWeb(a.url)) return;
          if (BlockedSites.evaluate({ tabUrl: a.url }).blocked) return;
          const r =
            Number.isInteger(t) && t > 0
              ? { tabId: e, frameIds: [t] }
              : { tabId: e, allFrames: !0 };
          (chrome.scripting
            .executeScript({
              target: r,
              world: "MAIN",
              injectImmediately: !0,
              func: snaglyVimeoMainHook,
            })
            .catch(() => {}),
            chrome.scripting
              .executeScript({
                target: r,
                injectImmediately: !0,
                func: snaglyVimeoIsolatedBridge,
              })
              .catch(() => {}));
        })
        .catch(() => {}));
  } catch {}
}
async function handleVimeoConfigMessage(e, t, a) {
  try {
    if ("undefined" == typeof VimeoFix || !a || !a.config) return;
    const r = await getTab(e);
    if (!r || !isWeb(r.url)) return;
    if (
      BlockedSites.evaluate({ tabUrl: r.url, docUrl: a.pageUrl || "" }).blocked
    )
      return;
    const i =
      "string" == typeof a.pageUrl && isWeb(a.pageUrl) ? a.pageUrl : r.url;
    let s = VimeoFix.parseConfig(a.config, a.reqUrl || i);
    if (
      s &&
      !s.progressive.length &&
      !s.hls.length &&
      !s.drm &&
      (s.configUrl || s.id)
    ) {
      const e = await VimeoFix.fetchConfig(
        {
          configUrl: s.configUrl || "",
          embedUrl: s.id
            ? "https://player.vimeo.com/video/" +
              s.id +
              (s.hash ? "?h=" + encodeURIComponent(s.hash) : "")
            : i,
          id: s.id || "",
          hash: s.hash || "",
        },
        r.url,
        (e, t) =>
          setProbeReferer(
            e,
            t,
            e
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
          ),
      ).catch(() => null);
      e && e.parsed && (s = e.parsed);
    }
    if (!s || (!s.progressive.length && !s.hls.length && !s.drm)) return;
    const o = (() => {
        try {
          return new URL(i).origin;
        } catch {
          return "";
        }
      })(),
      n = o ? { origin: o, referer: i } : null;
    await serial(async () => {
      const t = vimKey(e),
        a = (await chrome.storage.session.get(t))[t] || [],
        r = s.id || s.configUrl || i,
        o = {
          id: s.id || "",
          recKey: r,
          title: s.title || "",
          dur: s.dur || 0,
          thumb: s.thumb || "",
          drm: !!s.drm,
          progressive: s.progressive,
          hls: s.hls,
          subs: s.subs,
          pageUrl: i,
          reqHeaders: n,
          t: Date.now(),
        },
        l = a.findIndex(
          (e) => (e.recKey && e.recKey === r) || (s.id && e.id === s.id),
        );
      (l >= 0 ? (a[l] = o) : (a.push(o), a.length > 15 && a.shift()),
        await chrome.storage.session.set({ [t]: a }));
    });
    const l = Date.now();
    for (const a of s.progressive)
      await addVideo(
        e,
        {
          url: a.url,
          kind: "file",
          ext: "mp4",
          audio: !1,
          size: a.size || 0,
          dur: s.dur || 0,
          w: a.w || 0,
          h: a.h || 0,
          hintLabel: a.label || (a.h ? a.h + "p" : ""),
          thumb: s.thumb || "",
          title: s.title || "",
          vimeoId: s.id || "",
          frameId: t,
          reqHeaders: n,
          docUrl: i,
          fromDom: !0,
          fromCluster: !0,
          fromEarlyConfig: !0,
          t: l,
        },
        i,
      );
    for (const a of s.hls)
      await addVideo(
        e,
        {
          url: a.url,
          kind: "hls",
          ext: "mp4",
          audio: !1,
          size: 0,
          dur: s.dur || 0,
          w: 0,
          h: 0,
          hintLabel: "",
          thumb: s.thumb || "",
          title: s.title || "",
          drm: !(!a.drm && !s.drm),
          vimeoId: s.id || "",
          frameId: t,
          reqHeaders: n,
          docUrl: i,
          fromDom: !0,
          fromCluster: !0,
          fromEarlyConfig: !0,
          t: l,
        },
        i,
      );
    for (const a of s.subs)
      await addSubtitle(
        e,
        {
          url: a.url,
          format: a.format || "srt",
          lang: a.lang || "",
          name: a.name || "",
          frameId: t,
          reqHeaders: n,
          docUrl: i,
          t: l,
        },
        i,
      );
  } catch {}
}
chrome.webRequest.onBeforeRequest.addListener(
  (e) => {
    try {
      if (
        !e ||
        e.tabId < 0 ||
        (e.initiator && e.initiator.startsWith("chrome-extension://"))
      )
        return;
      if (
        !gateReadyResolved ||
        !tabOriginCache.has(e.tabId) ||
        !isOriginAllowedForTabSync(e.tabId, null)
      )
        return;
      (/(?:^|[/?&._-])(vast|vmap|preroll|imasdk|doubleclick|adtag|ad_?unit)(?:[/?&._=-]|$)/i.test(
        e.url || "",
      ) && syncTabAdSession(e.tabId, !0, "vast_req"),
        "undefined" != typeof VimeoFix &&
          /(?:player\.vimeo\.com\/video\/\d+|vimeo\.com\/(?:video\/\d+|api\/|.*clip_id=))/i.test(
            e.url || "",
          ) &&
          ensureVimeoHooks(e.tabId, e.frameId || 0));
    } catch {}
  },
  { urls: ["<all_urls>"], types: ["xmlhttprequest", "other", "sub_frame"] },
);
const overlayQuickCache = new Map(),
  overlayMasterCache = new Map(),
  overlayKvsCache = new Map();
function overlayNormTabUrl(e) {
  return String(e || "").split("#")[0];
}
function overlayFmtSize(e) {
  if (!(e = Number(e) || 0)) return "";
  const t = e / 1048576;
  return t >= 1024
    ? (t / 1024).toFixed(2) + " GB"
    : (t < 10 ? t.toFixed(1) : Math.round(t)) + " MB";
}
function overlayFmtResLabel(e, t, a) {
  const r = Number(e) || 0;
  return r >= 2160
    ? "4K (2160p)"
    : r > 0
      ? r + "p"
      : a
        ? "Live capture"
        : "hls" === t
          ? "HLS"
          : "dash" === t
            ? "DASH"
            : "Video";
}
function overlayFilterStream(e, t) {
  return (
    !(!e || !isWeb(e.url)) &&
    !e.inAdBox &&
    ("undefined" == typeof BlockedSites || !BlockedSites.matchUrl(e.url)) &&
    ("undefined" == typeof Detect ||
      (!Detect.isJunk(e.url, t || "") &&
        !Detect.isPreview(e.url, e.hintLabel || ""))) &&
    !(e.audio && !e.igAsset)
  );
}
function overlayValidHints(e, t) {
  const a = [],
    r = new Set();
  for (const i of Array.isArray(t) ? t.slice(0, 12) : []) {
    const t = "string" == typeof i ? i : i && i.url;
    if (
      isWeb(t) &&
      !r.has(t) &&
      ("undefined" == typeof BlockedSites || !BlockedSites.matchUrl(t)) &&
      "undefined" != typeof Detect
    ) {
      if (Detect.isJunk(t, e || "") || Detect.isPreview(t)) continue;
      const s = Detect.classify(t, "");
      if (!s || ("file" === s.kind && s.audio)) continue;
      (r.add(t),
        a.push({
          url: t,
          kind: s.kind,
          ext: s.ext || "mp4",
          hintLabel: (i && i.hintLabel) || "",
          docUrl: e || "",
          fromDom: !0,
        }));
    }
  }
  return a;
}
function overlayQuickDomCheck() {
  const e = [],
    t = new Set(),
    a =
      /(^|[\/._-])(previews?|thumbs?|thumbnails?|hover|teaser|trailers?|promo|intro|outro|sample|mediabook|storyboards?|sprites?|mosaic|poster|animated|loop|gifv?|vthumb|flipbook)([\/._-]|$)/i,
    r =
      "[class*='ad-playing'],[class*='ad-showing'],[class*='is-ad'],[class*='vjs-ad'],[class*='jw-flag-ads'],[data-ad-playing='true'],[class*='ima-'],[class*='vast']",
    i = (r) => {
      const i = ((e) => {
        const t = String(e || "").trim();
        if (!t || /^(data:|blob:|javascript:)/i.test(t)) return null;
        try {
          return new URL(t, location.href).href;
        } catch {
          return null;
        }
      })(r);
      i &&
        /^https?:/i.test(i) &&
        !a.test(i) &&
        !t.has(i) &&
        (t.add(i), e.length < 16 && e.push(i));
    };
  try {
    for (const e of document.querySelectorAll("video")) {
      if (e.closest(r)) continue;
      const t = e.getBoundingClientRect();
      if (!(t.width > 0 && t.height > 0 && t.width < 110 && t.height < 64)) {
        i(e.currentSrc || e.src);
        for (const t of e.querySelectorAll("source"))
          i(t.src || t.getAttribute("src"));
      }
    }
    for (const e of document.querySelectorAll(
      "[data-src],[data-url],[data-file],[data-video],[data-mp4],[data-hls],[data-mpd],[data-hd-src],[data-sd-src],[data-sources],[data-setup]",
    ))
      if (
        !e.closest(r) &&
        !e.closest(
          "a[href], [class*='thumb'], [class*='preview'], [class*='hover'], [class*='related'], [class*='recommend']",
        )
      )
        for (const t of e.attributes || []) {
          if (!/^(src|data-.*)$/i.test(t.name)) continue;
          const e = String(t.value || "")
            .replace(/\\u0026/gi, "&")
            .replace(/\\u002F/gi, "/")
            .replace(/\\\//g, "/")
            .replace(/&amp;/g, "&");
          if (/\.(mp4|m4v|webm|mov|m3u8|mpd)/i.test(e)) {
            for (const t of e.matchAll(
              /(?:https?:)?\/\/[^\s"'<>\\()]+?\.(?:mp4|m4v|webm|mov|m3u8|mpd)(?![a-z0-9])(?:\?[^\s"'<>\\()]*)?/gi,
            ))
              i(t[0].startsWith("//") ? "https:" + t[0] : t[0]);
            i(t.value);
          }
        }
    for (const e of performance.getEntriesByType("resource"))
      /\.(mp4|m4v|webm|mov|m3u8|mpd)(\?|#|$)/i.test(e.name) && i(e.name);
    for (const t of document.querySelectorAll("script:not([src])")) {
      const a = (t.textContent || "")
        .replace(/\\u0026/gi, "&")
        .replace(/\\u002F/gi, "/")
        .replace(/\\x2F/gi, "/")
        .replace(/\\\//g, "/")
        .replace(/&amp;/g, "&");
      if (a && !(a.length > 5e5)) {
        if (/\/get_file\/|video_alt_url|flashvars/i.test(a))
          return { urls: e, hasKvs: !0, hasVimeo: !1 };
        if (
          /player\.vimeo\.com\/video\/\d+|vimeo\.com\/\d+|clip_page_config|window\.playerConfig/i.test(
            a,
          )
        )
          return { urls: e, hasKvs: !1, hasVimeo: !0 };
        if (/\.(mp4|m4v|webm|mov|m3u8|mpd)/i.test(a))
          for (const t of a.matchAll(
            /(?:https?:)?\/\/[^\s"'<>\\()]+?\.(?:mp4|m4v|webm|mov|m3u8|mpd)(?![a-z0-9])(?:\?[^\s"'<>\\()]*)?/gi,
          ))
            if (
              (i(t[0].startsWith("//") ? "https:" + t[0] : t[0]),
              e.length >= 16)
            )
              break;
      }
    }
    const t = !(
      !document.querySelector(
        "iframe[src*='vimeo.com'], iframe[data-src*='vimeo.com'], iframe[data-lazy-src*='vimeo.com'], iframe[data-litespeed-src*='vimeo.com'], iframe[data-orig-src*='vimeo.com'], [data-vimeo-id], [data-config-url*='vimeo'], [data-vimeo-config-url]",
      ) && !/(^|\.)vimeo\.com$/i.test(location.hostname)
    );
    return { urls: e, hasKvs: !1, hasVimeo: t };
  } catch {
    return { urls: e, hasKvs: !1, hasVimeo: !1 };
  }
}
function overlayFullPageProbe() {
  const e = [],
    t = [],
    a = [],
    r = new Set(),
    i = new Set(),
    s = (e) => {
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
    o =
      /(^|[\/._-])(preview|thumb|thumbnail|hover|teaser|trailer|promo|intro|outro|sample|mediabook|storyboard|sprite|mosaic|gif)([\/._-]|$)/i,
    n =
      "[class*='ad-playing'],[class*='ad-showing'],[class*='is-ad'],[class*='vjs-ad'],[class*='jw-flag-ads'],[data-ad-playing='true'],[class*='ima-'],[class*='vast']",
    l =
      "a[href], [class*='thumb'], [class*='preview'], [class*='hover'], [class*='related'], [class*='recommend']",
    c = /(?:2160|1440|1080|720|480|360|240|144|4k|2k|uhd|qhd|fhd|hd|sd)/i;
  let d = "";
  try {
    for (const e of [
      'meta[property="og:image:secure_url"]',
      'meta[property="og:image"]',
      'meta[name="twitter:image"]',
    ]) {
      const t = document.querySelector(e),
        a = t && s(t.getAttribute("content") || "");
      if (a) {
        d = a;
        break;
      }
    }
  } catch {}
  const u = (e, a, i, s, n, l) => {
    if (!e || o.test(e)) return;
    const c = e.split("#")[0];
    r.has(c) ||
      (r.add(c),
      t.push({
        url: e,
        hintLabel: a || "",
        dur: i || 0,
        fromPlayer: !!s,
        fromCluster: !!n,
        thumb: l || "",
      }));
  };
  for (const t of document.querySelectorAll("video")) {
    if (t.closest(n)) continue;
    const a = t.getBoundingClientRect(),
      r = /(^|\.)instagram\.com$/i.test(location.hostname);
    if (
      !!(t.closest(l) || (!r && t.loop && t.muted)) ||
      (a.width > 0 && a.height > 0 && a.width < 120 && a.height < 90)
    )
      continue;
    const i = 0 | t.videoWidth,
      c = 0 | t.videoHeight,
      m = isFinite(t.duration) ? t.duration : 0,
      h = !t.paused && !t.ended && t.readyState > 2,
      f = Math.round(Math.max(0, a.width) * Math.max(0, a.height)),
      p = s(t.currentSrc || t.src || ""),
      g = s(t.poster || t.getAttribute("poster") || "") || d || "";
    p && !o.test(p)
      ? e.push({ src: p, w: i, h: c, dur: m, playing: h, area: f, thumb: g })
      : t.currentSrc &&
        /^blob:/i.test(t.currentSrc) &&
        e.push({
          src: t.currentSrc,
          w: i,
          h: c,
          dur: m,
          playing: h,
          area: f,
          thumb: g,
        });
    for (const e of t.querySelectorAll("source")) {
      const t = s(e.src || e.getAttribute("src"));
      if (!t) continue;
      u(
        t,
        e.getAttribute("label") ||
          e.getAttribute("title") ||
          e.getAttribute("size") ||
          e.getAttribute("res") ||
          e.getAttribute("data-res") ||
          e.getAttribute("data-quality") ||
          "",
        m,
        !0,
        !0,
        g,
      );
    }
  }
  const m = e.map((e) => e.src).filter((e) => e && !/^blob:/i.test(e));
  try {
    for (const e of document.querySelectorAll(
      "[data-src],[data-url],[data-file],[data-video],[data-mp4],[data-hls],[data-mpd],[data-hd-src],[data-sd-src],[data-config],[data-player],[data-sources],[data-setup],a[href*='.mp4'],a[href*='.m3u8'],a[href*='.mpd']",
    )) {
      if (e.closest(n) || e.closest(l)) continue;
      const t =
        e.getAttribute("data-res") ||
        e.getAttribute("data-quality") ||
        e.getAttribute("label") ||
        e.getAttribute("title") ||
        (e.textContent || "").trim().slice(0, 20);
      for (const a of e.attributes || []) {
        if (!/^(href|src|data-.*)$/i.test(a.name)) continue;
        const e = String(a.value || "")
          .replace(/\\u0026/gi, "&")
          .replace(/\\u002F/gi, "/")
          .replace(/\\\//g, "/")
          .replace(/&amp;/g, "&");
        if (/^\s*[{\[]/.test(e) && /\.(mp4|m4v|webm|mov|m3u8|mpd)/i.test(e)) {
          for (const r of e.matchAll(
            /(?:https?:)?\/\/[^\s"'<>\\()]+?\.(?:mp4|m4v|webm|mov|m3u8|mpd)(?![a-z0-9])(?:\?[^\s"'<>\\()]*)?/gi,
          )) {
            const e = s(r[0].startsWith("//") ? "https:" + r[0] : r[0]);
            e && u(e, t || a.name, 0, !0, !0, d);
          }
          continue;
        }
        const r = s(a.value);
        r &&
          /\.(mp4|m4v|webm|mov|m3u8|mpd)(\?|#|$)/i.test(r) &&
          u(r, t || a.name, 0, !0, !0, d);
      }
    }
  } catch {}
  try {
    for (const e of performance.getEntriesByType("resource"))
      /\.(mp4|m4v|webm|mov|m3u8|mpd)(\?|#|$)/i.test(e.name) &&
        !o.test(e.name) &&
        u(e.name, "", 0, !1, !0, d);
  } catch {}
  try {
    for (const e of document.querySelectorAll("script:not([src])")) {
      const t = (e.textContent || "")
        .replace(/\\u0026/gi, "&")
        .replace(/\\u002F/gi, "/")
        .replace(/\\x2F/gi, "/")
        .replace(/\\\//g, "/")
        .replace(/&amp;/g, "&");
      if (!t || t.length > 5e5 || !/\.(mp4|m4v|webm|mov|m3u8|mpd)/i.test(t))
        continue;
      const a = [
          ...t.matchAll(
            /(?:https?:)?\/\/[^\s"'<>\\()]+?\.(?:mp4|m4v|webm|mov|m3u8|mpd)(?![a-z0-9])(?:\?[^\s"'<>\\()]*)?/gi,
          ),
        ].map((e) => ({ raw: e[0], index: e.index })),
        r = m.some((e) => t.includes(e.split("?")[0]));
      for (const e of a) {
        const i = s(e.raw.startsWith("//") ? "https:" + e.raw : e.raw);
        if (!i) continue;
        const n = t.slice(
          Math.max(0, e.index - 160),
          Math.min(t.length, e.index + e.raw.length + 160),
        );
        if (o.test(n)) continue;
        const l =
            /(?:label|quality|res|height|size|file|src|url)["']?\s*[:=]\s*["']?([^"',}\]]{2,20})/i.exec(
              n,
            ),
          m = l ? l[1] : "",
          h = a.some(
            (t) =>
              t !== e &&
              Math.abs(t.index - e.index) <= 1500 &&
              (c.test(t.raw) || c.test(i) || !!l),
          );
        u(i, m, 0, !1, r || h, d);
      }
    }
  } catch {}
  try {
    const e = (e, t, r, s) => {
        if (!e || !/^\d{5,14}$/.test(String(e))) return;
        const o = String(t || "").trim(),
          n = e + "|" + o,
          l = a.find((e) => e.id + "|" + (e.hash || "") === n),
          c = o ? "?h=" + encodeURIComponent(o) : "",
          d = r || "https://player.vimeo.com/video/" + e + "/config" + c,
          u = "https://player.vimeo.com/video/" + e + c;
        if (l)
          s &&
            !l.explicitConfig &&
            ((l.configUrl = d), (l.explicitConfig = !0));
        else if (o || !a.some((t) => t.id === String(e) && t.hash)) {
          if (o) {
            const t = a.findIndex((t) => t.id === String(e) && !t.hash);
            t >= 0 && a.splice(t, 1);
          }
          (i.add(n),
            a.push({
              id: String(e),
              hash: o,
              configUrl: d,
              embedUrl: u,
              explicitConfig: !!s,
            }));
        }
      },
      t = (t) => {
        try {
          const a = String(t || "").trim();
          if (!a || !/vimeo\.com/i.test(a)) return;
          const r = new URL(
            a.startsWith("//") ? "https:" + a : a,
            location.href,
          );
          if (!/(^|\.)vimeo\.com$/i.test(r.hostname)) return;
          const i = r.pathname.replace(/\/+$/, "");
          let s = r.searchParams.get("h") || "",
            o = "";
          const n =
            /^\/video\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?(?:\/config)?$/i.exec(
              i,
            );
          if (
            (n && ((o = n[1]), !s && n[2] && (s = n[2])),
            !o && !/^player\./i.test(r.hostname))
          ) {
            const e =
              /^\/(?:manage\/videos|video)\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(
                i,
              ) ||
              /^\/(?:[^/]+\/)?review\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(
                i,
              ) ||
              /^\/channels\/[^/]+\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(
                i,
              ) ||
              /^\/groups\/[^/]+\/videos\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(
                i,
              ) ||
              /^\/(?:album|showcase)\/\d+\/video\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(
                i,
              ) ||
              /^\/ondemand\/[^/]+\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(
                i,
              ) ||
              /^\/event\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(i) ||
              /^\/(\d{5,14})(?:\/([a-z0-9_-]{6,32}))?$/i.exec(i);
            if (e) {
              o = e[1];
              const t = e[2] || "";
              s ||
                !t ||
                /^(embed|review|settings|analytics|download|stats|comments|edit|likes|videos|about|share)$/i.test(
                  t,
                ) ||
                (s = t);
            }
          }
          if (!o) {
            const e =
              r.searchParams.get("clip_id") ||
              r.searchParams.get("video_id") ||
              "";
            /^\d{5,14}$/.test(e) && (o = e);
          }
          if (!o) return;
          const l =
            /^player\.vimeo\.com$/i.test(r.hostname) &&
            /^\/video\/\d{5,14}(?:\/[a-z0-9_-]{6,32})?\/config$/i.test(i);
          e(o, s, l ? r.origin + r.pathname + r.search : "", l);
        } catch {}
      };
    t(location.href);
    for (const a of document.querySelectorAll(
      "iframe[src*='vimeo.com'], iframe[data-src*='vimeo.com'], iframe[data-lazy-src*='vimeo.com'], iframe[data-litespeed-src*='vimeo.com'], iframe[data-orig-src*='vimeo.com'], iframe[data-iframe-src*='vimeo.com'], [data-vimeo-id], [data-config-url*='vimeo'], [data-vimeo-config-url]",
    )) {
      const r = a.getAttribute("data-vimeo-id");
      r && e(r, a.getAttribute("data-vimeo-hash") || "", "", !1);
      for (const e of [
        "src",
        "data-src",
        "data-lazy-src",
        "data-litespeed-src",
        "data-orig-src",
        "data-iframe-src",
        "data-config-url",
        "data-vimeo-config-url",
      ]) {
        const r = a.getAttribute(e);
        r && t(r);
      }
    }
    for (const e of document.querySelectorAll("script:not([src])")) {
      const a = e.textContent || "";
      if (
        !a ||
        a.length > 5e5 ||
        !/(?:player\.vimeo\.com\/video\/|clip_page_config|playerConfig|"config_url")/i.test(
          a,
        )
      )
        continue;
      const r = a
        .replace(/\\u0026/gi, "&")
        .replace(/\\u002F/gi, "/")
        .replace(/\\x2F/gi, "/")
        .replace(/\\\//g, "/")
        .replace(/&amp;/g, "&");
      for (const e of r.matchAll(
        /(?:https?:)?\/\/player\.vimeo\.com\/video\/\d{5,14}(?:\/[a-z0-9_-]{6,32})?\/config(?:\?[^"'\s<>\\()]*)?/gi,
      ))
        t(e[0]);
      for (const e of r.matchAll(
        /(?:https?:)?\/\/player\.vimeo\.com\/video\/\d{5,14}(?:\/[a-z0-9_-]{6,32})?(?:\?[^"'\s<>\\()]*)?/gi,
      ))
        t(e[0]);
    }
    if (/(^|\.)vimeo\.com$/i.test(location.hostname))
      for (const e of document.querySelectorAll("a[href*='vimeo.com']")) {
        const a = e.getAttribute("href");
        a && /\/\d{5,14}/.test(a) && t(a);
      }
  } catch {}
  return { players: e, sources: t, pageThumb: d, vimeoRefs: a };
}
async function overlayProbePage(e) {
  try {
    const t = await chrome.scripting.executeScript({
        target: { tabId: e, allFrames: !0 },
        func: overlayFullPageProbe,
      }),
      a = t
        .flatMap((e) => (e.result && e.result.players) || [])
        .filter((e) => e.w > 0 && e.h > 0)
        .sort((e, t) => t.playing - e.playing || t.area - e.area),
      r = t.flatMap((e) => (e.result && e.result.sources) || []),
      i = t.map((e) => e.result && e.result.pageThumb).find(Boolean) || "",
      s = [],
      o = new Map();
    for (const e of t)
      for (const t of (e.result && e.result.vimeoRefs) || []) {
        if (!t || !t.id) continue;
        const e = t.id + "|" + (t.hash || ""),
          a = o.get(e);
        if (a) {
          t.explicitConfig &&
            !a.explicitConfig &&
            ((a.configUrl = t.configUrl), (a.explicitConfig = !0));
          continue;
        }
        if (!t.hash && s.some((e) => e.id === t.id && e.hash)) continue;
        if (t.hash) {
          const e = s.findIndex((e) => e.id === t.id && !e.hash);
          if (e >= 0) {
            const [t] = s.splice(e, 1);
            o.delete(t.id + "|");
          }
        }
        const r = { ...t };
        (o.set(e, r), s.push(r));
      }
    return { players: a, sources: r, pageThumb: i, vimeoRefs: s };
  } catch {
    return { players: [], sources: [], pageThumb: "", vimeoRefs: [] };
  }
}
function overlayFindMasterFor(e) {
  if (overlayMasterCache.has(e)) return overlayMasterCache.get(e);
  const t = (async () => {
    let t;
    try {
      t = new URL(e);
    } catch {
      return null;
    }
    const a = t.pathname.split("/");
    a.pop();
    const r = [a.join("/") + "/"];
    a.length > 1 && r.push(a.slice(0, -1).join("/") + "/");
    const i = [];
    for (const e of r)
      for (const a of [
        "master.m3u8",
        "playlist.m3u8",
        "index.m3u8",
        "hls.m3u8",
        "manifest.m3u8",
      ]) {
        const r = t.origin + e + a + t.search;
        new URL(r).pathname === t.pathname || i.includes(r) || i.push(r);
      }
    const s = await Promise.all(
      i.map((e) =>
        HLS.fetchText(e, { tries: 1, signal: AbortSignal.timeout(5e3) }).catch(
          () => "",
        ),
      ),
    );
    for (let e = 0; e < i.length; e++) {
      const a = s[e];
      if (!a || !/#EXT-X-STREAM-INF/i.test(a)) continue;
      const r = HLS.parseMaster(a, i[e]);
      if (!r || !r.variants || r.variants.length < 2) continue;
      if (
        r.variants.some((e) => {
          try {
            const a = new URL(e.url);
            return a.host === t.host && a.pathname === t.pathname;
          } catch {
            return !1;
          }
        })
      )
        return { url: i[e], text: a };
    }
    return null;
  })().catch(() => null);
  return (
    overlayMasterCache.set(e, t),
    overlayMasterCache.size > 40 &&
      overlayMasterCache.delete(overlayMasterCache.keys().next().value),
    t
  );
}
async function overlayKvsVariantsForTab(e) {
  if (overlayKvsCache.has(e)) return overlayKvsCache.get(e);
  let t = [];
  try {
    const a = await fetch(e, {
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(7e3),
    });
    a.ok &&
      "function" == typeof kvsParse &&
      (t = kvsParse((await a.text()).slice(0, 3e6), e) || []);
  } catch {}
  return (
    overlayKvsCache.set(e, t),
    overlayKvsCache.size > 20 &&
      overlayKvsCache.delete(overlayKvsCache.keys().next().value),
    t
  );
}
async function overlayAnalyzeStream(e, t, a) {
  const r = t.players[0] || null,
    i = {
      v: e,
      key: e.url,
      kind: e.kind || "hls",
      ext: e.ext || "mp4",
      audio: !!e.audio,
      fromDom: !!e.fromDom,
      fromNet: !!e.fromNet,
      fromCluster: !!e.fromCluster,
      reqHeaders: e.reqHeaders || null,
      docUrl: e.docUrl || a || "",
      thumb: e.thumb || (r && r.thumb) || t.pageThumb || "",
      title: e.title || "",
    };
  if ("file" === i.kind) {
    const a = e.url.split("#")[0],
      s = t.players.find(
        (e) => e.src && !/^blob:/i.test(e.src) && e.src.split("#")[0] === a,
      );
    let o = (s ? s.w : 0) || e.w || 0,
      n = (s ? s.h : 0) || e.h || 0,
      l = (s ? s.dur : 0) || e.dur || (r ? r.dur : 0),
      c = e.size || 0;
    const d = await HLS.probeFile(e.url, {
      signal: AbortSignal.timeout(1e4),
    }).catch(() => ({ ok: !1, dead: !1, size: 0 }));
    if (d.dead) return null;
    d.size > c && (c = d.size);
    const u = "undefined" != typeof SocialFix && SocialFix.isIgTrack(e);
    if (!u && !e.manual && c > 0 && c < (CONFIG.MIN_FILE_BYTES || 307200))
      return null;
    if (!(d.ok || (c > 0 && e.fromNet) || (s && s.playing) || !!e.manual))
      return null;
    if (!(c || s || e.fromNet || e.manual)) return null;
    n || i.audio || (n = Detect.inferRes(e.url, e.hintLabel || ""));
    let m = null,
      h = null;
    if ((!n && !i.audio) || !l || u)
      try {
        const t = await HLS.fetchPrefix(e.url, 524288, {
          signal: AbortSignal.timeout(9e3),
        });
        u && (m = SocialFix.trackKinds(t));
        const a = !(!m || !m.audio || m.video);
        if (!n && !i.audio && !a) {
          const a = Detect.probeDims(t, e.ext);
          a && ((o = a.w), (n = a.h));
        }
        if (!l && Detect.probeDur) {
          const a = Detect.probeDur(t, e.ext);
          a > 1 && (l = a);
        }
      } catch {}
    u &&
      !s &&
      l > 0 &&
      ((h =
        (t.players || []).find(
          (e) =>
            e.src &&
            /^blob:/i.test(e.src) &&
            e.dur > 0 &&
            Math.abs(e.dur - l) <= 0.8,
        ) || null),
      h && !n && m && m.video && ((o = o || h.w), (n = n || h.h)));
    const f = m ? m.audio && !m.video : i.audio,
      p = !!(m && m.audio && m.video);
    return {
      ...i,
      audio: u ? f : i.audio,
      igMuxed: p,
      igAsset: (e && e.igAsset) || "",
      size: c,
      w: o,
      h: n,
      dur: l,
      codecs: "",
      bw: 0,
      fps: 0,
      isLive: !1,
      finalUrl: d.finalUrl || e.url,
      stem: Detect.stemKey(e.url),
      activePlayer: !(!s && !h),
      preview: Detect.isPreview(e.url),
    };
  }
  if ("dash" === i.kind) {
    let t = "";
    try {
      t = await HLS.fetchText(e.url, {
        tries: 2,
        signal: AbortSignal.timeout(1e4),
      });
    } catch (s) {
      if (e.fromNet && (!s || (404 !== s.status && 410 !== s.status))) {
        await setProbeReferer(a, e.url, e.reqHeaders || null).catch(() => {});
        try {
          t = await HLS.fetchText(e.url, {
            tries: 2,
            signal: AbortSignal.timeout(1e4),
          });
        } catch {
          t = "";
        }
      }
      if (!t)
        return e.fromNet && s && (401 === s.status || 403 === s.status)
          ? {
              ...i,
              q: [
                {
                  url: e.url,
                  w: r ? r.w : 0,
                  h: r ? r.h : 0,
                  bw: 0,
                  fps: 0,
                  codecs: "",
                  size: 0,
                },
              ],
              dur: 0,
              isLive: !1,
              drm: !1,
              size: 0,
              w: r ? r.w : 0,
              h: r ? r.h : 0,
              preview: !1,
            }
          : null;
    }
    const s = DASH.parseMpd(t, e.url);
    if (!s || !s.variants.length) return null;
    const o = s.audio && s.audio[0] ? s.audio[0] : null,
      n = s.live ? 0 : s.dur || (s.variants[0] && s.variants[0].dur) || 0,
      l = s.variants.map((t, a) => ({
        url: e.url,
        w: t.width,
        h: t.height,
        bw: t.bandwidth,
        fps: t.fps,
        codecs: t.codecs || "",
        liveVariantIdx: a,
        dashSegs: t.segs,
        dashAudioSegs: o ? o.segs : null,
        size: !s.live && n ? ((t.bandwidth + ((o && o.bw) || 0)) * n) / 8 : 0,
      }));
    return {
      ...i,
      q: l,
      dur: n,
      isLive: !!s.live,
      drm: !!s.drm,
      size: l[0]?.size || 0,
      w: l[0]?.w || 0,
      h: l[0]?.h || 0,
      preview: !1,
    };
  }
  let s = "";
  try {
    s = await HLS.fetchText(e.url, {
      tries: 2,
      signal: AbortSignal.timeout(1e4),
    });
  } catch (t) {
    if (!t || (404 !== t.status && 410 !== t.status)) {
      await setProbeReferer(a, e.url, e.reqHeaders || null).catch(() => {});
      try {
        s = await HLS.fetchText(e.url, {
          tries: 2,
          signal: AbortSignal.timeout(1e4),
        });
      } catch {}
    }
    if (!s) {
      if (e.drm) {
        const t = [
          {
            url: e.url,
            audioUrl: null,
            w: e.w || (r ? r.w : 0),
            h: e.h || (r ? r.h : 0),
            bw: 0,
            fps: 0,
            codecs: "",
            size: 0,
          },
        ];
        return {
          ...i,
          q: t,
          dur: e.dur || 0,
          isLive: !1,
          drm: !0,
          size: 0,
          w: t[0].w,
          h: t[0].h,
          preview: !1,
        };
      }
      if (e.fromNet && t && 404 !== t.status && 410 !== t.status) {
        const t =
            Detect.inferRes(e.url, e.hintLabel || "") ||
            0 ||
            (e.h > 0 ? e.h : 0) ||
            (r ? r.h : 0),
          a = [
            {
              url: e.url,
              audioUrl: null,
              w: r ? r.w : 0,
              h: t,
              bw: 0,
              fps: 0,
              codecs: "",
              size: 0,
            },
          ];
        return {
          ...i,
          q: a,
          dur: 0,
          isLive: !1,
          drm: !1,
          size: 0,
          w: r ? r.w : 0,
          h: t,
          preview: !1,
        };
      }
      return null;
    }
  }
  let o = e.url;
  if (!/#EXT-X-STREAM-INF/i.test(s) && /#EXTINF/i.test(s)) {
    const t = await overlayFindMasterFor(e.url);
    t && ((s = t.text), (o = t.url));
  }
  const n = HLS.parseMaster(s, o);
  let l = e.dur || 0,
    c = !!e.drm,
    d = !1,
    u = [],
    m = !1;
  if (n && n.variants.length) {
    c = c || !!n.drm;
    for (const e of n.variants.slice(0, 3))
      try {
        const t = HLS.parseMedia(
          await HLS.fetchText(e.url, {
            tries: 2,
            signal: AbortSignal.timeout(1e4),
          }),
          e.url,
        );
        if (!t.segments.length) continue;
        if (!c && !t.drm) {
          if (
            (
              await HLS.probeFile(t.segments[0].url, {
                signal: AbortSignal.timeout(7e3),
              })
            ).dead
          )
            continue;
        }
        ((d = !t.endlist), (l = d ? 0 : t.total), (c = c || t.drm), (m = !0));
        break;
      } catch {}
    if (!m && !c) return null;
    const e = new Set(),
      t = [];
    for (const a of n.variants) {
      const r = a.height + "-" + a.bandwidth;
      e.has(r) || (e.add(r), t.push(a));
    }
    const a = await Promise.all(
      t.map(async (e) => {
        const t = e.audioGroup && n.audio[e.audioGroup],
          a = t ? t.find((e) => e.def) || t[0] : null;
        let r = !d && e.bandwidth && l ? (e.bandwidth * l) / 8 : 0;
        if (!d && !r && !c && l)
          try {
            const t = HLS.parseMedia(
              await HLS.fetchText(e.url, {
                tries: 1,
                signal: AbortSignal.timeout(8e3),
              }),
              e.url,
            );
            if (t.segments.length) {
              const e = t.segments[0],
                a = await HLS.sizeOf(e.url, {
                  signal: AbortSignal.timeout(7e3),
                });
              a && e.dur && (r = (a / e.dur) * l);
            }
          } catch {}
        return {
          url: e.url,
          audioUrl: a ? a.url : null,
          w: e.width,
          h: e.height,
          bw: e.bandwidth,
          fps: e.fps || 0,
          codecs: e.codecs || "",
          size: r,
        };
      }),
    );
    u.push(...a);
  } else {
    const t = HLS.parseMedia(s, e.url);
    if (
      ((d = !t.endlist), (l = d ? 0 : t.total), (c = t.drm), !t.segments.length)
    )
      return null;
    let a = 0;
    if (!c && !d) {
      const e = t.segments[0],
        r = await HLS.probeFile(e.url, { signal: AbortSignal.timeout(7e3) });
      if (r.dead) return null;
      r.size && e.dur && l && (a = (r.size / e.dur) * l);
    }
    const i = Detect.inferRes(e.url, e.hintLabel || "") || 0,
      o = i || (e.h > 0 ? e.h : 0) || (r ? r.h : 0),
      n =
        i && r && r.h && r.w
          ? Math.round(r.w * (i / r.h))
          : e.w || (r ? r.w : 0),
      m = l > 0 && a > 0 ? Math.round((8 * a) / l) : 0;
    u = [
      {
        url: e.url,
        audioUrl: null,
        w: n,
        h: o,
        bw: m,
        fps: 0,
        codecs: "",
        size: a,
      },
    ];
  }
  "undefined" != typeof VimeoFix && VimeoFix.sortOpts && VimeoFix.sortOpts(u);
  const h = [],
    f = new Set();
  for (const e of u) {
    const t = e.h || "x" + h.length;
    f.has(t) || (f.add(t), h.push(e));
  }
  return (
    h.sort((e, t) => (t.h || 0) - (e.h || 0)),
    {
      ...i,
      q: h,
      dur: l,
      isLive: d,
      drm: c,
      size: h[0]?.size || 0,
      w: h[0]?.w || 0,
      h: h[0]?.h || 0,
      preview: Detect.isPreview(e.url),
    }
  );
}
function overlayGroupAndScore(e, t, a) {
  let r = [...e];
  if ("undefined" != typeof SocialFix) {
    const e = r.filter(
        (e) => "file" === e.kind && e.audio && SocialFix.isIgTrack(e),
      ),
      t = r.filter(
        (e) =>
          "file" === e.kind && !e.audio && !e.igMuxed && SocialFix.isIgTrack(e),
      );
    if (e.length && t.length) {
      for (const a of t) {
        const t = SocialFix.pickAudio(
          { igAsset: a.igAsset, dur: a.dur },
          e.map((e) => ({
            url: e.key,
            igAsset: e.igAsset,
            dur: e.dur,
            size: e.size,
            t: e.v && e.v.t,
          })),
        );
        t && (a.pairAudioUrl = t.url);
      }
      r = r.filter((t) => !e.includes(t));
    }
  }
  const i = (e) => {
      try {
        const t = new URL(e);
        return t.hostname.toLowerCase() + t.pathname;
      } catch {
        return e;
      }
    },
    s = r.some(
      (e) =>
        !e.audio &&
        !e.preview &&
        (e.isLive ||
          e.dur >= 40 ||
          (e.size || 0) >= 5e6 ||
          e.activePlayer ||
          e.fromCluster),
    )
      ? r.filter(
          (e) =>
            !e.preview &&
            (e.isLive ||
              (e.audio && (e.size || 0) >= 1e6) ||
              e.activePlayer ||
              e.fromCluster ||
              e.fromDom ||
              (e.dur >= 30 && (e.size || 0) >= 1e6) ||
              (e.size || 0) >= 5e6 ||
              (e.v && e.v.manual)),
        )
      : r.filter((e) => !e.preview),
    o = s
      .filter((e) => "hls" === e.kind || "dash" === e.kind)
      .sort((e, t) => t.q.length - e.q.length || (t.size || 0) - (e.size || 0)),
    n = [];
  for (const e of o) {
    const t = i(e.key),
      a = e.dur ? Math.round(e.dur) + "|" + e.q.map((e) => e.h).join(",") : "",
      r = n.find(
        (r) =>
          r.kind === e.kind &&
          (i(r.key) === t ||
            (a &&
              r.dur &&
              Math.abs(r.dur - e.dur) <= 2 &&
              r.q.map((e) => e.h).join(",") === e.q.map((e) => e.h).join(","))),
      );
    r
      ? (e.q.length > r.q.length || (e.size || 0) > (r.size || 0)) &&
        Object.assign(r, e)
      : n.push(e);
  }
  const l = s.filter((e) => "file" === e.kind && !e.audio),
    c = (t.players || []).length <= 1,
    d = [];
  for (const e of l) {
    const t = Detect.rootHost(hostOfUrl(e.key));
    let a = d.find(
      (a) =>
        a.stem === e.stem ||
        ((!e.dur || !a.dur || Math.abs(e.dur - a.dur) <= 2) &&
          (Detect.rootHost(a.host) === t
            ? c || (e.fromDom && a.hasDom) || (e.fromCluster && a.hasCluster)
            : c &&
              (e.fromDom || e.fromCluster || e.activePlayer) &&
              (a.hasDom || a.hasCluster || a.hasActive))),
    );
    (a ||
      ((a = {
        stem: e.stem,
        host: hostOfUrl(e.key),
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
  const u = d.map((e) => {
      const t = [...e.items].sort(
          (e, t) =>
            (t.h || 0) - (e.h || 0) ||
            (t.size > 0 ? 1 : 0) - (e.size > 0 ? 1 : 0) ||
            (t.fromNet ? 1 : 0) - (e.fromNet ? 1 : 0) ||
            (t.size || 0) - (e.size || 0),
        ),
        a = [],
        r = new Set();
      for (const e of t) {
        const t = e.h ? String(e.h) : i(e.key);
        r.has(t) ||
          (r.add(t),
          a.push({
            url: e.key,
            finalUrl: e.finalUrl || e.key,
            audioUrl: e.pairAudioUrl || null,
            w: e.w || 0,
            h: e.h || 0,
            ext: e.ext,
            size: e.size || 0,
          }));
      }
      const s = a.filter((e) => e.h > 0),
        o = s.length
          ? a.filter(
              (e) =>
                e.h > 0 ||
                (e.size > 0 &&
                  !s.some(
                    (t) =>
                      t.size > 0 &&
                      Math.abs(t.size - e.size) <=
                        Math.max(1024, 0.02 * t.size),
                  )),
            )
          : a,
        n = t[0];
      return {
        ...n,
        q: o,
        size: o[0] ? o[0].size : n.size,
        h: o[0] ? o[0].h : n.h,
        w: o[0] ? o[0].w : n.w,
      };
    }),
    m = [...n, ...u],
    h = m.some((e) => e.q && e.q.length > 1),
    f = Math.max(0, ...m.map((e) => e.size || 0));
  let p = m;
  c &&
    (h || f >= 15e6) &&
    ((p = m.filter(
      (e) =>
        e.isLive ||
        (e.q && e.q.length > 1) ||
        e.activePlayer ||
        (e.v && e.v.manual) ||
        (e.size || 0) >= Math.max(1e7, 0.25 * f),
    )),
    p.length || (p = m.slice(0, 1)));
  const g = p.filter((e) => e.isLive);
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
    for (const e of g.slice(1))
      for (const r of e.q || []) {
        const e = (r.h || 0) + "|" + (r.bw || 0);
        a.has(e) ||
          (r.h && t.some((e) => e.h === r.h)) ||
          (a.add(e), t.push(r));
      }
    (t.sort((e, t) => (t.h || 0) - (e.h || 0) || (t.bw || 0) - (e.bw || 0)),
      (e.q = t),
      t[0] &&
        ((e.h = t[0].h || e.h),
        (e.w = t[0].w || e.w),
        (e.bw = t[0].bw || e.bw)),
      (p = [e, ...p.filter((e) => !e.isLive)]));
  }
  const b = p.some((e) => (e.dur || 0) >= 60);
  return p
    .map((e) => {
      const t = Detect.scoreCandidate(e, { tabUrl: a, hasLong: b });
      return { ...e, _score: t.score, _excluded: t.excluded };
    })
    .filter((e) => !e._excluded)
    .sort(
      (e, t) =>
        t._score - e._score ||
        ((e, t) =>
          (t.q ? t.q.length : 1) - (e.q ? e.q.length : 1) ||
          (t.size || 0) - (e.size || 0) ||
          (t.v?.t || 0) - (e.v?.t || 0))(e, t),
    );
}
async function overlayResolveTabEntries(e, t) {
  const a = (e && e.url) || (t && t.pageUrl) || "",
    r = await chrome.storage.session
      .get([vKey(e.id), vimKey(e.id), ovKey(e.id)])
      .catch(() => ({})),
    i = r[ovKey(e.id)];
  if (
    i &&
    Array.isArray(i.entries) &&
    i.entries.length &&
    overlayNormTabUrl(i.tabUrl) === overlayNormTabUrl(a)
  )
    return i.entries;
  const s = (r[vKey(e.id)] || [])
      .filter((e) => overlayFilterStream(e, a))
      .map((e) => ({ ...e, fromNet: !0 })),
    o = Array.isArray(r[vimKey(e.id)]) ? r[vimKey(e.id)] : [],
    n = getSiteCacheHint(a),
    l = await overlayProbePage(e.id),
    c = overlayValidHints(a, t && t.srcHints),
    d = new Map(s.map((e) => [e.url, e]));
  for (const e of c) d.has(e.url) || d.set(e.url, e);
  const u = new Set([
      ...s.map((e) => Detect.stemKey(e.url)),
      ...l.players
        .filter((e) => !/^blob:/i.test(e.src))
        .map((e) => Detect.stemKey(e.src)),
      ...l.sources
        .filter((e) => e.fromPlayer)
        .map((e) => Detect.stemKey(e.url)),
    ]),
    m = u.size > 0;
  for (const e of l.sources) {
    if (BlockedSites.evaluate({ tabUrl: a, streamUrl: e.url }).blocked)
      continue;
    if (Detect.isJunk(e.url, a) || Detect.isPreview(e.url)) continue;
    if (!e.fromPlayer && m && !u.has(Detect.stemKey(e.url)) && !e.fromCluster)
      continue;
    const t = Detect.classify(e.url, "");
    if (!t || ("file" === t.kind && t.audio)) continue;
    const r = d.get(e.url);
    r
      ? (e.hintLabel && !r.hintLabel && (r.hintLabel = e.hintLabel),
        e.thumb && !r.thumb && (r.thumb = e.thumb),
        e.fromPlayer && (r.fromDom = !0),
        e.fromCluster && (r.fromCluster = !0),
        e.dur && !r.dur && (r.dur = e.dur))
      : d.set(e.url, {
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
  if (!!(
    (n && n.hasKvs) ||
    [...d.values()].some((e) => /\/get_file\//i.test(e.url)) ||
    l.players.some((e) => /\/get_file\//i.test(e.src || ""))
  ))
    try {
      for (const e of await overlayKvsVariantsForTab(a)) {
        if (BlockedSites.evaluate({ tabUrl: a, streamUrl: e.url }).blocked)
          continue;
        const t = d.get(e.url);
        t
          ? ((t.hintLabel =
              t.hintLabel || e.label || (e.tier ? e.tier + "p" : "")),
            (t.fromDom = !0),
            (t.fromCluster = !0))
          : d.set(e.url, {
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
  if (
    "undefined" != typeof VimeoFix &&
    (VimeoFix.isVimeoUrl(a) ||
      !(!n || !n.hasVimeo) ||
      (l.vimeoRefs && l.vimeoRefs.length > 0) ||
      o.length > 0 ||
      [...d.values()].some((e) => VimeoFix.isVimeoCdnUrl(e.url)))
  )
    try {
      const e = (e, t) =>
          setProbeReferer(
            e || a,
            t || "",
            e ? { referer: e, origin: originOfUrl(e) } : null,
          ),
        t = VimeoFix.extractIdAndHash(a),
        r = new Set((l.vimeoRefs || []).map((e) => e.id));
      t && t.id && r.add(t.id);
      const i = (e, t, r) => {
          if (!e) return;
          const i = t || a;
          for (const t of e.progressive || []) {
            if (BlockedSites.evaluate({ tabUrl: a, streamUrl: t.url }).blocked)
              continue;
            const s = d.get(t.url);
            s
              ? (t.w && !s.w && (s.w = t.w),
                t.h && !s.h && (s.h = t.h),
                t.label && !s.hintLabel && (s.hintLabel = t.label),
                e.dur && !s.dur && (s.dur = e.dur),
                e.title && !s.title && (s.title = e.title),
                (s.fromDom = !0),
                (s.fromCluster = !0))
              : d.set(t.url, {
                  url: t.url,
                  kind: "file",
                  ext: "mp4",
                  audio: !1,
                  size: t.size || 0,
                  t: Date.now(),
                  w: t.w || 0,
                  h: t.h || 0,
                  hintLabel: t.label || (t.h ? t.h + "p" : ""),
                  title: e.title || "",
                  dur: e.dur || 0,
                  vimeoId: e.id || "",
                  reqHeaders: r || null,
                  docUrl: i,
                  fromDom: !0,
                  fromCluster: !0,
                  manual: !0,
                });
          }
          for (const t of e.hls || []) {
            if (BlockedSites.evaluate({ tabUrl: a, streamUrl: t.url }).blocked)
              continue;
            const s = d.get(t.url);
            s
              ? (e.dur && !s.dur && (s.dur = e.dur),
                e.title && !s.title && (s.title = e.title),
                (t.drm || e.drm) && (s.drm = !0),
                (s.fromDom = !0),
                (s.fromCluster = !0))
              : d.set(t.url, {
                  url: t.url,
                  kind: "hls",
                  ext: "mp4",
                  audio: !1,
                  size: 0,
                  t: Date.now(),
                  w: 0,
                  h: 0,
                  hintLabel: "",
                  title: e.title || "",
                  dur: e.dur || 0,
                  drm: !(!t.drm && !e.drm),
                  vimeoId: e.id || "",
                  reqHeaders: r || null,
                  docUrl: i,
                  fromDom: !0,
                  fromCluster: !0,
                  manual: !0,
                });
          }
        },
        s = new Set();
      for (const e of o)
        (e.id && r.size && !r.has(e.id)) ||
          (e.id && s.add(e.id), i(e, e.pageUrl || a, e.reqHeaders || null));
      const n = [...(l.vimeoRefs || [])];
      t &&
        !n.some((e) => e.id === t.id && (e.hash || "") === (t.hash || "")) &&
        n.unshift(t);
      const c = n.filter((e) => e.id && !s.has(e.id)).slice(0, 6);
      if (c.length) {
        const t = await Promise.all(
          c.map((t) => VimeoFix.fetchConfig(t, a, e, {}).catch(() => null)),
        );
        for (const e of t) {
          if (!e || !e.parsed) continue;
          const t = e.usedReferer
            ? { referer: e.usedReferer, origin: originOfUrl(e.usedReferer) }
            : null;
          i(e.parsed, e.usedReferer || a, t);
        }
      }
    } catch {}
  const h = [...d.values()].slice(0, 24);
  if (!h.length) return [];
  await prepareProbeHeaders(a, h).catch(() => {});
  const f = overlayGroupAndScore(
    (
      await Promise.all(
        h.map((e) => overlayAnalyzeStream(e, l, a).catch(() => null)),
      )
    ).filter(Boolean),
    l,
    a,
  );
  if (f.length) {
    const t = f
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
        docUrl: e.docUrl || a,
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
    return (
      await chrome.storage.session
        .set({
          [ovKey(e.id)]: { tabUrl: a, updatedAt: Date.now(), entries: t },
        })
        .catch(() => {}),
      t
    );
  }
  return [];
}
function overlayPickEntryForPlayer(e, t) {
  const a = (e || []).filter((e) => e && !e.audio);
  if (!a.length) return null;
  const r = String((t && t.videoSrc) || "").split("#")[0],
    i = new Set(
      (Array.isArray(t && t.srcHints) ? t.srcHints : [])
        .map(
          (e) => ("string" == typeof e ? e : (e && e.url) || "").split("#")[0],
        )
        .filter(Boolean),
    );
  if (r && /^https?:/i.test(r)) {
    const e = a.find(
      (e) =>
        e.key.split("#")[0] === r ||
        (e.q || []).some((e) => (e.url || "").split("#")[0] === r),
    );
    if (e) return e;
  }
  if (i.size) {
    const e = a.find(
      (e) =>
        i.has(e.key.split("#")[0]) ||
        (e.q || []).some((e) => i.has((e.url || "").split("#")[0])),
    );
    if (e) return e;
  }
  const s = Number(t && t.videoDur) || 0;
  if (a.length > 1 && s > 0) {
    const e = a
      .filter((e) => e.dur > 0 && Math.abs(e.dur - s) <= 2.5)
      .sort((e, t) => Math.abs(e.dur - s) - Math.abs(t.dur - s));
    if (e[0]) return e[0];
  }
  return a[0];
}
async function handleOverlayGetState(e, t) {
  await gateReady;
  const a = await SnaglyCredits.snapshot().catch(() => null);
  if (privacyOn || decoySession)
    return { privacyOn: !0, blocked: !1, detected: !1, credits: a };
  const r = (e && e.url) || (t && t.pageUrl) || "";
  if (!isWeb(r))
    return { privacyOn: !1, blocked: !1, detected: !1, credits: a };
  const i = BlockedSites.evaluate({ tabUrl: r });
  if (i.blocked && "service" === i.reason)
    return { privacyOn: !1, blocked: !0, detected: !1, credits: a };
  const s = await chrome.storage.session
    .get([vKey(e.id), vimKey(e.id), bKey(e.id), ovKey(e.id)])
    .catch(() => ({}));
  if (s[bKey(e.id)])
    return { privacyOn: !1, blocked: !0, detected: !1, credits: a };
  const o = s[ovKey(e.id)];
  if (
    o &&
    Array.isArray(o.entries) &&
    o.entries.some((e) => !e.audio) &&
    overlayNormTabUrl(o.tabUrl) === overlayNormTabUrl(r)
  )
    return { privacyOn: !1, blocked: !1, detected: !0, credits: a };
  const n = (s[vKey(e.id)] || []).filter((e) => overlayFilterStream(e, r)),
    l = Array.isArray(s[vimKey(e.id)]) ? s[vimKey(e.id)] : [],
    c = overlayValidHints(r, t && t.srcHints);
  if (n.length > 0 || l.length > 0 || c.length > 0)
    return { privacyOn: !1, blocked: !1, detected: !0, credits: a };
  const d = overlayQuickCache.get(e.id),
    u = Date.now();
  if (
    d &&
    overlayNormTabUrl(d.tabUrl) === overlayNormTabUrl(r) &&
    u - d.at < 3e3
  )
    return { privacyOn: !1, blocked: !1, detected: !!d.detected, credits: a };
  let m = !1;
  try {
    const t = await chrome.scripting.executeScript({
      target: { tabId: e.id, allFrames: !0 },
      func: overlayQuickDomCheck,
    });
    for (const e of t || []) {
      const t = e && e.result;
      if (t) {
        if (t.hasKvs || t.hasVimeo) {
          m = !0;
          break;
        }
        for (const e of t.urls || []) {
          if (BlockedSites.evaluate({ tabUrl: r, streamUrl: e }).blocked)
            continue;
          if (Detect.isJunk(e, r) || Detect.isPreview(e)) continue;
          const t = Detect.classify(e, "");
          if (t && ("file" !== t.kind || !t.audio)) {
            m = !0;
            break;
          }
        }
        if (m) break;
      }
    }
  } catch {}
  return (
    overlayQuickCache.set(e.id, { tabUrl: r, at: u, detected: m }),
    { privacyOn: !1, blocked: !1, detected: m, credits: a }
  );
}
async function handleOverlayResolveResolutions(e, t) {
  await gateReady;
  const a = await SnaglyCredits.snapshot().catch(() => null);
  if (privacyOn || decoySession)
    return {
      ok: !1,
      error: "Extension is locked.",
      credits: a,
      resolutions: [],
    };
  const r = (e && e.url) || (t && t.pageUrl) || "",
    i = BlockedSites.evaluate({ tabUrl: r });
  if (i.blocked && "service" === i.reason)
    return {
      ok: !1,
      error: "Downloads are disabled on this streaming service.",
      credits: a,
      resolutions: [],
    };
  let s = null;
  if (t && t.cardLink) {
    const cr = await overlayResolveViaCardLink(
      t.cardLink,
      e,
      Number(t.cardDur) || 0,
    ).catch(() => null);
    if (cr && cr.entries && cr.entries.length) {
      const p = overlayPickEntryForPlayer(cr.entries, {
        videoDur: Number(t.cardDur) || 0,
      });
      p &&
        (s = {
          ...p,
          title: p.title || cr.title || "",
          docUrl: p.docUrl || cr.url || t.cardLink,
        });
    }
  }
  s || (s = overlayPickEntryForPlayer(await overlayResolveTabEntries(e, t), t));
  if (!s)
    return {
      ok: !1,
      error: "No downloadable video stream detected on this player.",
      title: (e && e.title) || "video",
      resolutions: [],
      credits: a,
    };
  if (("hls" === s.kind || "dash" === s.kind) && s.drm)
    return {
      ok: !1,
      error: "This stream is DRM protected.",
      title: s.title || (e && e.title) || "video",
      resolutions: [],
      credits: a,
    };
  const o = await SnaglyLicense.isPro().catch(() => !1),
    n = FREE_MAX_H() + 8,
    l = "hls" === s.kind || "dash" === s.kind,
    c = [
      ...(s.q && s.q.length
        ? s.q
        : [
            {
              url: s.key,
              finalUrl: s.finalUrl || s.key,
              audioUrl: s.pairAudioUrl || null,
              w: s.w || 0,
              h: s.h || 0,
              bw: 0,
              fps: 0,
              codecs: "",
              size: s.size || 0,
              ext: s.ext || "mp4",
            },
          ]),
    ].sort(
      (e, t) =>
        (Number(t.h) || 0) - (Number(e.h) || 0) ||
        (Number(t.bw) || 0) - (Number(e.bw) || 0) ||
        (Number(t.size) || 0) - (Number(e.size) || 0),
    ),
    d = new Set(),
    u = [];
  for (const e of c) {
    const t = Number(e.h) || 0,
      a = t > 0 ? String(t) : s.kind + "|" + e.url;
    if (d.has(a)) continue;
    d.add(a);
    const i = Number(e.size) || ("file" === s.kind && Number(s.size)) || 0;
    u.push({
      url: e.url,
      finalUrl: e.finalUrl || e.url,
      audioUrl: e.audioUrl || s.pairAudioUrl || null,
      kind: s.kind,
      ext: e.ext || s.ext || "mp4",
      w: Number(e.w) || Number(s.w) || 0,
      h: t,
      bw: Number(e.bw) || 0,
      fps: Number(e.fps) || 0,
      codecs: e.codecs || "",
      dur: Number(s.dur) || 0,
      size: i,
      sizeText: s.isLive
        ? "Live capture"
        : i
          ? (l ? "~" : "") + overlayFmtSize(i)
          : "Size varies",
      isLive: !!s.isLive,
      liveVariantIdx: Number(e.liveVariantIdx) || 0,
      dashSegs: Array.isArray(e.dashSegs) ? e.dashSegs : null,
      dashAudioSegs: Array.isArray(e.dashAudioSegs) ? e.dashAudioSegs : null,
      reqHeaders: s.reqHeaders || null,
      docUrl: s.docUrl || r,
      label: overlayFmtResLabel(t, s.kind, s.isLive),
      proOnly: !o && t > n,
    });
  }
  return {
    ok: u.length > 0,
    error: u.length
      ? ""
      : "No downloadable video stream detected on this player.",
    title: s.title || (e && e.title) || "video",
    resolutions: u,
    credits: a,
  };
}
async function handleOverlayStartDownload(e, t) {
  if ((await gateReady, privacyOn || decoySession))
    return {
      ok: !1,
      error: "Extension is locked.",
      credits: await SnaglyCredits.snapshot().catch(() => null),
    };
  const a = (t && t.option) || null,
    r = (t && isWeb(t.pageUrl) && t.pageUrl) || (e && e.url) || "";
  if (!a || !isWeb(a.url))
    return {
      ok: !1,
      error: "Invalid video option.",
      credits: await SnaglyCredits.snapshot().catch(() => null),
    };
  const i = await SavePrefs.get(),
    s = SavePrefs.sanitizeMediaExt(a.ext || "mp4", "mp4"),
    o = a.isLive
      ? "LIVE"
      : a.h
        ? a.h >= 2160
          ? "4K"
          : a.h + "p"
        : a.label || "",
    n = hostOfUrl(r || a.url),
    l = cleanName((t && t.title) || (e && e.title) || "video"),
    c = SavePrefs.formatName(
      i.template,
      {
        title: l,
        resolution: o,
        quality: o,
        host: n,
        site: n,
        ext: s,
        url: a.url,
      },
      i,
    ),
    d = {
      id: "j" + Date.now(),
      kind: ["file", "hls", "dash"].includes(a.kind) ? a.kind : "hls",
      ext: s,
      url: a.url,
      finalUrl: a.finalUrl || a.url,
      audioUrl: a.audioUrl || null,
      expectedDur: Math.round(num(a.dur)),
      dashSegs: Array.isArray(a.dashSegs) ? a.dashSegs : null,
      dashAudioSegs: Array.isArray(a.dashAudioSegs) ? a.dashAudioSegs : null,
      liveVariantIdx: Number(a.liveVariantIdx) || 0,
      reqHeaders: a.reqHeaders || getCapturedHeaders(a.url) || null,
      docUrl: a.docUrl || r,
      srcHeight: Number(a.h) || 0,
      srcWidth: Number(a.w) || 0,
      codecs: a.codecs || "",
      wantedQuality: Number(a.h) || 1080,
      resolution: o,
      label:
        o || ("hls" === a.kind ? "HLS" : "dash" === a.kind ? "DASH" : "Video"),
      isLive: !!a.isLive,
      size: num(a.size),
      title: l,
      name: c + "." + s,
      fallbackName: c + "." + s,
      conc: CONFIG.CONNECTIONS || 8,
    };
  return {
    ...((await startJob({
      job: d,
      tabId: e.id,
      srcUrl: r,
      allowDuplicate: !!t.allowDuplicate,
    })) || { ok: !1 }),
    credits: await SnaglyCredits.snapshot().catch(() => null),
  };
}
(() => {
  const IDS = ["sn-a", "sn-b"];
  const M = [
    "https://player.vimeo.com/*",
    "https://vimeo.com/*",
    "https://www.vimeo.com/*",
    "https://*.vimeo.com/*",
  ];
  const defs = () => [
    {
      id: IDS[0],
      matches: M,
      js: ["m7/c3.js"],
      runAt: "document_start",
      allFrames: !0,
      world: "MAIN",
      persistAcrossSessions: !0,
    },
    {
      id: IDS[1],
      matches: M,
      js: ["m7/g5.js"],
      runAt: "document_start",
      allFrames: !0,
      persistAcrossSessions: !0,
    },
  ];
  async function ensure(fresh) {
    try {
      if (!chrome.scripting || !chrome.scripting.registerContentScripts) return;
      if (fresh)
        await chrome.scripting
          .unregisterContentScripts({ ids: IDS })
          .catch(() => {});
      const have = new Set(
        (
          await chrome.scripting
            .getRegisteredContentScripts({ ids: IDS })
            .catch(() => [])
        ).map((x) => x.id),
      );
      const todo = defs().filter((d) => !have.has(d.id));
      if (todo.length) await chrome.scripting.registerContentScripts(todo);
    } catch {}
  }
  ensure(!1);
  chrome.runtime.onInstalled.addListener(() => {
    ensure(!0);
  });
  chrome.runtime.onStartup.addListener(() => {
    ensure(!1);
  });
})();

const overlayCardCache = new Map(),
  overlayCardInflight = new Map();
function overlayCardSleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
function overlayCardNudge() {
  try {
    document.querySelectorAll("video").forEach((v) => {
      try {
        v.muted = !0;
        v.preload = "auto";
        const p = v.play();
        p && p.catch && p.catch(() => {});
      } catch {}
    });
  } catch {}
}
async function overlayResolveViaCardLink(link, srcTab, cardDur) {
  let u, su;
  try {
    u = new URL(link);
    su = new URL((srcTab && srcTab.url) || "");
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  if (
    BlockedSites.matchUrl(u.href) ||
    BlockedSites.evaluate({ tabUrl: u.href }).blocked
  )
    return null;
  const key = overlayNormTabUrl(u.href),
    hit = overlayCardCache.get(key);
  if (hit && Date.now() - hit.at < 3e5) return hit.value;
  if (overlayCardInflight.has(key)) return overlayCardInflight.get(key);
  if (overlayCardInflight.size >= 2) return null;
  const job = (async () => {
    let tab = null;
    try {
      const quick = await overlayResolveFromHtml(u.href, cardDur).catch(
        () => null,
      );
      if (quick && quick.entries.some((x) => x && !x.audio)) {
        overlayCardCache.set(key, { at: Date.now(), value: quick });
        return quick;
      }
      tab = await snOpenHiddenTab("about:blank");
      if (!tab || tab.id == null) return null;
      try {
        globalThis.__csRegisterBulkSniffTab &&
          globalThis.__csRegisterBulkSniffTab(tab.id, !0);
      } catch {}
      try {
        await chrome.tabs.update(tab.id, { muted: !0 });
      } catch {}
      await chrome.tabs.update(tab.id, { url: u.href });
      const t0 = Date.now();
      let entries = [],
        title = "",
        nudged = !1,
        final = u.href;
      while (Date.now() - t0 < 15e3) {
        await overlayCardSleep(1500);
        const cur = await chrome.tabs.get(tab.id).catch(() => null);
        if (!cur) break;
        if (cur.title && cur.title !== cur.url) title = cur.title.trim();
        if (cur.url && /^https?:/i.test(cur.url)) final = cur.url;
        if ("complete" !== cur.status && Date.now() - t0 < 9e3) continue;
        if (!nudged && Date.now() - t0 > 4e3) {
          nudged = !0;
          chrome.scripting
            .executeScript({
              target: { tabId: tab.id, allFrames: !0 },
              func: overlayCardNudge,
            })
            .catch(() => {});
        }
        entries = await overlayResolveTabEntries(
          { ...cur, url: final },
          { pageUrl: final },
        ).catch(() => []);
        if (entries.some((x) => x && !x.audio)) break;
      }
      const value = { entries: entries || [], title, url: final };
      if (value.entries.some((x) => x && !x.audio)) {
        overlayCardCache.set(key, { at: Date.now(), value });
        overlayCardCache.size > 20 &&
          overlayCardCache.delete(overlayCardCache.keys().next().value);
      }
      return value;
    } catch {
      return null;
    } finally {
      if (tab && tab.id != null) {
        try {
          globalThis.__csRegisterBulkSniffTab &&
            globalThis.__csRegisterBulkSniffTab(tab.id, !1);
        } catch {}
        chrome.tabs.remove(tab.id).catch(() => {});
      }
    }
  })();
  overlayCardInflight.set(key, job);
  job.finally(() => overlayCardInflight.delete(key));
  return job;
}

function overlayDurOk(dur, want) {
  return !want || !dur || Math.abs(dur - want) <= Math.max(3, want * 0.08);
}
async function overlayResolveFromHtml(pageUrl, cardDur) {
  const res = await fetch(pageUrl, {
    credentials: "include",
    cache: "no-store",
    signal: AbortSignal.timeout(8e3),
  });
  if (!res.ok) return null;
  const raw = (await res.text()).slice(0, 3e6);
  const txt = raw
    .replace(/\\\//g, "/")
    .replace(/\\u0026/gi, "&")
    .replace(/\\u002F/gi, "/")
    .replace(/&amp;/g, "&");
  const found = new Set(),
    add = (x) => {
      try {
        const h = new URL(x, pageUrl).href;
        /^https?:/i.test(h) && found.add(h);
      } catch {}
    };
  for (const m of txt.matchAll(
    /https?:\/\/[^\s"'<>\\)]+?\.(?:m3u8|mp4|webm|mov|m4v)(?:\?[^\s"'<>\\)]*)?/gi,
  ))
    add(m[0]);
  for (const m of txt.matchAll(/<(?:source|video)[^>]+src=["']([^"']+)["']/gi))
    add(m[1]);
  for (const m of txt.matchAll(
    /<meta[^>]+(?:og:video(?::url|:secure_url)?|twitter:player:stream)["'][^>]*content=["']([^"']+)["']/gi,
  ))
    add(m[1]);
  const d = new Map();
  for (const url of found) {
    if (d.size >= 24) break;
    if (BlockedSites.evaluate({ tabUrl: pageUrl, streamUrl: url }).blocked)
      continue;
    if (Detect.isJunk(url, pageUrl) || Detect.isPreview(url)) continue;
    const c = Detect.classify(url, "");
    if (!c || c.audio) continue;
    d.set(url, {
      url,
      kind: c.kind,
      ext: c.ext || "mp4",
      audio: !1,
      size: 0,
      t: Date.now(),
      hintLabel: "",
      thumb: "",
      dur: 0,
      fromDom: !0,
      fromCluster: !0,
      manual: !0,
      docUrl: pageUrl,
    });
  }
  try {
    for (const k of await overlayKvsVariantsForTab(pageUrl)) {
      if (
        d.has(k.url) ||
        BlockedSites.evaluate({ tabUrl: pageUrl, streamUrl: k.url }).blocked
      )
        continue;
      d.set(k.url, {
        url: k.url,
        kind: "file",
        ext: "mp4",
        audio: !1,
        size: 0,
        t: Date.now(),
        hintLabel: k.label || (k.tier ? k.tier + "p" : ""),
        dur: 0,
        fromDom: !0,
        fromCluster: !0,
        manual: !0,
        docUrl: pageUrl,
      });
    }
  } catch {}
  const h = [...d.values()];
  if (!h.length) return null;
  const l = { players: [], sources: [], pageThumb: "", vimeoRefs: [] };
  await prepareProbeHeaders(pageUrl, h).catch(() => {});
  const f = overlayGroupAndScore(
    (
      await Promise.all(
        h.map((e) => overlayAnalyzeStream(e, l, pageUrl).catch(() => null)),
      )
    ).filter(Boolean),
    l,
    pageUrl,
  );
  const entries = f
    .filter((e) => overlayDurOk(Number(e.dur) || 0, cardDur))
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
      docUrl: e.docUrl || pageUrl,
      pairAudioUrl: e.pairAudioUrl || null,
      reqHeaders: e.reqHeaders || null,
      activePlayer: !1,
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
  if (!entries.length) return null;
  const tm = raw.match(/<title[^>]*>([^<]{1,300})<\/title>/i);
  return {
    entries,
    title: tm
      ? tm[1]
          .replace(/&amp;/g, "&")
          .replace(/&#0?39;|&apos;/g, "'")
          .replace(/&quot;/g, '"')
          .trim()
      : "",
    url: pageUrl,
  };
}

let snHidWin = null,
  snHidKeep = null,
  snHidTimer = null,
  snHidBusy = Promise.resolve();
function snHidSweep() {
  (clearTimeout(snHidTimer),
    (snHidTimer = setTimeout(async () => {
      try {
        if (null == snHidWin) return;
        const e = await chrome.tabs.query({ windowId: snHidWin });
        if (e.length <= 1) {
          const e = snHidWin;
          ((snHidWin = null),
            (snHidKeep = null),
            await chrome.windows.remove(e).catch(() => {}));
        } else snHidSweep();
      } catch {
        ((snHidWin = null), (snHidKeep = null));
      }
    }, 2e4)));
}
chrome.windows.onRemoved.addListener((e) => {
  e === snHidWin && ((snHidWin = null), (snHidKeep = null));
});
chrome.tabs.onRemoved.addListener((e, t) => {
  null != snHidWin &&
    t &&
    t.windowId === snHidWin &&
    e !== snHidKeep &&
    snHidSweep();
});
async function snOpenHiddenTab(url) {
  const run = async () => {
    clearTimeout(snHidTimer);
    try {
      if (
        null != snHidWin &&
        !(await chrome.windows.get(snHidWin).catch(() => null))
      )
        ((snHidWin = null), (snHidKeep = null));
      if (null == snHidWin) {
        const w = await chrome.windows.create({
          url: "about:blank",
          state: "minimized",
          focused: !1,
        });
        ((snHidWin = w.id),
          (snHidKeep = w.tabs && w.tabs[0] ? w.tabs[0].id : null));
      }
      return await chrome.tabs.create({ windowId: snHidWin, url, active: !1 });
    } catch {}
    return chrome.tabs.create({ url, active: !1 });
  };
  const p = snHidBusy.then(run, run);
  snHidBusy = p.catch(() => {});
  return p;
}
