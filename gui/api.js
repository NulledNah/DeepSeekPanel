"use strict";

// DeepSeek Platform HTTP calls through the host's Http service (network capability).

const { BASE_URL, COMMON_HEADERS } = require("./config");
const { biz, usageReady } = require("./data");

const SUMMARY_TTL = 60000;
const KEYS_TTL = 5 * 60000;

function createApi({ Http }) {
  let summaryCache = { value: null, at: 0 };
  let keysCache = { value: null, at: 0 };

  function clearCaches() {
    summaryCache = { value: null, at: 0 };
    keysCache = { value: null, at: 0 };
  }

  // The platform edge (CloudFront) sometimes answers 202 with an empty body
  // on bursty requests: retry with a short backoff before giving up.
  async function dsGet(path, token) {
    let lastErr = "request_failed";
    for (let attempt = 0; attempt < 4; attempt++) {
      let res = null;
      try {
        res = await Http.FetchAsync({
          url: BASE_URL + path,
          method: "GET",
          headers: Object.assign({}, COMMON_HEADERS, { authorization: "Bearer " + token }),
          timeout: 20,
        });
      } catch (e) {
        res = null;
        lastErr = String((e && e.message) || e);
      }
      if (res && res.ok) {
        const text = res.text != null ? String(res.text) : "";
        if (text) {
          if (res.json !== undefined && res.json !== null) return res.json;
          try {
            return JSON.parse(text);
          } catch (e) {
            lastErr = "bad_response";
          }
        } else {
          lastErr = "empty_response";
        }
      } else {
        lastErr = "HTTP " + (res ? res.status : 0);
        if (res && (res.status === 401 || res.status === 403)) break;
      }
      if (attempt < 3) await task.wait(0.7 + attempt * 0.7);
    }
    throw new Error(lastErr);
  }

  async function validate(token) {
    try {
      const json = await dsGet("/api/v0/users/get_user_summary", token);
      if (json && json.code === 0) return { ok: true };
      return { ok: false, error: (json && json.msg) || ("code " + (json && json.code)) };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  // Right after login the API can answer with empty payloads for a moment.
  async function waitSummary(token, deadlineMs) {
    let summary = null;
    for (;;) {
      try {
        summary = await dsGet("/api/v0/users/get_user_summary", token);
      } catch (e) {
        summary = null;
      }
      if (usageReady(summary)) return summary;
      if (Date.now() >= deadlineMs) return summary;
      await task.wait(1.2);
    }
  }

  async function getSummary(token) {
    if (summaryCache.value && Date.now() - summaryCache.at < SUMMARY_TTL) return summaryCache.value;
    const summary = await waitSummary(token, Date.now() + 12000);
    if (usageReady(summary)) {
      summaryCache.value = summary;
      summaryCache.at = Date.now();
    }
    return summary;
  }

  async function getKeys(token) {
    if (keysCache.value && Date.now() - keysCache.at < KEYS_TTL) return keysCache.value;
    let keys = [];
    try {
      const data = biz(await dsGet("/api/v0/users/get_api_keys", token));
      keys = (data && data.api_keys) || [];
    } catch (e) {
      keys = [];
    }
    if (keys && keys.length) {
      keysCache.value = keys;
      keysCache.at = Date.now();
    }
    return keys;
  }

  async function getUsage(token, params) {
    const query =
      "?start=" +
      encodeURIComponent(params.start) +
      "&end=" +
      encodeURIComponent(params.end) +
      "&tz=" +
      encodeURIComponent(params.tz);
    try {
      const summary = await getSummary(token);
      if (!summary) throw new Error("summary_unavailable");
      const amount = await dsGet("/api/v0/usage/by_api_key/amount" + query, token);
      const cost = await dsGet("/api/v0/usage/by_api_key/cost" + query, token);
      const keys = await getKeys(token);
      return { ok: true, summary: summary, amount: amount, cost: cost, keys: keys };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  return { clearCaches: clearCaches, validate: validate, getUsage: getUsage };
}

module.exports = { createApi };
