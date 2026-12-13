# AGY Relay

[简体中文](README.zh-CN.md) · [Live Interactive Demo](https://quasarforge-boy.github.io/agy-relay/) · [![CI](https://github.com/QuasarForge-boy/agy-relay/actions/workflows/ci.yml/badge.svg)](https://github.com/QuasarForge-boy/agy-relay/actions/workflows/ci.yml) · [![Release](https://img.shields.io/github/v/release/QuasarForge-boy/agy-relay?style=flat-square)](https://github.com/QuasarForge-boy/agy-relay/releases) · ![Node.js >=20](https://img.shields.io/badge/Node.js-%E2%89%A520-339933?style=flat-square) · [![MIT License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

**🟢 Standard Sandboxed** · 0 `.asar` patches · 0 CDP · 0 ToS risk from client patching or debug-port access · 0 rule bloat · 0 runtime dependencies

Find out why an Antigravity session is slowing down and carry the work into a fresh chat. Fragile client patchers depend on private internals, and rule-heavy plugins spend context before you type. AGY Relay uses the standard MCP App interface and reads local session records on demand.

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
| **Diet** | The estimated 20,000-token customization budget, MCP schema size and 64-character name alerts, duplicate skills, and candidates for native plugin packs |

The demo comes with two sample sessions. Switch between English and Simplified Chinese, toggle the theme, or save the page as a single HTML file and open it offline. [Launch the live demo](https://quasarforge-boy.github.io/agy-relay/)

## CLI

Run these commands from a checkout. With the CLI on your `PATH`, use `agy-relay` in place of `node ./bin/agy-relay.mjs`. Session commands use the most recently modified transcript when the conversation ID is omitted.

```sh
node ./bin/agy-relay.mjs sessions --limit 10
node ./bin/agy-relay.mjs inspect
node ./bin/agy-relay.mjs cache --json
node ./bin/agy-relay.mjs latency
node ./bin/agy-relay.mjs handoff --max-chars 14000 --lang en --no-git --out handoff.md
node ./bin/agy-relay.mjs diet --json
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

The server and CLI read transcripts and configuration locally. AGY Relay makes no network calls, collects no telemetry, and keeps UI state in memory. Optional Git snapshots use read-only commands. The demo uses bundled sample data and has no access to your Antigravity records.

Handoff redacts recognized credential patterns by default. Review the editable Markdown before using **Launch New Chat**, which sends the preview to Antigravity as a new user message and is subject to the host’s normal model processing. **Copy Markdown** copies that same preview to your clipboard.

## Development

Run `npm ci` and `npm run verify` to rebuild the pages and run the tests. GitHub Actions tests the checked-in runtime and bundles without installing dependencies on Linux, Windows, and macOS with Node 20 and 22. A separate job rebuilds and smoke-tests the UI. Use the repository’s `main` branch and `/docs` folder as the GitHub Pages publishing source. [GitHub Pages publishing settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

[MIT License](LICENSE)
