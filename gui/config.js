"use strict";

// Shown in the panel header. Follows the OpenCode desktop version the plugin
// was tested on; keep in sync with package.json, plugin.toml and VERSION.
const VERSION = "2.6.7";

const BASE_URL = "https://platform.deepseek.com";
const USAGE_URL = BASE_URL + "/usage";
const TOPUP_URL = BASE_URL + "/top_up";
const SIGNIN_URL = BASE_URL + "/sign_in";

const COMMON_HEADERS = Object.freeze({
  "x-app-version": "20240425.0",
  accept: "*/*",
  referer: USAGE_URL,
});

// DeepSeek accent first, then distinct hues for the other models.
const MODEL_COLORS = Object.freeze([
  "#4d6bfe",
  "#f59e0b",
  "#22c55e",
  "#ef4444",
  "#a855f7",
  "#06b6d4",
  "#e879f9",
  "#84cc16",
]);

const REFRESH_TTL = 60000; // ms: cached usage is shown without refetching
const AUTO_REFRESH_S = 180; // s: background refresh, well above the cache TTL

module.exports = {
  VERSION,
  BASE_URL,
  USAGE_URL,
  TOPUP_URL,
  SIGNIN_URL,
  COMMON_HEADERS,
  MODEL_COLORS,
  REFRESH_TTL,
  AUTO_REFRESH_S,
};
