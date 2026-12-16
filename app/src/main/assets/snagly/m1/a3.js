// Snagly: no credits, no daily limits, no ad mode. Everything is unlimited.
!(function (e) {
  const limits = () => ({
    single: 1e9, bulk: 1e9, srt: 1e9, maxHeight: 4320,
    bulkSelect: 1e9, dailyDownloads: 1e9, srtUnlimited: !0, alwaysAdMode: !1,
  });
  const day = () => new Date().toLocaleDateString("en-CA");
  const snap = () => {
    const t = new Date();
    t.setHours(24, 0, 0, 0);
    const free = { single: 1e9, bulk: 1e9, srt: 1e9 };
    return {
      isPro: !0, unlimited: !0, adMode: !1, date: day(), resetsAt: t.getTime(),
      limits: limits(), used: { single: 0, bulk: 0, srt: 0 }, bonus: 0,
      free, left: { ...free },
    };
  };
  e.SnaglyCredits = {
    getToday: day,
    snapshot: async () => snap(),
    ensureDailyReset: async () => snap(),
    consume: async (k, n = 1) => ({ ok: !0, granted: n, unlimited: !0, adMode: !1 }),
    refund: async () => null,
    canUse: async () => !0,
    limits,
    isPro: async () => !0,
    isAdModeEnabled: async () => !1,
    setAdModeEnabled: async () => ({ ok: !0, enabled: !1 }),
  };
})("undefined" != typeof globalThis ? globalThis : this);
