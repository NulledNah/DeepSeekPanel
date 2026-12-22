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

// The Psychoscript Date runs in UTC, so local-time math takes the zone offset
// from the host (System.UtcOffset) through offsetAt(msMs).
function offsetOrZero(offsetAt, ms) {
  try {
    const v = offsetAt ? offsetAt(ms) : 0;
    return typeof v === "number" && isFinite(v) ? v : 0;
  } catch (e) {
    return 0;
  }
}

// Local calendar date of an epoch millisecond value.
function localDateParts(ms, offsetAt) {
  const d = new Date(ms + offsetOrZero(offsetAt, ms) * 1000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
}

// Epoch seconds of local midnight for a local calendar date (out-of-range days roll over).
function localMidnightSec(y, m, d, offsetAt) {
  const utcSec = Math.floor(Date.UTC(y, m, d) / 1000);
  const off = offsetOrZero(offsetAt, utcSec * 1000);
  let sec = utcSec - off;
  const off2 = offsetOrZero(offsetAt, sec * 1000);
  if (off2 !== off) sec = utcSec - off2;
  return sec;
}

// Returns the selected period as unix seconds [start, end) in local time.
function rangeFor(preset, offsetAt) {
  const p = localDateParts(Date.now(), offsetAt);
  const todayStart = localMidnightSec(p.y, p.m, p.d, offsetAt);
  const tomorrowStart = localMidnightSec(p.y, p.m, p.d + 1, offsetAt);
  if (preset === "yesterday") {
    const yStart = localMidnightSec(p.y, p.m, p.d - 1, offsetAt);
    return { start: yStart, end: todayStart };
  }
  if (preset === "7d") return { start: localMidnightSec(p.y, p.m, p.d - 6, offsetAt), end: tomorrowStart };
  if (preset === "30d") return { start: localMidnightSec(p.y, p.m, p.d - 29, offsetAt), end: tomorrowStart };
  if (preset === "thisMonth") return { start: localMidnightSec(p.y, p.m, 1, offsetAt), end: tomorrowStart };
  if (preset === "lastMonth") {
    return { start: localMidnightSec(p.y, p.m - 1, 1, offsetAt), end: localMidnightSec(p.y, p.m, 1, offsetAt) };
  }
  return { start: todayStart, end: tomorrowStart };
}

function currentRange(filter, offsetAt) {
  if (filter.preset === "custom" && filter.start != null && filter.end != null) {
    return { start: filter.start, end: filter.end };
  }
  return rangeFor(filter.preset, offsetAt);
}

// Query params the platform expects: local wall-clock seconds plus the whole-hour tz offset.
function apiParams(range, offsetAt) {
  const tz = offsetOrZero(offsetAt, Date.now());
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

function dayKey(sec, offsetAt) {
  const d = new Date((sec + offsetOrZero(offsetAt, sec * 1000)) * 1000);
  return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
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
function computeMetrics(snapshot, filter, offsetAt) {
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
      const d = dayKey(b.time, offsetAt);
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
        const d = dayKey(b.time, offsetAt);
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
  localDateParts,
  localMidnightSec,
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
