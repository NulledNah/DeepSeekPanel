"use strict";

// Pure data helpers for the DeepSeek Platform usage payloads.

const TIME_PRESETS = Object.freeze([
  "today",
  "yesterday",
  "7d",
  "30d",
  "thisMonth",
  "lastMonth",
  "custom",
]);

function toInt(v) {
  const n = parseInt(v, 10);
  return isNaN(n) ? 0 : n;
}

function tzOffset() {
  return -new Date().getTimezoneOffset() * 60;
}

function dayStart(d) {
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000);
}

function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

// Returns the selected period as unix seconds [start, end) in local time.
function rangeFor(preset) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let sd;
  let ed;
  if (preset === "yesterday") {
    sd = addDays(today, -1);
    ed = addDays(today, -1);
  } else if (preset === "7d") {
    sd = addDays(today, -6);
    ed = today;
  } else if (preset === "30d") {
    sd = addDays(today, -29);
    ed = today;
  } else if (preset === "thisMonth") {
    sd = new Date(now.getFullYear(), now.getMonth(), 1);
    ed = today;
  } else if (preset === "lastMonth") {
    sd = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    ed = new Date(now.getFullYear(), now.getMonth(), 0);
  } else {
    sd = today;
    ed = today;
  }
  return { start: dayStart(sd), end: dayStart(ed) + 86400 };
}

function currentRange(filter) {
  if (filter.preset === "custom" && filter.start != null && filter.end != null) {
    return { start: filter.start, end: filter.end };
  }
  return rangeFor(filter.preset);
}

// Query params the platform expects: local wall-clock seconds plus the whole-hour tz offset.
function apiParams(range) {
  const tz = tzOffset();
  const whole = 3600 * Math.floor(tz / 3600);
  const rem = tz - whole;
  return { start: range.start + rem, end: range.end + rem, tz: whole };
}

function biz(j) {
  if (!j) return null;
  if (j.data && j.data.biz_data) return j.data.biz_data;
  return j.data || j;
}

function keyId(ser) {
  const k = ser && ser.api_key;
  if (!k) return "";
  return k.tracking_id || k.sensitive_id || k.name || "";
}

function keyLabel(ser, fallback) {
  const k = ser && ser.api_key;
  if (!k) return fallback;
  return k.name || k.tracking_id || k.sensitive_id || fallback;
}

function dayKey(sec) {
  const d = new Date(sec * 1000);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function apiKeysFrom(raw) {
  if (!raw || !raw.length) return [];
  return raw
    .map(function (k) {
      const id = k.tracking_id || k.sensitive_id || k.name;
      return { id: id, name: k.name || id };
    })
    .filter(function (k) {
      return !!k.id;
    });
}

// a: API keys from get_api_keys (authoritative display names), b: keys seen in usage series.
function mergeKeys(a, b) {
  const map = {};
  (b || []).concat(a || []).forEach(function (k) {
    if (k && k.id) map[k.id] = k.name || k.id;
  });
  return Object.keys(map).map(function (id) {
    return { id: id, name: map[id] };
  });
}

function add(map, d, v) {
  map[d] = (map[d] || 0) + v;
}

// Aggregates the usage payloads into the numbers and per-day/per-model series the UI draws.
function computeMetrics(snapshot, filter) {
  const amount = biz(snapshot.amount) || {};
  const cost = biz(snapshot.cost) || {};
  const apiKey = filter.apiKey;
  const keysMap = {};
  let tokens = 0;
  let requests = 0;
  const costByDay = {};
  const tokenByDay = {};
  let currency = "USD";
  const byModel = {};

  function modelBucket(name) {
    if (!byModel[name]) byModel[name] = { cost: {}, token: {}, req: {} };
    return byModel[name];
  }

  (amount.series || []).forEach(function (ser) {
    const id = keyId(ser);
    if (id) keysMap[id] = keyLabel(ser, id);
    if (apiKey !== "all" && id !== apiKey) return;
    const mb = modelBucket(ser.model || "unknown");
    (ser.buckets || []).forEach(function (b) {
      const u = b.usage || {};
      const tk = toInt(u.PROMPT_CACHE_HIT_TOKEN) + toInt(u.PROMPT_CACHE_MISS_TOKEN) + toInt(u.RESPONSE_TOKEN);
      const rq = toInt(u.REQUEST);
      tokens += tk;
      requests += rq;
      const d = dayKey(b.time);
      add(tokenByDay, d, tk);
      add(mb.token, d, tk);
      add(mb.req, d, rq);
    });
  });

  const costArr = cost.data && cost.data.length ? cost.data : cost.series ? [{ currency: cost.currency, series: cost.series }] : [];
  let totalCost = 0;
  costArr.forEach(function (cur) {
    if (cur.currency) currency = cur.currency;
    (cur.series || []).forEach(function (ser) {
      const id = keyId(ser);
      if (id) keysMap[id] = keyLabel(ser, id);
      if (apiKey !== "all" && id !== apiKey) return;
      const mb = modelBucket(ser.model || "unknown");
      (ser.buckets || []).forEach(function (b) {
        const v = parseFloat(b.cost || 0);
        totalCost += v;
        const d = dayKey(b.time);
        add(costByDay, d, v);
        add(mb.cost, d, v);
      });
    });
  });

  const keys = Object.keys(keysMap).map(function (id) {
    return { id: id, name: keysMap[id] };
  });
  const models = Object.keys(byModel).sort();
  return {
    tokens: tokens,
    requests: requests,
    cost: totalCost,
    currency: currency,
    costByDay: costByDay,
    tokenByDay: tokenByDay,
    byModel: byModel,
    models: models,
    keys: keys,
  };
}

function summaryValues(summary) {
  const s = biz(summary) || {};
  const wallet = (s.normal_wallets || [])[0] || {};
  const bonus = (s.bonus_wallets || [])[0] || {};
  const totalCost = (s.total_costs || [])[0] || {};
  return {
    balance: wallet.balance != null ? wallet.balance : null,
    granted: bonus.balance != null ? bonus.balance : null,
    currency: wallet.currency || bonus.currency || totalCost.currency || "USD",
    totalCost: totalCost.amount != null ? totalCost.amount : null,
  };
}

function balanceValue(summary) {
  const s = summaryValues(summary);
  if (s.balance == null && s.granted == null) return null;
  const n = (parseFloat(s.balance) || 0) + (parseFloat(s.granted) || 0);
  return isNaN(n) ? null : n;
}

function sumMap(map) {
  let s = 0;
  for (const k in map) s += map[k] || 0;
  return s;
}

function usageReady(summary) {
  const data = biz(summary);
  return !!(data && (data.normal_wallets || []).length);
}

// Dot color for the launcher: green above $1, yellow $0.50..$1, red below $0.50, black at $0.
function dotColor(summary) {
  const v = balanceValue(summary);
  if (v == null) return "";
  if (v <= 0) return "#000000";
  if (v > 1) return "#22c55e";
  if (v > 0.5) return "#eab308";
  return "#ef4444";
}

module.exports = {
  TIME_PRESETS,
  toInt,
  tzOffset,
  dayStart,
  rangeFor,
  currentRange,
  apiParams,
  biz,
  keyId,
  keyLabel,
  dayKey,
  apiKeysFrom,
  mergeKeys,
  computeMetrics,
  summaryValues,
  balanceValue,
  sumMap,
  usageReady,
  dotColor,
};
