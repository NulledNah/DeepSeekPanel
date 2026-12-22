"use strict";

// DeepSeek usage panel for OpenCode Desktop 2.6+ (Psychoscript GUI plugin, contract 1.22).
// Window half: titlebar launcher, dashboard dialog (sign-in via Embeds + usage via Http).

const plugin = require("@opencode/plugin");
const { SIGNIN_URL, REFRESH_TTL, AUTO_REFRESH_S } = require("./config");
const D = require("./data");
const { createApi } = require("./api");
const uiView = require("./view");

module.exports = plugin.defineWindow((ctx) => {
  const I18n = ctx.GetService("I18n");
  const Http = ctx.GetService("Http");
  const Store = ctx.GetService("Store");
  const Dialog = ctx.GetService("Dialog");
  const Popover = ctx.GetService("Popover");
  const Embeds = ctx.GetService("Embeds");
  const System = ctx.GetService("System");
  const Console = ctx.GetService("Console");

  function t(key) {
    return I18n.T(key);
  }

  function now() {
    return Date.now();
  }

  // Local UTC offset in seconds at a given epoch ms (Psychoscript Date is UTC-only).
  function offsetAt(ms) {
    try {
      const v = System.UtcOffset(typeof ms === "number" ? ms : Date.now());
      return typeof v === "number" ? v : 0;
    } catch (e) {
      return 0;
    }
  }

  const tokenStore = Store.Value("token", "");
  const snapshotStore = Store.Value("snapshot", null);
  const changed = ctx.CreateSignal();
  const api = createApi({ Http: Http });

  let disposed = false;
  let checking = false;
  let loadTimer = null;
  let loginPollRun = 0;

  const state = {
    view: "checking",
    error: "",
    loading: false,
    loggedIn: false,
    token: tokenStore.Get() || "",
    summary: null,
    amount: null,
    cost: null,
    keys: [],
    filter: { preset: "thisMonth", apiKey: "all", start: null, end: null },
    metric: "cost",
    chartMode: "metric",
    chartModel: "all",
    dataAt: 0,
    loadedFilter: null,
    usageCache: {},
    hover: null,
    timePicker: false,
    cal: { month: null, start: null, end: null },
    logging: false,
    loginEmbedId: "",
    reqId: 0,
  };

  function fire() {
    if (!disposed) changed.Fire();
  }

  function loadSnapshot() {
    const s = snapshotStore.Get();
    if (!s || typeof s !== "object" || !s.summary) return false;
    state.summary = s.summary;
    state.amount = s.amount || null;
    state.cost = s.cost || null;
    state.keys = Array.isArray(s.keys) ? s.keys : [];
    if (s.filter && typeof s.filter === "object") {
      state.filter.preset = s.filter.preset || "thisMonth";
      state.filter.apiKey = s.filter.apiKey || "all";
      state.filter.start = s.filter.start != null ? s.filter.start : null;
      state.filter.end = s.filter.end != null ? s.filter.end : null;
    }
    state.loadedFilter = {
      preset: state.filter.preset,
      apiKey: state.filter.apiKey,
      start: state.filter.start,
      end: state.filter.end,
    };
    if (s.metric === "cost" || s.metric === "token") state.metric = s.metric;
    if (s.chartMode === "metric" || s.chartMode === "requests") state.chartMode = s.chartMode;
    if (typeof s.chartModel === "string") state.chartModel = s.chartModel;
    state.dataAt = typeof s.at === "number" ? s.at : 0;
    state.view = "dashboard";
    return true;
  }

  function persist() {
    if (!state.summary) return;
    snapshotStore.Set({
      at: state.dataAt || now(),
      filter: {
        preset: state.filter.preset,
        apiKey: state.filter.apiKey,
        start: state.filter.start,
        end: state.filter.end,
      },
      summary: state.summary,
      amount: state.amount,
      cost: state.cost,
      keys: state.keys,
      metric: state.metric,
      chartMode: state.chartMode,
      chartModel: state.chartModel,
    });
  }

  function applyUsage(res) {
    if (res.summary) state.summary = res.summary;
    if (res.amount) state.amount = res.amount;
    if (res.cost) state.cost = res.cost;
    const m = D.computeMetrics({ amount: state.amount, cost: state.cost }, state.filter);
    if (res.keys && res.keys.length) state.keys = D.mergeKeys(D.apiKeysFrom(res.keys), m.keys);
    else if (m.keys.length) state.keys = m.keys;
  }

  function loadUsage(force) {
    state.error = "";
    const range = D.currentRange(state.filter, offsetAt);
    const params = D.apiParams(range, offsetAt);
    const key =
      state.filter.preset + ":" + state.filter.apiKey + ":" + params.start + ":" + params.end;
    const snapshot = {
      preset: state.filter.preset,
      apiKey: state.filter.apiKey,
      start: state.filter.start,
      end: state.filter.end,
    };
    const cached = state.usageCache[key];
    if (!force && cached && now() - cached.at < REFRESH_TTL) {
      applyUsage(cached.data);
      state.dataAt = cached.at;
      state.loadedFilter = snapshot;
      state.loggedIn = true;
      state.view = "dashboard";
      persist();
      fire();
      return;
    }
    state.loading = true;
    fire();
    const myId = ++state.reqId;
    const token = state.token;
    task.spawn(async () => {
      const res = token ? await api.getUsage(token, params) : { ok: false, error: "not_authenticated" };
      if (disposed || myId !== state.reqId) return;
      state.loading = false;
      if (!res || !res.ok) {
        const err = (res && res.error) || "";
        if (err === "not_authenticated" || /40[13]/.test(err)) {
          state.loggedIn = false;
          state.view = "login";
          fire();
          return;
        }
        // Keep the data and the filter it was loaded for in sync.
        if (state.loadedFilter) {
          state.filter.preset = state.loadedFilter.preset;
          state.filter.start = state.loadedFilter.start;
          state.filter.end = state.loadedFilter.end;
        }
        state.timePicker = false;
        state.view = "dashboard";
        state.error = err || "request_failed";
        fire();
        return;
      }
      state.loggedIn = true;
      applyUsage(res);
      state.dataAt = now();
      state.loadedFilter = snapshot;
      state.usageCache[key] = { at: state.dataAt, data: res };
      state.view = "dashboard";
      persist();
      fire();
    });
  }

  function scheduleLoad(force) {
    if (loadTimer) task.cancel(loadTimer);
    loadTimer = task.delay(0.2, function () {
      loadTimer = null;
      loadUsage(!!force);
    });
  }

  function start() {
    if (disposed) return;
    const haveData = !!state.summary;
    state.view = haveData ? "dashboard" : "checking";
    fire();
    if (checking) return;
    checking = true;
    const token = state.token;
    if (!token) {
      checking = false;
      state.loggedIn = false;
      if (!haveData) state.view = "login";
      fire();
      return;
    }
    task.spawn(async () => {
      const res = await api.validate(token);
      checking = false;
      if (disposed) return;
      if (res && res.ok) {
        state.loggedIn = true;
        const fresh = haveData && state.dataAt && now() - state.dataAt < REFRESH_TTL;
        if (fresh) {
          fire();
          return;
        }
        loadUsage(false);
        return;
      }
      state.loggedIn = false;
      if (!haveData) state.view = "login";
      fire();
    });
  }

  function stopLoginEmbed() {
    if (state.loginEmbedId) {
      const id = state.loginEmbedId;
      state.loginEmbedId = "";
      try {
        Embeds.Close(id);
      } catch (e) {}
    }
    state.logging = false;
  }

  function cancelLogin() {
    loginPollRun++;
    stopLoginEmbed();
    state.view = "login";
    state.error = "";
    fire();
  }

  function onLoginSuccess(value) {
    state.token = value;
    tokenStore.Set(value);
    api.clearCaches();
    state.usageCache = {};
    state.keys = [];
    state.summary = null;
    state.amount = null;
    state.cost = null;
    state.dataAt = 0;
    state.loadedFilter = null;
    state.error = "";
    loginPollRun++;
    stopLoginEmbed();
    state.loggedIn = true;
    state.view = "dashboard";
    loadUsage(true);
  }

  function watchLogin(id, run) {
    task.spawn(async () => {
      while (!disposed && state.loginEmbedId === id && run === loginPollRun) {
        await task.wait(1.2);
        if (disposed || state.loginEmbedId !== id || run !== loginPollRun) return;
        let raw = null;
        try {
          raw = await Embeds.EvalAsync(id, 'localStorage.getItem("userToken")');
        } catch (e) {
          raw = null;
        }
        if (typeof raw !== "string" || !raw) continue;
        let value = raw;
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.value === "string") value = parsed.value;
        } catch (e) {
          /* plain string */
        }
        if (typeof value !== "string" || value.length < 20 || value === state.token) continue;
        const check = await api.validate(value);
        if (disposed || state.loginEmbedId !== id || run !== loginPollRun) return;
        if (check && check.ok) {
          onLoginSuccess(value);
          return;
        }
      }
    });
  }

  function startLogin() {
    if (state.logging || state.loginEmbedId) return;
    state.error = "";
    state.logging = true;
    state.view = "logging";
    fire();
    if (!Embeds.Available || !Embeds.Available()) {
      state.logging = false;
      state.view = "login";
      state.error = t("err_embed");
      fire();
      return;
    }
    const run = ++loginPollRun;
    task.spawn(async () => {
      let id = "";
      try {
        id = await Embeds.CreateAsync({ url: SIGNIN_URL, title: "DeepSeek", backgroundColor: "#ffffff" });
      } catch (e) {
        id = "";
      }
      if (disposed || run !== loginPollRun) {
        if (id) {
          try {
            Embeds.Close(id);
          } catch (e) {}
        }
        return;
      }
      if (!id) {
        state.logging = false;
        state.view = "login";
        state.error = t("err_embed");
        fire();
        return;
      }
      state.loginEmbedId = id;
      state.logging = true;
      state.view = "logging";
      state.error = "";
      fire();
      watchLogin(id, run);
    });
  }

  async function logout() {
    const ok = await Dialog.ConfirmAsync({
      title: t("logout"),
      body: t("confirm_msg"),
      confirmLabel: t("logout"),
      cancelLabel: t("cancel"),
      destructive: true,
    });
    if (!ok || disposed) return;
    loginPollRun++;
    stopLoginEmbed();
    state.token = "";
    tokenStore.Set("");
    snapshotStore.Set(null);
    api.clearCaches();
    state.usageCache = {};
    state.keys = [];
    state.summary = null;
    state.amount = null;
    state.cost = null;
    state.dataAt = 0;
    state.loadedFilter = null;
    state.loggedIn = false;
    state.error = "";
    state.view = "login";
    fire();
    Dialog.Open("dashboard");
  }

  function openCustomRange() {
    const r = D.currentRange(state.filter, offsetAt);
    const p = D.localDateParts(r.start * 1000, offsetAt);
    state.cal = { month: new Date(Date.UTC(p.y, p.m, 1)), start: null, end: null };
    if (state.filter.preset === "custom" && state.filter.start != null) {
      state.cal.start = state.filter.start;
      if (state.filter.end != null) {
        const e = D.localDateParts((state.filter.end - 1) * 1000, offsetAt);
        state.cal.end = D.localMidnightSec(e.y, e.m, e.d, offsetAt);
      }
    }
    state.timePicker = true;
    fire();
  }

  function toggleDashboard() {
    if (Dialog.IsOpen("dashboard")) {
      Dialog.Close();
      return;
    }
    Dialog.Open("dashboard");
    if (!state.summary) start();
  }

  const act = {
    toggleDashboard: toggleDashboard,
    closeDashboard: function () {
      Dialog.Close();
    },
    togglePeriodMenu: function () {
      if (Popover.IsOpen("period")) {
        Popover.Close();
        return;
      }
      Popover.Toggle({
        id: "period",
        anchorKey: "period-btn",
        triggerKey: "period-btn",
        side: "bottom",
        align: "start",
        gap: 4,
      });
    },
    pickPreset: function (id) {
      try {
        Popover.Close();
      } catch (e) {}
      if (id === "custom") openCustomRange();
      else act.choosePreset(id);
    },
    refresh: function () {
      state.error = "";
      loadUsage(true);
    },
    startLogin: startLogin,
    cancelLogin: cancelLogin,
    logout: logout,
    openExternal: function (url) {
      try {
        System.OpenExternal(url);
      } catch (e) {
        Console.Warn("deepseek-panel: openExternal failed", e);
      }
    },
    resetFilters: function () {
      state.filter.preset = "thisMonth";
      state.filter.apiKey = "all";
      state.filter.start = null;
      state.filter.end = null;
      state.timePicker = false;
      fire();
      scheduleLoad(true);
    },
    choosePreset: function (id) {
      state.filter.preset = id;
      state.filter.start = null;
      state.filter.end = null;
      state.timePicker = false;
      fire();
      scheduleLoad(true);
    },
    setApiKey: function (id) {
      state.filter.apiKey = id || "all";
      persist();
      fire();
    },
    setMetric: function (v) {
      state.metric = v === "token" ? "token" : "cost";
      persist();
      fire();
    },
    setChartMode: function (v) {
      state.chartMode = v === "requests" ? "requests" : "metric";
      persist();
      fire();
    },
    setChartModel: function (v) {
      state.chartModel = v || "all";
      persist();
      fire();
    },
    setHover: function (id, idx) {
      const h = state.hover;
      if (h && h.id === id && h.idx === idx) return;
      state.hover = { id: id, idx: idx };
      fire();
    },
    clearHover: function (id, idx) {
      const h = state.hover;
      if (!h || h.id !== id) return;
      if (idx != null && idx >= 0 && h.idx !== idx) return;
      state.hover = null;
      fire();
    },
    openCustomRange: openCustomRange,
    cancelCustom: function () {
      state.timePicker = false;
      fire();
    },
    applyCustom: function () {
      if (state.cal.start == null || state.cal.end == null) return;
      const e = D.localDateParts(state.cal.end * 1000, offsetAt);
      state.filter.preset = "custom";
      state.filter.start = state.cal.start;
      state.filter.end = D.localMidnightSec(e.y, e.m, e.d + 1, offsetAt);
      state.timePicker = false;
      fire();
      scheduleLoad(true);
    },
    shiftMonth: function (delta) {
      const m = state.cal.month || new Date();
      state.cal.month = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + delta, 1));
      fire();
    },
    pickDay: function (sec) {
      const c = state.cal;
      if (c.start == null || c.end != null) {
        c.start = sec;
        c.end = null;
      } else if (sec < c.start) {
        c.end = c.start;
        c.start = sec;
      } else {
        c.end = sec;
      }
      fire();
    },
  };

  const viewCtx = { I18n: I18n, t: t, act: act, offsetAt: offsetAt };

  ctx.AddSlot({
    id: "launcher",
    at: "composer.toolbar",
    order: 50,
    render: function (view) {
      return view.Memo("ds-launcher-memo", changed.Version(), function () {
        return uiView.launcher(state, viewCtx);
      });
    },
  });

  ctx.AddCommand({
    id: "open",
    title: t("command.open"),
    group: "DeepSeek",
    run: function () {
      if (Dialog.IsOpen("dashboard")) Dialog.Close();
      else {
        Dialog.Open("dashboard");
        if (!state.summary) start();
      }
      return null;
    },
  });

  ctx.AddPopover({
    id: "period",
    width: 200,
    render: function (view) {
      changed.Version();
      return uiView.periodMenu(state, viewCtx);
    },
  });

  ctx.AddDialog({
    id: "dashboard",
    size: "large",
    onDismiss: function () {
      if (state.logging || state.loginEmbedId) {
        loginPollRun++;
        stopLoginEmbed();
        state.view = "login";
        fire();
      }
    },
    render: function (view) {
      changed.Version();
      return uiView.dialog(state, viewCtx);
    },
  });

  ctx.FocusChanged.Connect(function (focused) {
    if (disposed || !focused) return;
    if (state.loggedIn && !state.loading && state.summary) {
      if (now() - state.dataAt > REFRESH_TTL) loadUsage(false);
    } else if (!state.loggedIn && state.token && !checking) {
      start();
    }
  });

  ctx.Disposing.Connect(function () {
    disposed = true;
    if (loadTimer) task.cancel(loadTimer);
    loginPollRun++;
    stopLoginEmbed();
  });

  // Background refresh while the panel is closed keeps the launcher status dot current.
  task.spawn(async function () {
    while (!disposed) {
      await task.wait(AUTO_REFRESH_S);
      if (disposed) return;
      if (state.loggedIn && !state.loading && state.summary) loadUsage(false);
    }
  });

  // Cached data shows immediately; validating the stored session happens in the background.
  loadSnapshot();
  task.defer(function () {
    if (!disposed) start();
  });
});

