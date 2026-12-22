# DeepSeekPanel

Adds a DeepSeek usage panel to the OpenCode desktop app: balance, total
cost, and cost / API requests / tokens for a selected period, with a daily
chart and an API key filter.

For OpenCode Desktop 2.6 and newer it is a Psychoscript GUI plugin (`gui/`):
no patch, no `app.asar`. Data comes from the DeepSeek Platform account session,
captured automatically when you log in from the integrated window.

Recommended release: **v2.6.7** (stable).

## Features

- DeepSeek login in an integrated window (embedded browser); the session is
  captured automatically and remembered across restarts.
- Balance, total cost, and period cost / API requests / tokens.
- Free credit (granted balance) shown when present, with a hover explaining it is
  used before the topped-up balance.
- Top up button in the balance card (with external link arrow): opens the
  DeepSeek top up page in the browser; the balance is refreshed when the
  OpenCode window regains focus.
- Daily cost or token chart (Cost / Token toggle).
- Time range filter (today, yesterday, 7/30 days, this month, last month,
  custom) with a calendar range picker, plus an API key filter.
- Daily chart with a metric selector (cost / tokens) and an API requests mode
  (area chart), plus a model selector: stacked per-model bars, or a two chart
  view (API requests and tokens) when a single model is selected.
- DeepSeek icon in the composer bar, centered between the model selector and the
  send button, with a status dot on its top-right corner (based on the available
  balance = topped-up + free credit, in USD): green above $1, yellow between
  $0.50 and $1, red below $0.50, black at $0, hidden when not logged in.
- Follows the OpenCode language (English fallback).
- Flat styling using OpenCode theme variables.

## Requirements

- OpenCode Desktop 2.6 or newer (Rune / Psychoscript GUI plugins, contract 1.22).
- A DeepSeek Platform account.
- Node.js 18 or newer only for the legacy Electron installer (below).

## Install (OpenCode 2.6 or newer)

Close OpenCode first.

Option 1: point the global config (`~/.config/opencode/opencode.jsonc`) at this
folder:

    {
      "plugins": ["C:/path/to/DeepSeekPanel"]
    }

Option 2: copy the `gui` folder into `~/.config/opencode/plugins/deepseek-panel`
so it is discovered automatically.

Option 3: install from the published GitHub repository with the OpenCode CLI:

    opencode plugin add github:NulledNah/DeepSeekPanel

Start OpenCode. On first run it asks to enable the plugin and lists its
capabilities (`network`, `embeds`); confirm. The DeepSeek icon appears in the
composer bar, between the model selector and the send button. Click it and log
in.

Test a local checkout without installing it:

    opencode-desktop --plugin-dir "C:/path/to/DeepSeekPanel" --plugin-index
    opencode-desktop --plugin-dir "C:/path/to/DeepSeekPanel"

The plugin switch and a Reload button are in Settings > Extensions > Plugins.

## Compatibility

- Current OpenCode desktop (2.6 and newer, native Rune shell; tested on 2.6.7):
  use this release (v2.6.7). It is a Psychoscript GUI plugin in `gui/`.
- Older OpenCode desktop (Electron, `resources/app.asar`; last tested on 2.1.4):
  use release **v1.1.3** and its legacy installer (`apply.js`,
  `deepseek-main.js`, `deepseek-panel.js`). `apply.js` cannot patch 2.6+ because
  `app.asar` no longer exists.

## Legacy Electron install (OpenCode 2.5 and older)

Close OpenCode first.

    cd DeepSeekPanel
    node apply.js install

Start OpenCode. The DeepSeek button appears in the prompt bar at the bottom of
the chat, right after the model / effort controls. Click it and log in.

Other legacy commands:

    node apply.js verify        # check the patched app.asar
    node apply.js status        # show install state
    node apply.js remove        # remove only this addon (keeps other addons)
    node apply.js restore-all   # restore the original app.asar (all addons)

`restore` is kept as an alias of `restore-all`.

## Notes

- On OpenCode 2.6+ nothing is patched: the plugin lives in `gui/` and is loaded
  by the app. Turning it off in Settings > Extensions > Plugins removes it.
- Login opens the DeepSeek sign-in page in the plugin's isolated embedded
  browser and captures the account session token, stored locally by OpenCode's
  plugin store.
- The panel shows the last loaded data immediately on open and refreshes in the
  background, also while the panel is closed and at startup, so the launcher
  status dot stays current. The refresh interval is well above the cache TTL to
  avoid rate limiting.
- The version shown in the panel header is read from `gui/config.js`. It follows
  the OpenCode desktop version the plugin was tested on (currently 2.6.7); keep
  it in sync with `package.json`, `gui/plugin.toml` and `VERSION`.
- An OpenCode update on the Electron build replaces `app.asar`; run
  `node apply.js install` again after updating.

## Files

- `package.json` - package entry (`./gui-experimental` -> `./gui/plugin.toml`).
- `gui/plugin.toml` - Psychoscript manifest (id, version, capabilities, stores).
- `gui/init.js` - window half (launcher slot, dashboard dialog, login flow,
  stores, background refresh).
- `gui/view.js` - declarative UI nodes (dashboard, charts, calendar, period
  menu, login views).
- `gui/api.js` - DeepSeek Platform HTTP calls (summary, usage, API keys).
- `gui/data.js` - usage payload aggregation, date ranges, formatting helpers.
- `gui/config.js` - endpoints, palette, refresh intervals, plugin version.
- `gui/locales/` - English and Italian message catalogs (English fallback).
- `gui/icons/` - DeepSeek logo, external-link arrow, close icon.
- `apply.js`, `deepseek-main.js`, `deepseek-panel.js` - legacy Electron
  installer and runtime (OpenCode 2.5 and older).
- `VERSION` - repository version (legacy panel header).
