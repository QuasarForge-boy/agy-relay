# AGY Relay

[简体中文](README.zh-CN.md) · [Live Interactive Demo](https://quasarforge-boy.github.io/agy-relay/) · [![Mentioned in Awesome Antigravity Plugins](https://img.shields.io/badge/Awesome-Antigravity%20Plugins-6366f1?style=flat-square&logo=google&logoColor=white)](https://github.com/biTQ-m/awesome-antigravity-plugins) · [![CI](https://github.com/QuasarForge-boy/agy-relay/actions/workflows/ci.yml/badge.svg)](https://github.com/QuasarForge-boy/agy-relay/actions/workflows/ci.yml) · [![Release](https://img.shields.io/github/v/release/QuasarForge-boy/agy-relay?style=flat-square)](https://github.com/QuasarForge-boy/agy-relay/releases) · ![Node.js >=20](https://img.shields.io/badge/Node.js-%E2%89%A520-339933?style=flat-square) · [![MIT License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

**🟢 Standard Sandboxed** · 0 `.asar` patches · 0 CDP · 0 ToS risk from client patching or debug-port access · 0 rule bloat · 0 runtime dependencies

Find out why an Antigravity session is slowing down, switch plugin scenes in one click, and carry work cleanly into a fresh chat. Fragile client patchers depend on private internals, and rule-heavy plugins spend context before you type. AGY Relay uses the standard MCP App interface and official `agy plugin` controls on demand.

<p align="center">
  <img src="assets/screenshots/xray-en.webp" alt="AGY Relay — Session X-Ray and KV-Cache cold-break diagnostics in Warm Obsidian theme" width="100%" />
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Diet &amp; Scene Presets (1-Click Plugin Switcher + Undo)</strong><br />
      <img src="assets/screenshots/presets-en.webp" alt="AGY Relay — 20K customization budget, scene presets, undo bar, and live plugin switches" />
    </td>
    <td width="50%" valign="top">
      <strong>3-Layer Latency Waterfall &amp; Turn Metrics</strong><br />
      <img src="assets/screenshots/latency-en.webp" alt="AGY Relay — 3-layer latency breakdown across model wait, tool execution, and async background wait" />
    </td>
  </tr>
</table>

## Install in Antigravity

Use Node.js 20 or newer and run one command.

```sh
agy plugin install https://github.com/QuasarForge-boy/agy-relay
```

Open **AGY Relay** in the side pane or global panel. You can also ask Antigravity to open it for the current session. The side pane supports **Launch New Chat** when the host grants messaging. **Copy Markdown** works as a fallback in the global panel and demo.

| View | What you can inspect |
| --- | --- |
| **X-Ray** | Context size, session-weighted KV-cache hit rate, 200K / 260K / 400K guide lines, and the causes and estimated waste of cold breaks |
| **Latency** | Model wait and generation, tool execution, background wait, slow tools, and the preceding tools associated with context growth |
| **Handoff** | Editable Markdown with goals, constraints, files, commands, recent summaries, and an optional Git snapshot. Generation uses zero LLM tokens. |
| **Diet & Presets** | One-click plugin switches, scene presets, a live 20,000-token budget, MCP schema sizes and name alerts, duplicate skills, and loose skill groups |

### New in v1.1.0

In **Diet & Presets**, pin plugins you always need, then choose **+ New Preset** to save a named scene. Edit or rename it anytime. **Apply** enables the selected and pinned plugins and disables the rest. **Undo** restores the enabled set from before the last application. Relay always stays pinned.

Live switches use the official `agy plugin enable <dir>` and `agy plugin disable <dir>` commands. Relay never edits Antigravity’s `config.json`. Presets, pins, and one undo snapshot live in `presets.json` under the plugin data directory. Set `AGY_RELAY_DATA_DIR` to use a custom directory with the CLI.

[Try the bilingual demo](https://quasarforge-boy.github.io/agy-relay/) with two sessions, six plugins, and three scenes. Switch between **Warm Obsidian** and **Warm Paper** or save the HTML for offline use. Demo changes reset on page reload.

## CLI

Run these commands from a checkout. With the CLI on your `PATH`, use `agy-relay` in place of `node ./bin/agy-relay.mjs`. Session commands use the most recently modified transcript when the conversation ID is omitted.

```sh
node ./bin/agy-relay.mjs sessions --limit 10
node ./bin/agy-relay.mjs inspect
node ./bin/agy-relay.mjs cache --json
node ./bin/agy-relay.mjs latency
node ./bin/agy-relay.mjs handoff --max-chars 14000 --lang en --no-git --out handoff.md
node ./bin/agy-relay.mjs diet --json
node ./bin/agy-relay.mjs plugin enable remotion-pack
node ./bin/agy-relay.mjs plugin disable remotion-pack
node ./bin/agy-relay.mjs preset save "Video Studio" --plugins remotion-pack,creative-pack --icon 🎬
node ./bin/agy-relay.mjs preset list --json
node ./bin/agy-relay.mjs preset apply video-studio
node ./bin/agy-relay.mjs preset undo
node ./bin/agy-relay.mjs preset delete video-studio
```

## Architecture and measurements

The CLI and stdio MCP server share the same Node.js modules. They parse local JSONL transcripts and optionally read conversation metadata from SQLite in read-only mode where Node provides SQLite support. `open_relay` supplies the initial snapshot, and the sandboxed UI uses `relay_rpc` to refresh or generate a handoff. The build inlines the UI, MCP App SDK, and sample data into `dist/app.html` for the plugin and `docs/index.html` for GitHub Pages.

For each `PLANNER_RESPONSE` with positive context, Antigravity reports `input_tokens` as **uncached input** and `cache_read_tokens` as cached input. `output_tokens` is recorded separately.

```text
step_context = input_tokens + cache_read_tokens
step_hit_pct = 100 × cache_read_tokens / step_context
session_hit_pct = 100 × sum(cache_read_tokens) / sum(step_context)
```

The session rate weights steps by their context size. A zero denominator produces a zero rate. A cold break is flagged when the previous context was at least 4,000 tokens, the current cache read is below 82% of that context, and the shortfall is at least 3,000 tokens. The estimated waste is `max(0, min(current input_tokens, previous step_context − current cache_read_tokens))`. The classifier checks for compaction, a model change, an idle gap of at least 300 seconds, and an intervening system message in that order. Other drops are labeled prefix drift.

Latency counts overlapping tool intervals once in the per-turn totals, tracks background waits separately, and excludes user idle time from active latency. Handoff estimates the packed Markdown at one token per 3.5 characters. The customization budget estimates active skill descriptions at one token per four characters and reports MCP schema bytes separately.

## Privacy and security

The server and CLI read transcripts and configuration locally. AGY Relay makes no network calls and collects no telemetry. Plugin controls are available through the CLI and app-only RPCs. Optional Git snapshots use read-only commands. The demo uses bundled sample data and has no access to your Antigravity records.

Handoff redacts recognized credential patterns by default. Review the editable Markdown before using **Launch New Chat**, which sends the preview to Antigravity as a new user message and is subject to the host’s normal model processing. **Copy Markdown** copies that same preview to your clipboard.

## Development

Run `npm ci` and `npm run verify` to rebuild the pages and run the tests. GitHub Actions tests the checked-in runtime and bundles without installing dependencies on Linux, Windows, and macOS with Node 20 and 22. A separate job rebuilds and smoke-tests the UI. Use the repository’s `main` branch and `/docs` folder as the GitHub Pages publishing source. [GitHub Pages publishing settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

[MIT License](LICENSE)
