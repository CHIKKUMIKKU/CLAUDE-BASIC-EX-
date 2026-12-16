(() => {
  "use strict";

  if (window.__mvdVimeoC3) return;
  window.__mvdVimeoC3 = true;

  const DEBUG = false;
  const log = (...a) => { if (DEBUG) try { console.debug("[c3]", ...a); } catch {} };

  const CONFIG_URL_RE = /(?:player\.vimeo\.com\/video\/\d+(?:\/[a-z0-9_-]+)?\/config|vimeo\.com\/(?:video\/\d+(?:\/[a-z0-9_-]+)?\/config|api\/v2\/video\/\d+|.*clip_page_config)|api\.vimeo\.com\/videos\/\d+)/i;
  const BACKOFF_MS = [0, 25, 50, 100, 200, 400, 800, 1200, 2000, 3000, 5000];
  const MAX_CACHE = 40;

  const origParse = JSON.parse;
  const targetOrigin = location.origin && location.origin !== "null" ? location.origin : "*";
  const sent = new Map();

  const isHttp = (u) => typeof u === "string" && /^https?:\/\//i.test(u);
  const clone = (x) => { try { return origParse(JSON.stringify(x)); } catch { return null; } };
  const unescapeText = (s) => String(s || "")
    .replace(/\\u0026/gi, "&")
    .replace(/\\u002F/gi, "/")
    .replace(/\\x2F/gi, "/")
    .replace(/\\u003A/gi, ":")
    .replace(/\\x3A/gi, ":")
    .replace(/\\u003F/gi, "?")
    .replace(/\\u003D/gi, "=")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&");

  function extractIdFromUrl(u) {
    if (typeof u !== "string" || !u) return "";
    const m = /\/videos?\/(\d{5,14})(?:[/?#]|$)/i.exec(u) ||
              /[?&](?:clip_id|video_id)=(\d{5,14})/i.exec(u) ||
              /^https?:\/\/(?:www\.)?vimeo\.com\/(?:channels\/[^/]+\/|groups\/[^/]+\/videos\/|(?:album|showcase)\/\d+\/video\/|manage\/videos\/|video\/|[^/]+\/review\/|event\/|ondemand\/[^/]+\/)?(\d{5,14})(?:[/?#]|$)/i.exec(u);
    return m ? (m[1] || m[2] || "") : "";
  }

  function formatStreamGroup(group) {
    if (!group || typeof group !== "object") return null;
    const url = isHttp(group.url) ? group.url : (isHttp(group.default) ? group.default : null);
    if (!group.cdns || typeof group.cdns !== "object") return url ? { url } : null;
    const cdns = {};
    for (const [name, cdn] of Object.entries(group.cdns)) {
      if (cdn && (typeof cdn.url === "string" || typeof cdn.avc_url === "string")) {
        cdns[name] = { url: cdn.url || null, avcUrl: cdn.avc_url || null };
      }
    }
    return url || Object.keys(cdns).length > 0
      ? { ...(url ? { url } : {}), defaultCdn: group.default_cdn || null, cdns }
      : null;
  }

  function unwrap(o, depth = 0) {
    if (!o || typeof o !== "object" || depth > 5) return null;
    if (o.clip && o.player && typeof o.player === "object") {
      const inner = unwrap(o.player, depth + 1) || o.player;
      const mergedVideo = Object.assign({}, o.clip, inner.video || {});
      return Object.assign({}, inner, {
        video: mergedVideo,
        config_url: inner.config_url || o.player.config_url || o.config_url || null,
      });
    }
    if (o.video && (o.request || o.video.files || o.files || isHttp(o.config_url))) return o;
    if ((o.request && o.request.files) || o.files) return o;
    if (isHttp(o.config_url) && /vimeo\.com/i.test(o.config_url)) return o;
    return unwrap(o.clip_page_config, depth + 1) ||
           unwrap(o.playerConfig, depth + 1) ||
           unwrap(o.player, depth + 1) ||
           unwrap(o.v, depth + 1) ||
           unwrap(o.props?.pageProps, depth + 1) ||
           unwrap(o.data, depth + 1);
  }

  function buildPayload(config, sourceUrl) {
    const root = unwrap(config);
    if (!root) return null;
    const req = root.request || {};
    const vid = root.video || root.clip || root;
    const files = vid.files || req.files || root.files || {};

    const hlsObj = formatStreamGroup(files.hls);
    const dashObj = formatStreamGroup(files.dash);
    const progressive = Array.isArray(files.progressive) ? clone(files.progressive) || [] : [];

    const firstHlsUrl = hlsObj?.url || Object.values(hlsObj?.cdns || {})[0]?.url || Object.values(hlsObj?.cdns || {})[0]?.avcUrl || "";
    const firstDashUrl = dashObj?.url || Object.values(dashObj?.cdns || {})[0]?.url || "";
    const cfgUrl = (isHttp(root.config_url) ? root.config_url : "") || (isHttp(sourceUrl) && CONFIG_URL_RE.test(sourceUrl) ? sourceUrl : "") || "";

    let videoId = vid.id || vid.clip_id || root.clip_id || (/^\d{5,14}$/.test(String(root.id || "")) ? root.id : "") || "";
    if (!videoId) {
      videoId = extractIdFromUrl(cfgUrl) ||
                extractIdFromUrl(sourceUrl) ||
                extractIdFromUrl(firstHlsUrl) ||
                extractIdFromUrl(firstDashUrl) ||
                extractIdFromUrl(progressive[0]?.url || "") ||
                (/(^|\.)vimeo\.com$/i.test(location.hostname) ? extractIdFromUrl(location.href) : "");
    }
    if (!videoId && !cfgUrl) return null;

    const tracksSrc = Array.isArray(req.text_tracks)
      ? req.text_tracks
      : Array.isArray(vid.text_tracks) ? vid.text_tracks : [];

    const payload = {
      video: {
        id: videoId ? String(videoId) : "",
        title: vid.title || vid.name || root.title || null,
        duration: Number(vid.duration ?? root.duration) || 0,
        width: vid.width || vid.video_width || null,
        height: vid.height || vid.video_height || null,
        fps: vid.fps || null,
        thumbnailUrl: vid.thumbnail_url || vid.thumbnail || vid.thumbs?.base || null,
        liveEvent: vid.live_event || null,
        hash: vid.unlisted_hash || root.unlisted_hash || null,
      },
      files: {
        hls: hlsObj,
        dash: dashObj,
        progressive,
      },
      textTracks: tracksSrc
        .filter((t) => typeof t?.url === "string" && (isHttp(t.url) || t.url.startsWith("/")))
        .map((t) => ({
          id: t.id || null,
          lang: t.lang || null,
          label: t.label || null,
          kind: t.kind || null,
          url: t.url.startsWith("/") ? "https://player.vimeo.com" + t.url : t.url,
        })),
      configUrl: cfgUrl || (isHttp(sourceUrl) ? sourceUrl : null),
    };

    const hasStreams =
      payload.files.hls || payload.files.dash ||
      payload.files.progressive.length > 0 || payload.textTracks.length > 0;
    const hasConfigUrl = isHttp(payload.configUrl) && CONFIG_URL_RE.test(payload.configUrl);
    return (hasStreams || hasConfigUrl) ? payload : null;
  }

  function signature(p) {
    const first =
      p.files.progressive[0]?.url ||
      Object.values(p.files.hls?.cdns || {})[0]?.url ||
      p.files.hls?.url ||
      Object.values(p.files.dash?.cdns || {})[0]?.url ||
      p.files.dash?.url || "";
    return p.files.progressive.length + "|" + (p.files.hls ? 1 : 0) + (p.files.dash ? 1 : 0) + "|" + first + "|" + (p.configUrl || "");
  }

  function post(payload) {
    try {
      window.postMessage(
        { source: "mvd-vimeo-main", type: "vimeo-player-config", payload, title: payload.video.title },
        targetOrigin
      );
    } catch {}
  }

  function extractAndSendConfig(config, sourceUrl = "", via = "") {
    try {
      const payload = buildPayload(config, sourceUrl);
      if (!payload) return false;
      const key = payload.video.id || payload.configUrl;
      if (!key) return false;
      const sig = signature(payload);
      const prev = sent.get(key);
      if (prev && prev.sig === sig) return true;
      sent.set(key, { sig, payload });
      if (sent.size > MAX_CACHE) sent.delete(sent.keys().next().value);
      log("captured", key, payload.video.title, "via", via);
      post(payload);
      return true;
    } catch {
      return false;
    }
  }

  function maybeConfig(data, via, url) {
    try {
      if (!data || typeof data !== "object") return;
      if (Array.isArray(data)) {
        if (data.length <= 12) {
          for (const item of data) {
            if (item && typeof item === "object" && !Array.isArray(item)) maybeConfig(item, via, url);
          }
        }
        return;
      }
      if (!(data.video || data.request || data.player || data.v || data.clip_page_config || data.playerConfig || data.config_url || data.props || (data.clip && data.player))) return;
      extractAndSendConfig(data, url || "", via);
    } catch {}
  }

  function urlOf(input) {
    try {
      if (typeof input === "string") return input;
      if (input instanceof URL) return input.href;
      if (input && typeof input.url === "string") return input.url;
    } catch {}
    return "";
  }

  if (typeof window.fetch === "function") {
    const origFetch = window.fetch;
    window.fetch = function (...args) {
      const p = origFetch.apply(this, args);
      try {
        const u = urlOf(args[0]);
        if (CONFIG_URL_RE.test(u)) {
          p.then((res) => {
            if (res && res.ok) res.clone().json().then((d) => maybeConfig(d, "fetch", u)).catch(() => {});
          }).catch(() => {});
        }
      } catch {}
      return p;
    };
  }

  if (window.Response?.prototype?.json) {
    const origJson = Response.prototype.json;
    Response.prototype.json = function () {
      const p = origJson.apply(this, arguments);
      try { p.then((d) => maybeConfig(d, "response.json", this.url)).catch(() => {}); } catch {}
      return p;
    };
  }

  JSON.parse = function () {
    const r = origParse.apply(this, arguments);
    try { if (r && typeof r === "object") maybeConfig(r, "JSON.parse"); } catch {}
    return r;
  };

  if (window.XMLHttpRequest?.prototype) {
    const proto = XMLHttpRequest.prototype;
    const origOpen = proto.open;
    const origSend = proto.send;
    proto.open = function (method, url) {
      try { this._mvdUrl = String(url || ""); } catch {}
      return origOpen.apply(this, arguments);
    };
    proto.send = function () {
      try {
        const xhr = this;
        xhr.addEventListener("loadend", () => {
          try {
            if (xhr.status < 200 || xhr.status >= 300) return;
            const u = xhr._mvdUrl || "";
            if (xhr.responseType === "json") maybeConfig(xhr.response, "xhr.json", u);
            else if ((xhr.responseType === "" || xhr.responseType === "text") && CONFIG_URL_RE.test(u)) {
              maybeConfig(origParse(xhr.responseText || "null"), "xhr.text", u);
            }
          } catch {}
        }, { once: true });
      } catch {}
      return origSend.apply(this, arguments);
    };
  }

  function extractBalancedJson(text, markerRe) {
    const m = markerRe.exec(text);
    if (!m) return null;
    const start = text.indexOf("{", m.index + m[0].length - 1);
    if (start < 0) return null;
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < text.length && i < start + 350000; i++) {
      const ch = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
      } else {
        if (ch === '"') inStr = true;
        else if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth === 0) {
            try { return origParse(text.slice(start, i + 1)); } catch { return null; }
          }
        }
      }
    }
    return null;
  }

  function scanDomAndGlobals() {
    let found = false;
    try {
      const globals = [
        window.playerConfig,
        window.vimeo?.clip_page_config,
        window.vimeo,
        window.VIMEO_CONFIG,
        window.__VIMEO_CONFIG__,
        window.vimeo_config,
        window._vimeoConfig,
        window.__INITIAL_STATE__,
        window.__NEXT_DATA__,
      ];
      for (const g of globals) {
        if (g && extractAndSendConfig(g, location.href, "global")) found = true;
      }

      for (const el of document.querySelectorAll("[data-config-url], [data-vimeo-config-url], [data-player-config]")) {
        const cfgUrl = el.getAttribute("data-config-url") || el.getAttribute("data-vimeo-config-url") || "";
        if (cfgUrl && /vimeo\.com/i.test(cfgUrl)) {
          const vidId = el.getAttribute("data-vimeo-id") || extractIdFromUrl(cfgUrl) || extractIdFromUrl(location.href);
          if (extractAndSendConfig({ video: vidId ? { id: vidId } : undefined, config_url: cfgUrl }, cfgUrl, "dom-attr")) found = true;
        }
        const rawCfg = el.getAttribute("data-player-config");
        if (rawCfg && rawCfg.trim().startsWith("{")) {
          try { if (extractAndSendConfig(origParse(rawCfg), location.href, "dom-json")) found = true; } catch {}
        }
      }

      const nextEl = document.getElementById("__NEXT_DATA__");
      if (nextEl?.textContent) {
        try { if (extractAndSendConfig(origParse(nextEl.textContent), location.href, "__NEXT_DATA__")) found = true; } catch {}
      }

      for (const sc of document.querySelectorAll("script:not([src])")) {
        const txt = sc.textContent || "";
        if (txt.length < 40 || txt.length > 500000) continue;
        if (!/player\.vimeo\.com|clip_page_config|playerConfig|config_url/i.test(txt)) continue;

        if (/(?:window\.)?(?:playerConfig|clip_page_config)\s*=/.test(txt)) {
          const obj = extractBalancedJson(txt, /(?:window\.)?(?:playerConfig|clip_page_config)\s*=\s*\{/);
          if (obj && extractAndSendConfig(obj, location.href, "inline-json")) found = true;
        }

        const clean = unescapeText(txt);
        for (const m of clean.matchAll(/https?:\/\/player\.vimeo\.com\/video\/(\d{5,14})(?:\/[a-z0-9_-]+)?\/config(?:\?[^"'\s<>\\()]*)?/gi)) {
          if (extractAndSendConfig({ video: { id: m[1] }, config_url: m[0] }, m[0], "inline-config-url")) found = true;
        }
        for (const m of clean.matchAll(/"config_url"\s*:\s*"(https?:\/\/[^"]+)"/gi)) {
          const vidId = extractIdFromUrl(m[1]) || extractIdFromUrl(location.href);
          if (extractAndSendConfig({ video: vidId ? { id: vidId } : undefined, config_url: m[1] }, m[1], "inline-json-url")) found = true;
        }
      }
    } catch {}
    return found;
  }

  let timer = null, step = 0, watcher = null, lastGlobalKey = "";

  function currentGlobalKey() {
    try {
      const id = window.playerConfig?.video?.id || window.vimeo?.clip_page_config?.clip?.id || "";
      return location.href + "|" + id;
    } catch {
      return location.href;
    }
  }

  function startWatcher() {
    if (watcher) return;
    watcher = setInterval(() => {
      try {
        const key = currentGlobalKey();
        if (key !== lastGlobalKey) {
          lastGlobalKey = key;
          scanDomAndGlobals();
        }
      } catch {}
    }, 1000);
  }

  function tick() {
    timer = null;
    if (scanDomAndGlobals()) {
      lastGlobalKey = currentGlobalKey();
      startWatcher();
      return;
    }
    if (step >= BACKOFF_MS.length) { startWatcher(); return; }
    timer = setTimeout(tick, BACKOFF_MS[step++]);
  }

  function startPolling() {
    if (timer !== null) return;
    step = 0;
    tick();
  }

  for (const fnName of ["pushState", "replaceState"]) {
    try {
      const orig = history[fnName];
      if (typeof orig === "function") {
        history[fnName] = function () {
          const r = orig.apply(this, arguments);
          setTimeout(() => { startPolling(); }, 80);
          return r;
        };
      }
    } catch {}
  }
  window.addEventListener("popstate", () => setTimeout(startPolling, 80));

  window.addEventListener("message", (event) => {
    if (
      event.source === window &&
      event.data?.source === "mvd-vimeo-bridge" &&
      event.data?.type === "vimeo-request-config"
    ) {
      for (const { payload } of sent.values()) post(payload);
      startPolling();
    }
  });

  startPolling();
})();
