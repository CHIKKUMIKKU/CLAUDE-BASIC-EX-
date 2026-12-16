// Snagly: licensing removed. Everything is free, no keys, no server checks.
!(function (e) {
  const FREE = { key: "free", instanceId: "free", valid: !0, checkedAt: Date.now() };
  e.SnaglyLicense = {
    get: async () => FREE,
    isPro: async () => !0,
    activate: async () => ({ ok: !0, license: FREE }),
    recheck: async () => FREE,
    deactivate: async () => ({ ok: !0 }),
    active: () => !0,
    info: async () => ({ state: "active", masked: "", checkedAt: 0, activatedAt: 0 }),
  };
})("undefined" != typeof globalThis ? globalThis : this);
