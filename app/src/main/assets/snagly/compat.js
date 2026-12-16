/* Snagly Android/GeckoView compatibility layer.
   Fills in Chrome-only APIs that GeckoView (Firefox for Android) does not have:
   sidePanel, offscreen, runtime.getContexts, contextMenus, notifications, idle,
   windows.create and downloads (saved natively via the app's native-messaging bridge). */
(function () {
  'use strict';
  var g = globalThis;
  if (g.__snaglyCompat) return;
  g.__snaglyCompat = true;
  var C = g.chrome, B = g.browser || g.chrome;
  if (!C || !C.runtime) return;
  var IS_BG = /_generated_background_page\.html$/.test(location.pathname);
  var IS_FRAME = window !== window.top;

  function def(o, k, v) {
    try { Object.defineProperty(o, k, { value: v, configurable: true, writable: true, enumerable: true }); }
    catch (e) { try { o[k] = v; } catch (e2) {} }
  }
  function ensureNs(name, impl) {
    [C, B].forEach(function (root, i) {
      if (i === 1 && B === C) return;
      if (!root[name]) { def(root, name, impl); return; }
      for (var k in impl) if (!(k in root[name])) def(root[name], k, impl[k]);
    });
  }
  function ev() {
    var s = new Set();
    return {
      addListener: function (f) { s.add(f); },
      removeListener: function (f) { s.delete(f); },
      hasListener: function (f) { return s.has(f); },
      _fire: function (a) { s.forEach(function (f) { try { f(a); } catch (e) { console.error(e); } }); }
    };
  }
  function res(v, cb) { if (typeof cb === 'function') { try { cb(v); } catch (e) {} } return Promise.resolve(v); }
  function msg(m) {
    return new Promise(function (r) {
      try { C.runtime.sendMessage(m, function (x) { void C.runtime.lastError; r(x); }); } catch (e) { r(undefined); }
    });
  }
  function call(kind, op, args) {
    return msg({ __compat: kind, op: op, args: args }).then(function (r) {
      if (!r) throw new Error('compat bridge unavailable');
      if (!r.ok) throw new Error(r.e);
      return r.v;
    });
  }

  /* ---- simple stubs ---- */
  var P = function () { return Promise.resolve(); };
  ensureNs('sidePanel', { open: P, close: P, setOptions: P, setPanelBehavior: P, getOptions: function () { return Promise.resolve({}); }, onOpened: ev(), onClosed: ev() });
  ensureNs('contextMenus', {
    create: function (o, cb) { if (typeof cb === 'function') cb(); return o && o.id != null ? o.id : 1; },
    update: function (i, o, cb) { return res(undefined, cb); },
    remove: function (i, cb) { return res(undefined, cb); },
    removeAll: function (cb) { return res(undefined, cb); },
    onClicked: ev()
  });
  ensureNs('notifications', {
    create: function (a, b, c) { var cb = typeof a === 'string' ? c : b; return res(typeof a === 'string' ? a : 'n' + Date.now(), cb); },
    clear: function (i, cb) { return res(true, cb); },
    update: function (i, o, cb) { return res(true, cb); },
    getAll: function (cb) { return res({}, cb); },
    onClicked: ev(), onClosed: ev(), onButtonClicked: ev()
  });
  ensureNs('idle', {
    queryState: function (s, cb) { return res('active', cb); },
    setDetectionInterval: function () {},
    onStateChanged: ev()
  });
  var fakeWin = { id: 1, focused: true, type: 'normal', state: 'normal', incognito: false, alwaysOnTop: false };
  ensureNs('windows', {
    WINDOW_ID_NONE: -1, WINDOW_ID_CURRENT: -2,
    create: function (o, cb) {
      o = o || {};
      var url = Array.isArray(o.url) ? o.url[0] : o.url;
      return B.tabs.create({ url: url || 'about:blank' }).then(function (t) {
        var w = Object.assign({ tabs: [t] }, fakeWin); if (cb) cb(w); return w;
      });
    },
    getLastFocused: function (a, cb) { return res(fakeWin, typeof a === 'function' ? a : cb); },
    getCurrent: function (a, cb) { return res(fakeWin, typeof a === 'function' ? a : cb); },
    get: function (id, a, cb) { return res(fakeWin, typeof a === 'function' ? a : cb); },
    update: function (id, o, cb) { return res(fakeWin, cb); },
    onFocusChanged: ev(), onRemoved: ev(), onCreated: ev()
  });

  /* ---- offscreen document emulation (hidden iframe inside the background page) ---- */
  var frame = null;
  function offCreate(o) {
    return new Promise(function (ok, bad) {
      if (frame) return bad(new Error('Only a single offscreen document may be created.'));
      frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;border:0;visibility:hidden';
      frame.addEventListener('load', function () { ok(); }, { once: true });
      setTimeout(ok, 10000);
      frame.src = C.runtime.getURL(o.url);
      (document.body || document.documentElement).appendChild(frame);
    });
  }
  function offClose() { if (frame) { frame.remove(); frame = null; } return Promise.resolve(); }
  function offCtx() { return frame ? [{ contextType: 'OFFSCREEN_DOCUMENT', documentUrl: frame.src }] : []; }
  function offHandle(op, a) {
    if (op === 'create') return offCreate(a[0] || {});
    if (op === 'close') return offClose();
    if (op === 'has') return Promise.resolve(!!frame);
    return Promise.resolve(offCtx());
  }
  ensureNs('offscreen', {
    createDocument: function (o) { return IS_BG ? offHandle('create', [o]) : call('off', 'create', [o]); },
    closeDocument: function () { return IS_BG ? offHandle('close', []) : call('off', 'close', []); },
    hasDocument: function () { return IS_BG ? offHandle('has', []) : call('off', 'has', []); }
  });
  if (!C.runtime.getContexts) {
    def(C.runtime, 'getContexts', function () { return IS_BG ? offHandle('ctx', []) : call('off', 'ctx', []); });
  }

  /* keep the event page alive while jobs run */
  if (IS_BG) {
    setInterval(function () { try { B.runtime.getPlatformInfo(); } catch (e) {} }, 15000);
    C.runtime.onConnect.addListener(function (p) { if (p.name === 'compat-keepalive') p.onDisconnect.addListener(function () {}); });
  } else if (IS_FRAME) {
    (function keep() {
      try {
        var p = C.runtime.connect({ name: 'compat-keepalive' });
        p.onDisconnect.addListener(function () { void C.runtime.lastError; setTimeout(keep, 2000); });
      } catch (e) {}
    })();
  }

  /* ---- downloads (always routed to the native app bridge) ---- */
  var dlEvents = { onCreated: ev(), onChanged: ev(), onErased: ev(), onDeterminingFilename: ev() };
  var items = new Map(), ctrls = new Map(), nextId = 1;

  function emit(name, data) { dlEvents[name]._fire(data); msg({ __compat: 'dlev', name: name, data: data }); }
  function pub(it) { var o = {}; for (var k in it) if (k.charAt(0) !== '_') o[k] = it[k]; return o; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function nat(m) {
    return B.runtime.sendNativeMessage('browser', m).then(function (r) {
      if (r && r.error) throw new Error(r.error);
      return r || {};
    });
  }
  function b64(blob) {
    return new Promise(function (r, j) {
      var fr = new FileReader();
      fr.onload = function () { r(String(fr.result).split(',')[1] || ''); };
      fr.onerror = j; fr.readAsDataURL(blob);
    });
  }
  function baseName(u) {
    try { return decodeURIComponent(new URL(u).pathname.split('/').pop()) || 'download'; } catch (e) { return 'download'; }
  }
  function setState(it, state, extra) {
    var prev = it.state; it.state = state;
    var d = { id: it.id, state: { previous: prev, current: state } };
    if (extra) for (var k in extra) { d[k] = { current: extra[k] }; it[k] = extra[k]; }
    emit('onChanged', d);
  }
  function dlStart(o) {
    var it = {
      id: nextId++, url: o.url, finalUrl: o.url, referrer: '',
      filename: o.filename ? String(o.filename).split(/[\\/]/).pop() : baseName(o.url),
      incognito: false, danger: 'safe', mime: '', startTime: new Date().toISOString(),
      state: 'in_progress', paused: false, canResume: false, exists: false,
      bytesReceived: 0, totalBytes: -1, fileSize: -1, byExtensionId: C.runtime.id
    };
    items.set(it.id, it);
    emit('onCreated', pub(it));
    setTimeout(function () { dlRun(it, o); }, 60);
    return it.id;
  }
  async function dlRun(it, o) {
    var ctrl = new AbortController(); ctrls.set(it.id, ctrl);
    var outId = null;
    try {
      var init = { signal: ctrl.signal, credentials: 'include', redirect: 'follow' };
      if (o.method === 'POST') { init.method = 'POST'; if (o.body) init.body = o.body; }
      if (o.headers && o.headers.length) { init.headers = {}; o.headers.forEach(function (h) { init.headers[h.name] = h.value; }); }
      var r = await fetch(o.url, init);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var len = parseInt(r.headers.get('content-length'), 10);
      it.mime = (r.headers.get('content-type') || '').split(';')[0];
      it.totalBytes = isFinite(len) ? len : -1;
      var op = await nat({ op: 'open', name: it.filename, mime: it.mime });
      outId = op.id; it.filename = op.path || it.filename; it.exists = true;
      var reader = r.body.getReader(), parts = [], size = 0;
      for (;;) {
        while (it.paused && !ctrl.signal.aborted) await sleep(300);
        var step = await reader.read();
        if (step.done) break;
        parts.push(step.value); size += step.value.length; it.bytesReceived += step.value.length;
        if (size >= 524288) { await nat({ op: 'chunk', id: outId, b64: await b64(new Blob(parts)) }); parts = []; size = 0; }
      }
      if (size) await nat({ op: 'chunk', id: outId, b64: await b64(new Blob(parts)) });
      await nat({ op: 'close', id: outId }); outId = null;
      setState(it, 'complete', { fileSize: it.bytesReceived, endTime: new Date().toISOString(), exists: true, filename: it.filename });
    } catch (e) {
      if (outId) nat({ op: 'abort', id: outId }).catch(function () {});
      it.exists = false;
      setState(it, 'interrupted', { error: ctrl.signal.aborted ? 'USER_CANCELED' : 'NETWORK_FAILED', endTime: new Date().toISOString() });
      console.warn('[compat.downloads]', e);
    } finally { ctrls.delete(it.id); }
  }
  function match(it, q) {
    if (q.id != null && it.id !== q.id) return false;
    if (q.state && it.state !== q.state) return false;
    if (q.url && it.url !== q.url) return false;
    if (q.urlRegex && !new RegExp(q.urlRegex).test(it.url)) return false;
    if (q.filename && it.filename !== q.filename) return false;
    if (q.filenameRegex && !new RegExp(q.filenameRegex).test(it.filename)) return false;
    if (q.exists != null && it.exists !== q.exists) return false;
    if (q.query && q.query.length) {
      var s = (it.url + ' ' + it.filename).toLowerCase();
      for (var i = 0; i < q.query.length; i++) {
        var t = String(q.query[i]).toLowerCase();
        if (t.charAt(0) === '-' ? s.indexOf(t.slice(1)) >= 0 : s.indexOf(t) < 0) return false;
      }
    }
    return true;
  }
  function dlHandle(op, a) {
    var it, out = [], ids = [];
    switch (op) {
      case 'download': return Promise.resolve(dlStart(a[0] || {}));
      case 'search':
        items.forEach(function (x) { if (match(x, a[0] || {})) out.push(pub(x)); });
        if (a[0] && a[0].limit) out = out.slice(0, a[0].limit);
        return Promise.resolve(out);
      case 'cancel': if (ctrls.get(a[0])) ctrls.get(a[0]).abort(); return Promise.resolve();
      case 'pause': it = items.get(a[0]); if (it) { it.paused = true; emit('onChanged', { id: it.id, paused: { previous: false, current: true } }); } return Promise.resolve();
      case 'resume': it = items.get(a[0]); if (it) { it.paused = false; emit('onChanged', { id: it.id, paused: { previous: true, current: false } }); } return Promise.resolve();
      case 'erase':
        items.forEach(function (x, id) { if (match(x, a[0] || {})) ids.push(id); });
        ids.forEach(function (id) { items.delete(id); emit('onErased', id); });
        return Promise.resolve(ids);
      case 'removeFile': it = items.get(a[0]); if (it) it.exists = false; return Promise.resolve();
      case 'show': case 'showDefaultFolder': case 'open':
        return nat({ op: 'show' }).then(function () {}, function () {});
      default: return Promise.resolve();
    }
  }
  if (IS_BG) {
    C.runtime.onMessage.addListener(function (m, s, send) {
      if (!m || !m.__compat || m.__compat === 'dlev') return;
      var p = m.__compat === 'off' ? offHandle(m.op, m.args || []) : m.__compat === 'dl' ? dlHandle(m.op, m.args || []) : null;
      if (!p) return;
      p.then(function (v) { send({ ok: true, v: v }); }, function (e) { send({ ok: false, e: String((e && e.message) || e) }); });
      return true;
    });
  } else {
    C.runtime.onMessage.addListener(function (m) {
      if (m && m.__compat === 'dlev' && dlEvents[m.name]) dlEvents[m.name]._fire(m.data);
    });
  }
  function wrap(op) {
    return function () {
      var a = [].slice.call(arguments), cb = typeof a[a.length - 1] === 'function' ? a.pop() : null;
      var p = IS_BG ? dlHandle(op, a) : call('dl', op, a);
      p.catch(function () {});
      if (cb) p.then(function (v) { cb(v); }, function () { cb(undefined); });
      return p;
    };
  }
  var dls = {
    download: wrap('download'), search: wrap('search'), cancel: wrap('cancel'), pause: wrap('pause'),
    resume: wrap('resume'), erase: wrap('erase'), removeFile: wrap('removeFile'),
    show: wrap('show'), showDefaultFolder: wrap('showDefaultFolder'), open: wrap('open'),
    acceptDanger: function (i, cb) { return res(undefined, cb); },
    setShelfEnabled: function () {}, setUiOptions: function () { return Promise.resolve(); },
    getFileIcon: function () { return Promise.reject(new Error('unsupported')); },
    onCreated: dlEvents.onCreated, onChanged: dlEvents.onChanged, onErased: dlEvents.onErased,
    onDeterminingFilename: dlEvents.onDeterminingFilename
  };
  def(C, 'downloads', dls);
  if (B !== C) def(B, 'downloads', dls);
})();
