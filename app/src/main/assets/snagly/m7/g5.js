(() => {
  "use strict";
  if (window.__snaglyVimeoStaticBridge) return;
  window.__snaglyVimeoStaticBridge = true;

  const seen = new Set();
  const origin = location.origin && location.origin !== "null" ? location.origin : "*";

  function toRawConfig(p) {
    const v = p.video || {};
    const f = p.files || {};
    const group = (g) => {
      if (!g) return undefined;
      const out = {};
      if (g.url) out.url = g.url;
      if (g.defaultCdn) out.default_cdn = g.defaultCdn;
      if (g.cdns) {
        out.cdns = {};
        for (const [k, c] of Object.entries(g.cdns)) {
          out.cdns[k] = { url: c.url || undefined, avc_url: c.avcUrl || undefined };
        }
      }
      return out;
    };
    return {
      config_url: p.configUrl || undefined,
      video: {
        id: v.id || undefined, title: v.title, duration: v.duration, width: v.width, height: v.height,
        fps: v.fps, thumbnail_url: v.thumbnailUrl, unlisted_hash: v.hash || undefined,
        live_event: v.liveEvent,
      },
      request: {
        files: { progressive: f.progressive || [], hls: group(f.hls), dash: group(f.dash) },
        text_tracks: (p.textTracks || []).map((t) => ({ id: t.id, lang: t.lang, label: t.label, kind: t.kind, url: t.url })),
      },
    };
  }

  window.addEventListener("message", (e) => {
    try {
      if (e.source !== window) return;
      const d = e.data;
      if (!d || d.source !== "mvd-vimeo-main" || d.type !== "vimeo-player-config" || (!d.payload?.video?.id && !d.payload?.configUrl)) return;

      const cfg = toRawConfig(d.payload);
      const sig = (d.payload.video?.id || "") + "|" + (d.payload.configUrl || "") + "|" + JSON.stringify(cfg.request.files).length;
      if (seen.has(sig)) return;
      seen.add(sig);
      if (seen.size > 80) seen.delete(seen.values().next().value);

      chrome.runtime.sendMessage(
        { type: "snagly:vimeoConfig", config: cfg, reqUrl: d.payload.configUrl || "", pageUrl: location.href },
        (res) => {
          if (chrome.runtime.lastError || res === false) seen.delete(sig);
        }
      );
    } catch {}
  });

  const ask = () => window.postMessage({ source: "mvd-vimeo-bridge", type: "vimeo-request-config" }, origin);

  try {
    chrome.runtime.onMessage.addListener((m) => {
      if (m && m.type === "snagly:vimeoRescan") { seen.clear(); ask(); }
    });
  } catch {}
  ask();
  document.addEventListener("DOMContentLoaded", ask, { once: true });
  window.addEventListener("load", ask, { once: true });
  window.addEventListener("popstate", ask);
})();
