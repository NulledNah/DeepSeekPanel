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

  async function dsGet(path, token) {
    let res;
    try {
      res = await Http.FetchAsync({
        url: BASE_URL + path,
        method: "GET",
        headers: Object.assign({}, COMMON_HEADERS, { authorization: "Bearer " + token }),
        timeout: 20,
      });
    } catch (e) {
      throw new Error(String((e && e.message) || e));
    }
    if (!res || !res.ok) throw new Error("HTTP " + (res ? res.status : 0));
    const text = res.text != null ? String(res.text) : "";
    if (!text) return null;
    if (res.json !== undefined) return res.json;
    try {
      return JSON.parse(text);
    } catch (e) {
      return null;
    }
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
      let amount = null;
      let cost = null;
      try {
        amount = await dsGet("/api/v0/usage/by_api_key/amount" + query, token);
      } catch (e) {
        amount = null;
      }
      try {
        cost = await dsGet("/api/v0/usage/by_api_key/cost" + query, token);
      } catch (e) {
        cost = null;
      }
      const keys = await getKeys(token);
      return { ok: true, summary: summary, amount: amount, cost: cost, keys: keys };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  return { clearCaches: clearCaches, validate: validate, getUsage: getUsage };
}

module.exports = { createApi };
