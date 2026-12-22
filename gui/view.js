"use strict";

// Declarative UI builders for the DeepSeek panel (Psychoscript, contract 1.22).
// Pure functions: state and actions arrive as arguments, nodes are never mutated.

const ui = require("@opencode/ui");
const { VERSION, TOPUP_URL, USAGE_URL, MODEL_COLORS } = require("./config");
const D = require("./data");

const PLOT_H = 150;
const AREA_W = 1000;
const AREA_H = 150;

function fmtInt(I18n, n) {
  return I18n.Number(Number(n) || 0, { style: "decimal", maxFraction: 0 });
}

function fmtAmount(I18n, v, currency) {
  let num = typeof v === "number" ? v : parseFloat(v);
  if (isNaN(num)) num = 0;
  let cur = String(currency || "USD").toUpperCase();
  if (!/^[A-Z]{3}$/.test(cur)) cur = "USD";
  return I18n.Number(num, { style: "currency", currency: cur });
}

// Display form of a YYYY-MM-DD day key: DD/MM/YYYY.
function fmtDay(key) {
  const p = String(key || "").split("-");
  return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : String(key || "");
}

function friendlyError(t, e) {
  const msg = String(e || "");
  if (!msg || /JSON|Unexpected|HTTP |empty_response|bad_response|request_failed|summary_unavailable|Failed|timeout|network/i.test(msg)) {
    return t("err_data");
  }
  return msg;
}

function errorBanner(message, c) {
  return ui.box(
    { key: "err", w: "full", pad: 8, radius: 8, fill: "status-danger-bg", border: "status-danger", borderWidth: 1 },
    [ui.text(friendlyError(c.t, message), { size: 12, color: "status-danger", wrap: true })]
  );
}

function card(props, children) {
  return ui.col(
    Object.assign({ pad: 12, gap: 4, fill: "surface-1", border: "border-weak", borderWidth: 1, radius: 8, minW: 0 }, props),
    children
  );
}

// Bordered button with a trailing external-link arrow.
function externalButton(key, label, onPress, style) {
  const s = style || {};
  const small = s.small === true;
  return ui.row(
    Object.assign(
      {
        key: key,
        role: "button",
        focusable: true,
        label: label,
        gap: 5,
        align: "center",
        justify: "center",
        px: small ? 10 : 12,
        py: small ? 4 : 7,
        radius: 8,
        border: "border-base",
        borderWidth: 1,
        hover: "surface-hover",
        press: "surface-press",
        hoverTransition: "instant",
        cursor: "pointer",
        onPress: onPress,
      },
      s.grow ? { grow: s.grow } : {}
    ),
    [
      ui.text(label, { key: "lbl", size: small ? 11 : 12, weight: "semibold", color: "text-strong" }),
      ui.icon("external", { key: "ico", size: small ? 11 : 13, color: "text-weak" }),
    ]
  );
}

function emptyChart(t) {
  return ui.box({ key: "empty", w: "full", pad: 28, center: true }, [
    ui.text(t("no_data"), { size: 12, color: "text-weak", textAlign: "center" }),
  ]);
}

function smoothPath(pts) {
  if (!pts.length) return "";
  if (pts.length === 1) return "M " + pts[0][0].toFixed(2) + " " + pts[0][1].toFixed(2);
  let d = "M " + pts[0][0].toFixed(2) + " " + pts[0][1].toFixed(2);
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d +=
      " C " + c1x.toFixed(2) + " " + c1y.toFixed(2) +
      " " + c2x.toFixed(2) + " " + c2y.toFixed(2) +
      " " + p2[0].toFixed(2) + " " + p2[1].toFixed(2);
  }
  return d;
}

// Stacked per-day bars (one column per day, one segment per model).
function barChart(c, state, chartId, seriesDefs, unit) {
  const t = c.t;
  const daySet = {};
  seriesDefs.forEach(function (s) {
    for (const d in s.byDay) daySet[d] = true;
  });
  const keys = Object.keys(daySet).sort();
  if (!keys.length) return emptyChart(t);

  let max = 0;
  keys.forEach(function (d) {
    let sum = 0;
    seriesDefs.forEach(function (s) {
      sum += s.byDay[d] || 0;
    });
    if (sum > max) max = sum;
  });
  if (max <= 0) return emptyChart(t);

  const hover = state.hover && state.hover.id === chartId ? state.hover.idx : -1;

  const cols = keys.map(function (d, idx) {
    const segs = [];
    let prevPx = 0;
    let cum = 0;
    seriesDefs.forEach(function (s, si) {
      const v = s.byDay[d] || 0;
      cum += v;
      const yPx = Math.round((cum / max) * PLOT_H);
      const h = yPx - prevPx;
      prevPx = yPx;
      if (v <= 0 || h <= 0) return;
      segs.push(ui.box({ key: "s" + si, w: "full", h: h, fill: ui.hex(s.color) }));
    });
    return ui.col(
      {
        key: "d" + idx,
        grow: 1,
        h: "full",
        minW: 0,
        justify: "end",
        align: "stretch",
        gap: 0,
        hover: hover === idx ? "surface-hover" : undefined,
        onHover: function (ev) {
          if (ev && ev.entered) c.act.setHover(chartId, idx);
          else c.act.clearHover(chartId, idx);
        },
      },
      segs
    );
  });

  const plot = ui.row({ key: "plot", w: "full", h: PLOT_H + 1, gap: 2, align: "end" }, cols);
  const axis = ui.row({ key: "axis", w: "full", justify: "between" }, [
    ui.text(fmtDay(keys[0]), { size: 10, color: "text-weaker" }),
    ui.text(keys.length > 1 ? fmtDay(keys[keys.length - 1]) : "", { size: 10, color: "text-weaker" }),
  ]);

  const detail = [];
  if (hover >= 0 && hover < keys.length) {
    const day = keys[hover];
    let total = 0;
    seriesDefs.forEach(function (s) {
      total += s.byDay[day] || 0;
    });
    detail.push(ui.text(fmtDay(day), { key: "hd", size: 11, color: "text-weak" }));
    detail.push(ui.text(unit(total), { key: "ht", size: 11, weight: "semibold", color: "text-strong" }));
    seriesDefs.forEach(function (s, i) {
      const v = s.byDay[day] || 0;
      if (v <= 0) return;
      detail.push(
        ui.row({ key: "hr" + i, gap: 4, align: "center" }, [
          ui.box({ key: "dot", w: 8, h: 8, radius: 2, fill: ui.hex(s.color) }),
          ui.text(s.label, { key: "lbl", size: 11, color: "text-weak" }),
          ui.text(unit(v), { key: "val", size: 11, weight: "semibold", color: "text-strong" }),
        ])
      );
    });
  } else if (seriesDefs.length > 1) {
    seriesDefs.forEach(function (s, i) {
      detail.push(
        ui.row({ key: "lg" + i, gap: 4, align: "center" }, [
          ui.box({ key: "dot", w: 8, h: 8, radius: 2, fill: ui.hex(s.color) }),
          ui.text(s.label, { key: "lbl", size: 11, color: "text-weak" }),
        ])
      );
    });
  }
  if (!detail.length) detail.push(ui.text(" ", { key: "blank", size: 11 }));

  return ui.col({ key: chartId, w: "full", minW: 0, gap: 4 }, [
    ui.text(unit(max), { key: "max", size: 10, color: "text-weaker" }),
    ui.divider({ key: "rule" }),
    plot,
    axis,
    ui.row({ key: "detail", w: "full", gap: 10, wrap: true, align: "center", justify: "center", minH: 18 }, detail),
  ]);
}

// Smooth filled area chart (used for API requests).
function areaChart(c, state, chartId, byDay, unit) {
  const t = c.t;
  const keys = Object.keys(byDay).sort();
  if (!keys.length) return emptyChart(t);

  let max = 0;
  keys.forEach(function (k) {
    if (byDay[k] > max) max = byDay[k];
  });
  if (max <= 0) return emptyChart(t);

  const n = keys.length;
  const pts = keys.map(function (k, i) {
    const x = n === 1 ? AREA_W / 2 : (i / (n - 1)) * AREA_W;
    const y = Math.max(2, AREA_H - (byDay[k] / max) * (AREA_H - 8) - 4);
    return [x, y];
  });
  const line = smoothPath(pts);
  const firstX = pts[0][0].toFixed(2);
  const lastX = pts[n - 1][0].toFixed(2);
  const areaD = line + " L " + lastX + " " + AREA_H + " L " + firstX + " " + AREA_H + " Z";

  const shapes = [
    { kind: "path", d: areaD, fill: ui.hex("#4d6bfe3d") },
    { kind: "path", d: line, stroke: ui.hex("#4d6bfe"), strokeWidth: 2, cap: "round", join: "round" },
  ];
  if (n === 1) shapes.push({ kind: "circle", center: [pts[0][0], pts[0][1]], radius: 3, fill: ui.hex("#4d6bfe") });

  const canvas = ui.canvas({
    key: "area",
    w: "full",
    h: AREA_H,
    viewBox: [AREA_W, AREA_H],
    shapes: shapes,
    onPointerMove: function (ev) {
      const nx = ev && typeof ev.nx === "number" ? ev.nx : 0;
      const idx = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(nx * (n - 1))));
      c.act.setHover(chartId, idx);
    },
    onHover: function (ev) {
      if (!ev || !ev.entered) c.act.clearHover(chartId, -1);
    },
  });

  const axis = ui.row({ key: "axis", w: "full", justify: "between" }, [
    ui.text(fmtDay(keys[0]), { size: 10, color: "text-weaker" }),
    ui.text(n > 1 ? fmtDay(keys[n - 1]) : "", { size: 10, color: "text-weaker" }),
  ]);

  const hover = state.hover && state.hover.id === chartId ? state.hover.idx : -1;
  const detail = [];
  if (hover >= 0 && hover < n) {
    detail.push(ui.text(fmtDay(keys[hover]), { key: "hd", size: 11, color: "text-weak" }));
    detail.push(ui.text(unit(byDay[keys[hover]]), { key: "hv", size: 11, weight: "semibold", color: "text-strong" }));
  } else {
    detail.push(ui.text(" ", { key: "blank", size: 11 }));
  }

  return ui.col({ key: chartId, w: "full", minW: 0, gap: 4 }, [
    ui.text(unit(max), { key: "max", size: 10, color: "text-weaker" }),
    canvas,
    axis,
    ui.row({ key: "detail", w: "full", gap: 10, align: "center", justify: "center", minH: 18 }, detail),
  ]);
}

function summaryCards(state, c) {
  const t = c.t;
  const I18n = c.I18n;
  const s = D.summaryValues(state.summary);
  const granted = s.granted != null && parseFloat(s.granted) > 0;

  const balKids = [
    ui.row({ key: "bh", w: "full", justify: "between", align: "center", gap: 8 }, [
      ui.text(t("balance"), { key: "k", size: 12, color: "text-weak" }),
      externalButton(
        "topup",
        t("topup"),
        function () {
          c.act.openExternal(TOPUP_URL);
        },
        { small: true }
      ),
    ]),
    ui.text(s.balance != null ? fmtAmount(I18n, s.balance, s.currency) : "-", {
      key: "v",
      size: 26,
      weight: "bold",
      color: "text-strong",
    }),
  ];
  if (granted) {
    const trigger = ui.row({ key: "gt", gap: 4, align: "center" }, [
      ui.text(t("granted") + ":", { key: "k", size: 11, color: "text-weak" }),
      ui.text(fmtAmount(I18n, s.granted, s.currency), { key: "v", size: 11, weight: "semibold", color: "text-strong" }),
    ]);
    balKids.push(
      ui.tooltip({ key: "gtip", side: "top" }, [
        trigger,
        ui.text(t("granted_hint"), { size: 11, color: "text-base", wrap: true, w: 220 }),
      ])
    );
  }

  const balanceCard = card({ key: "bal", grow: 1 }, balKids);
  const totalCard = card({ key: "tot", grow: 1 }, [
    ui.text(t("total_cost"), { key: "k", size: 12, color: "text-weak" }),
    ui.text(s.totalCost != null ? fmtAmount(I18n, parseFloat(s.totalCost), s.currency) : "-", {
      key: "v",
      size: 26,
      weight: "bold",
      color: "text-strong",
    }),
  ]);
  return ui.row({ key: "summary", w: "full", gap: 10, align: "stretch" }, [balanceCard, totalCard]);
}

function filterBar(state, c) {
  const t = c.t;
  const s = D.summaryValues(state.summary);
  const keys = state.keys || [];
  const keyOptions = [{ value: "all", label: t("all_keys") }];
  keys.forEach(function (k) {
    keyOptions.push({ value: k.id, label: k.name === k.id ? k.id : k.name });
  });
  let keyValue = state.filter.apiKey;
  let found = false;
  for (let i = 0; i < keyOptions.length; i++) if (keyOptions[i].value === keyValue) found = true;
  if (!found) keyValue = "all";

  const kids = [
    ui.row(
      {
        key: "period-btn",
        role: "button",
        focusable: true,
        label: t("period"),
        w: 160,
        gap: 8,
        align: "center",
        justify: "between",
        px: 10,
        py: 6,
        radius: 8,
        border: "border-base",
        borderWidth: 1,
        hover: "surface-hover",
        press: "surface-press",
        hoverTransition: "instant",
        cursor: "pointer",
        onPress: function () {
          c.act.togglePeriodMenu();
        },
      },
      [
        ui.text(t("preset." + state.filter.preset), { key: "lbl", size: 12, color: "text-strong", truncate: true }),
        ui.text("\u25be", { key: "caret", size: 10, color: "text-weak" }),
      ]
    ),
    ui.select({
      key: "apikey",
      label: t("api_key"),
      w: 170,
      value: keyValue,
      options: keyOptions,
      onChange: function (ev) {
        c.act.setApiKey((ev && ev.value) || "all");
      },
    }),
    ui.button({
      key: "reset",
      size: "small",
      variant: "ghost",
      text: t("reset"),
      onPress: function () {
        c.act.resetFilters();
      },
    }),
    ui.spacer({ key: "sp" }),
    ui.button({
      key: "refresh",
      size: "small",
      variant: "ghost",
      text: t("refresh"),
      loading: state.loading,
      onPress: function () {
        c.act.refresh();
      },
    }),
  ];
  if (s.currency) kids.push(ui.text(s.currency, { key: "cur", size: 11, color: "text-weaker" }));
  return ui.row({ key: "filters", w: "full", gap: 8, align: "center", wrap: true }, kids);
}

// Period presets (all seven visible at once, including the custom range entry).
function periodMenu(state, c) {
  const t = c.t;
  const rows = D.TIME_PRESETS.map(function (id) {
    const selected = state.filter.preset === id;
    const kids = [
      ui.text(t("preset." + id), {
        key: "lbl",
        size: 12,
        color: "text-base",
        weight: selected ? "semibold" : "regular",
      }),
    ];
    if (selected) {
      kids.push(ui.text("\u2713", { key: "chk", size: 12, weight: "semibold", color: ui.hex("#4d6bfe") }));
    }
    return ui.row(
      {
        key: "p-" + id,
        role: "button",
        focusable: true,
        w: "full",
        gap: 10,
        align: "center",
        justify: "between",
        px: 8,
        py: 6,
        radius: 6,
        hover: "surface-hover",
        hoverTransition: "instant",
        cursor: "pointer",
        onPress: function () {
          c.act.pickPreset(id);
        },
      },
      kids
    );
  });
  return ui.col(
    { key: "period-menu", w: "full", gap: 2, pad: 4, fill: "surface-1", border: "border-base", borderWidth: 1, radius: 8 },
    rows
  );
}

function rangePanel(state, c) {
  const t = c.t;
  const cal = state.cal;
  const m1 = cal.month || new Date(Date.UTC(2000, 0, 1));
  const m2 = new Date(Date.UTC(m1.getUTCFullYear(), m1.getUTCMonth() + 1, 1));

  function monthCol(year, month) {
    const title = t("cal.m." + month) + " " + year;
    const wd = [];
    for (let i = 0; i < 7; i++) {
      wd.push(
        ui.box({ key: "wd" + i, grow: 1, center: true, py: 2 }, [
          ui.text(t("cal.wd." + i), { size: 10, color: "text-weaker", textAlign: "center" }),
        ])
      );
    }
    const wdRow = ui.row({ key: "wds", w: "full", gap: 2, align: "center" }, wd);

    const cells = [];
    const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    for (let i = 0; i < firstWeekday; i++) cells.push(ui.box({ key: "e" + i, h: 26 }));
    for (let d = 1; d <= daysInMonth; d++) {
      const sec = D.localMidnightSec(year, month, d, c.offsetAt);
      const isStart = cal.start != null && sec === cal.start;
      const isEnd = cal.end != null && sec === cal.end;
      const edge = isStart || isEnd;
      const inRange = cal.start != null && cal.end != null && sec >= cal.start && sec <= cal.end;
      const props = {
        key: "d" + d,
        h: 26,
        center: true,
        radius: 6,
        cursor: "pointer",
        hover: edge ? undefined : "surface-hover",
        onPress: function () {
          c.act.pickDay(sec);
        },
      };
      if (edge) props.fill = ui.hex("#4d6bfe");
      else if (inRange) props.fill = "accent-subtle";
      cells.push(
        ui.box(props, [
          ui.text(String(d), { size: 12, color: edge ? "text-on-accent" : "text-base", textAlign: "center" }),
        ])
      );
    }
    return ui.col({ key: "m" + year + "-" + month, grow: 1, minW: 0, gap: 4 }, [
      ui.text(title, { key: "t", size: 12, weight: "semibold", color: "text-strong", textAlign: "center" }),
      wdRow,
      ui.box({ key: "grid", cols: 7, gap: 2, w: "full" }, cells),
    ]);
  }

  const nav = ui.row({ key: "nav", w: "full", align: "center", justify: "between" }, [
    ui.button({
      key: "prev",
      size: "small",
      variant: "ghost",
      text: "\u2039",
      onPress: function () {
        c.act.shiftMonth(-1);
      },
    }),
    ui.text(t("preset.custom"), { key: "lbl", size: 12, color: "text-weak" }),
    ui.button({
      key: "next",
      size: "small",
      variant: "ghost",
      text: "\u203a",
      onPress: function () {
        c.act.shiftMonth(1);
      },
    }),
  ]);

  const ready = cal.start != null && cal.end != null;
  const selText =
    cal.start != null
      ? fmtDay(D.dayKey(cal.start, c.offsetAt)) + (cal.end != null ? " \u2013 " + fmtDay(D.dayKey(cal.end, c.offsetAt)) : "")
      : "";
  const actions = ui.row({ key: "act", w: "full", justify: "end", align: "center", gap: 8 }, [
    selText ? ui.text(selText, { key: "sel", size: 11, color: "text-weak" }) : ui.spacer({ key: "sp" }),
    ui.button({
      key: "cancel",
      size: "small",
      variant: "ghost",
      text: t("cancel"),
      onPress: function () {
        c.act.cancelCustom();
      },
    }),
    ui.button({
      key: "apply",
      size: "small",
      variant: "primary",
      text: t("apply"),
      disabled: !ready,
      onPress: function () {
        c.act.applyCustom();
      },
    }),
  ]);

  return ui.col(
    { key: "range", w: "full", pad: 12, gap: 8, fill: "surface-1", border: "border-weak", borderWidth: 1, radius: 8 },
    [
      nav,
      ui.row({ key: "months", w: "full", gap: 16, align: "start" }, [
        monthCol(m1.getUTCFullYear(), m1.getUTCMonth()),
        monthCol(m2.getUTCFullYear(), m2.getUTCMonth()),
      ]),
      actions,
    ]
  );
}

function metricsRow(state, c) {
  const t = c.t;
  const I18n = c.I18n;
  const m = D.computeMetrics({ amount: state.amount, cost: state.cost }, state.filter, c.offsetAt);

  function metric(key, label, value) {
    return card({ key: key, grow: 1 }, [
      ui.text(label, { key: "k", size: 12, color: "text-weak" }),
      ui.text(value, { key: "v", size: 18, weight: "bold", color: "text-strong" }),
    ]);
  }

  return ui.row({ key: "metrics", w: "full", gap: 10, align: "stretch" }, [
    metric("m-cost", t("cost"), fmtAmount(I18n, m.cost, m.currency)),
    metric("m-req", t("requests"), fmtInt(I18n, m.requests)),
    metric("m-tok", t("tokens"), fmtInt(I18n, m.tokens)),
  ]);
}

function miniChartCard(label, totalText, chartNode) {
  return ui.col(
    { key: "mini-" + label, w: "full", pad: 10, gap: 6, fill: "surface-1", border: "border-weak", borderWidth: 1, radius: 8, minW: 0 },
    [
      ui.row({ key: "mh", w: "full", justify: "between", align: "center" }, [
        ui.text(label, { key: "l", size: 11, color: "text-weak" }),
        ui.text(totalText, { key: "t", size: 11, color: "text-weak" }),
      ]),
      chartNode,
    ]
  );
}

function chartBlock(state, c) {
  const t = c.t;
  const I18n = c.I18n;
  const m = D.computeMetrics({ amount: state.amount, cost: state.cost }, state.filter, c.offsetAt);
  let chartModel = state.chartModel;
  if (chartModel !== "all" && !m.byModel[chartModel]) chartModel = "all";

  const controls = [];
  if (chartModel === "all") {
    controls.push(
      ui.tabs({
        key: "mode",
        size: "small",
        items: [
          { id: "metric", label: t("mode_metric") },
          { id: "requests", label: t("mode_requests") },
        ],
        value: state.chartMode,
        onChange: function (ev) {
          c.act.setChartMode((ev && ev.value) || "metric");
        },
      })
    );
  }
  const modelOptions = [{ value: "all", label: t("all_models") }];
  m.models.forEach(function (mm) {
    modelOptions.push({ value: mm, label: mm });
  });
  controls.push(
    ui.select({
      key: "model",
      w: 170,
      label: t("model"),
      value: chartModel,
      options: modelOptions,
      onChange: function (ev) {
        c.act.setChartModel((ev && ev.value) || "all");
      },
    })
  );
  if (chartModel === "all" && state.chartMode === "metric") {
    controls.push(
      ui.tabs({
        key: "metric",
        size: "small",
        items: [
          { id: "cost", label: t("cost") },
          { id: "token", label: t("tokens") },
        ],
        value: state.metric,
        onChange: function (ev) {
          c.act.setMetric((ev && ev.value) || "cost");
        },
      })
    );
  }

  const fmtUsd = function (v) {
    return fmtAmount(I18n, v, m.currency);
  };
  const fmtTok = function (v) {
    return fmtInt(I18n, v);
  };

  let titleText;
  let body;
  let twoCharts = false;

  if (chartModel !== "all" && m.byModel[chartModel]) {
    titleText = chartModel;
    twoCharts = true;
    const bm = m.byModel[chartModel];
    const reqCard = miniChartCard(
      t("chart_requests"),
      fmtTok(D.sumMap(bm.req)),
      areaChart(c, state, "modelReq", bm.req, fmtTok)
    );
    const tokCard = miniChartCard(
      t("tokens"),
      fmtTok(D.sumMap(bm.token)),
      barChart(c, state, "modelTok", [{ label: t("tokens"), color: MODEL_COLORS[0], byDay: bm.token }], fmtTok)
    );
    body = ui.row({ key: "two", w: "full", gap: 10, align: "start" }, [
      ui.col({ key: "c1", grow: 1, minW: 0 }, [reqCard]),
      ui.col({ key: "c2", grow: 1, minW: 0 }, [tokCard]),
    ]);
  } else if (state.chartMode === "requests") {
    titleText = t("chart_requests");
    const reqByDay = {};
    m.models.forEach(function (mm) {
      const mp = m.byModel[mm].req;
      for (const d in mp) reqByDay[d] = (reqByDay[d] || 0) + mp[d];
    });
    body = areaChart(c, state, "allReq", reqByDay, fmtTok);
  } else {
    const field = state.metric === "token" ? "token" : "cost";
    const series = m.models.map(function (mm, i) {
      return { label: mm, color: MODEL_COLORS[i % MODEL_COLORS.length], byDay: m.byModel[mm][field] };
    });
    const unit = field === "cost" ? fmtUsd : fmtTok;
    titleText = field === "cost" ? t("cost") + " (" + m.currency + ")" : t("tokens");
    body = barChart(c, state, "metric", series, unit);
  }

  const head = ui.row({ key: "chead", w: "full", gap: 8, align: "center", justify: "between", wrap: true }, [
    ui.text(titleText, { key: "ctitle", size: 12, color: "text-weak", weight: "medium" }),
    ui.row({ key: "cctl", gap: 6, align: "center", wrap: true }, controls),
  ]);

  if (twoCharts) return ui.col({ key: "chart", w: "full", gap: 8 }, [head, body]);
  return ui.col(
    { key: "chart", w: "full", pad: 12, gap: 8, fill: "surface-1", border: "border-weak", borderWidth: 1, radius: 8 },
    [head, body]
  );
}

function footer(c) {
  const t = c.t;
  return ui.row({ key: "foot", w: "full", gap: 8 }, [
    externalButton(
      "dash",
      t("dashboard"),
      function () {
        c.act.openExternal(USAGE_URL);
      },
      { grow: 1 }
    ),
    ui.button({
      key: "logout",
      grow: 1,
      variant: "ghost",
      text: t("logout"),
      onPress: function () {
        c.act.logout();
      },
    }),
  ]);
}

function dashboardBody(state, c) {
  const children = [];
  if (state.error) children.push(errorBanner(state.error, c));
  children.push(summaryCards(state, c));
  children.push(filterBar(state, c));
  if (state.timePicker) children.push(rangePanel(state, c));
  children.push(metricsRow(state, c));
  children.push(chartBlock(state, c));
  children.push(footer(c));
  return ui.col({ key: "dash-body", w: "full", grow: 1, minH: 0, scrollY: true, pad: 14, gap: 10 }, children);
}

function loginView(state, c) {
  const t = c.t;
  const kids = [
    ui.text("DeepSeek", { key: "brand", size: 22, weight: "bold", color: "text-strong", textAlign: "center" }),
    ui.text(t("login_title"), { key: "title", size: 15, weight: "semibold", color: "text-strong", textAlign: "center" }),
    ui.text(t("login_desc"), {
      key: "desc",
      size: 13,
      color: "text-weak",
      textAlign: "center",
      maxW: 400,
      wrap: true,
    }),
    ui.button({
      key: "login",
      variant: "primary",
      text: t("login_button"),
      onPress: function () {
        c.act.startLogin();
      },
    }),
  ];
  if (state.error) kids.push(errorBanner(state.error, c));
  kids.push(
    ui.text(t("login_fine"), {
      key: "fine",
      size: 11,
      color: "text-weaker",
      textAlign: "center",
      maxW: 400,
      wrap: true,
    })
  );
  return ui.col({ key: "login-view", w: "full", grow: 1, minH: 0, center: true, pad: 24, gap: 12 }, kids);
}

function loggingView(state, c) {
  const t = c.t;
  if (state.loginEmbedId) {
    const kids = [
      ui.text(t("logging"), { key: "msg", size: 12, color: "text-weak", textAlign: "center" }),
      ui.embed({
        key: "embed",
        embed: state.loginEmbedId,
        w: "full",
        grow: 1,
        minH: 0,
        radius: 6,
        label: "DeepSeek",
      }),
    ];
    if (state.error) kids.push(errorBanner(state.error, c));
    kids.push(
      ui.row({ key: "actions", w: "full", justify: "end" }, [
        ui.button({
          key: "cancel",
          variant: "ghost",
          text: t("cancel"),
          onPress: function () {
            c.act.cancelLogin();
          },
        }),
      ])
    );
    return ui.col({ key: "log-view", w: "full", grow: 1, minH: 0, pad: 12, gap: 8 }, kids);
  }
  return ui.col({ key: "log-wait", w: "full", grow: 1, minH: 0, center: true, pad: 24, gap: 10 }, [
    ui.loader({ key: "spin", size: 20 }),
    ui.text(state.error ? friendlyError(t, state.error) : t("logging"), {
      key: "msg",
      size: 12,
      color: "text-weak",
      textAlign: "center",
    }),
    ui.button({
      key: "cancel",
      size: "small",
      variant: "ghost",
      text: t("cancel"),
      onPress: function () {
        c.act.cancelLogin();
      },
    }),
  ]);
}

function checkingView() {
  return ui.col({ key: "checking", w: "full", grow: 1, minH: 0, center: true, pad: 24 }, [
    ui.loader({ key: "spin", size: 20 }),
  ]);
}

function header(c) {
  const t = c.t;
  return ui.row({ key: "hdr", w: "full", align: "center", justify: "between", px: 16, pt: 12, pb: 8, gap: 8 }, [
    ui.text("DeepSeek", { key: "title", size: 15, weight: "semibold", color: "text-strong" }),
    ui.row({ key: "hdr-right", gap: 14, align: "center" }, [
      ui.text("v" + VERSION, { key: "ver", size: 11, color: "text-weak", tabular: true }),
      ui.iconButton({
        key: "close",
        icon: "close",
        label: t("close"),
        help: t("close"),
        variant: "ghost",
        size: "small",
        color: "text-weak",
        onPress: function () {
          c.act.closeDashboard();
        },
      }),
    ]),
  ]);
}

function dialog(state, c) {
  const headerNode = header(c);
  let body;
  if (state.view === "login") body = loginView(state, c);
  else if (state.view === "logging") body = loggingView(state, c);
  else if (state.view === "checking") body = checkingView();
  else body = dashboardBody(state, c);
  return ui.frame({ key: "ds-root", direction: "col", w: "full", h: "full", minH: 0, gap: 0, focusReturn: "ds-launch" }, [headerNode, body]);
}

function launcher(state, c) {
  const t = c.t;
  const dot = state.loggedIn && state.summary ? D.dotColor(state.summary) : "";
  const kids = [
    ui.iconButton({
      key: "ds-launch-btn",
      icon: "deepseek",
      label: "DeepSeek",
      help: t("open_dashboard"),
      size: "normal",
      variant: "ghost",
      onPress: function () {
        c.act.toggleDashboard();
      },
    }),
  ];
  if (dot) {
    kids.push(
      ui.box({
        key: "dot",
        pin: { top: 0, right: 0 },
        w: 7,
        h: 7,
        radius: 4,
        fill: ui.hex(dot),
        border: "border-base",
        borderWidth: 1,
      })
    );
  }
  // The host toolbar spacer keeps a grow of 1 next to this slot, so a large
  // grow here makes the button sit centered between the model picker and send.
  return ui.row({ key: "ds-launch", grow: 40, w: "full", align: "center", justify: "center" }, [
    ui.box({ key: "ds-launch-inner", align: "center", justify: "center" }, kids),
  ]);
}

module.exports = { dialog: dialog, launcher: launcher, periodMenu: periodMenu };
