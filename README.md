# AGY Relay

[简体中文](README.zh-CN.md) · [Live Interactive Demo](https://quasarforge-boy.github.io/agy-relay/) · [![Mentioned in Awesome Antigravity Plugins](https://img.shields.io/badge/Awesome-Antigravity%20Plugins-6366f1?style=flat-square&logo=google&logoColor=white)](https://github.com/biTQ-m/awesome-antigravity-plugins) · [![M8ven Score](https://m8ven.ai/badge/mcp/quasarforge-boy-agy-relay-x77vj2?v=2c1f81da9cdf51355d4ebaa226fd386d)](https://m8ven.ai/mcp/quasarforge-boy-agy-relay-x77vj2?s=readme) · [![CI](https://github.com/QuasarForge-boy/agy-relay/actions/workflows/ci.yml/badge.svg)](https://github.com/QuasarForge-boy/agy-relay/actions/workflows/ci.yml) · [![Release](https://img.shields.io/github/v/release/QuasarForge-boy/agy-relay?style=flat-square)](https://github.com/QuasarForge-boy/agy-relay/releases) · ![Node.js >=20](https://img.shields.io/badge/Node.js-%E2%89%A520-339933?style=flat-square) · [![MIT License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

**🟢 Standard Sandboxed** · 0 `.asar` patches · 0 CDP · 0 ToS risk from client patching or debug-port access · 0 rule bloat · 0 runtime dependencies

Find out why an Antigravity session is slowing down, switch plugin scenes in one click, and carry work cleanly into a fresh chat. Fragile client patchers depend on private internals, and rule-heavy plugins spend context before you type. AGY Relay uses the standard MCP App interface and official `agy plugin` controls on demand.

<p align="center">
  <img src="assets/screenshots/home-en.webp" alt="AGY Relay — Minimal Overview Hub with unified search, quick scene presets, recent projects, and recent files" width="100%" />
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Session X-Ray &amp; KV-Cache Break Diagnostics</strong><br />
      <img src="assets/screenshots/xray-en.webp" alt="AGY Relay — KV-Cache hit rate, context timeline, and 5-cause cold-break attribution" />
    </td>
    <td width="50%" valign="top">
      <strong>Plugins, Scene Presets &amp; Transparent Skills Inventory</strong><br />
      <img src="assets/screenshots/presets-en.webp" alt="AGY Relay — Categorized compact plugin cards, workspace scene suggestion, skills inventory, and 1-click plugin switches" />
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
| **Overview** | Unified aurora search across files, projects, skills, plugins, and presets; 4 clean entry points; quick scene preset cards; 2-column recent projects; and recent file touches with 1-click path copy |
| **Plugins & Skills** | Categorized compact plugin cards, workspace scene recommendations, curated templates, JSON export/import, 1-click switches, transparent **Skills inventory** (search, source, token cost, duplicate flags), and 20K budget diagnostics |
| **X-Ray** | Context size, session-weighted KV-cache hit rate, 200K / 260K / 400K guide lines, live tail watch with pre-compaction alerts, and cold-break attribution |
| **Latency** | Model wait and generation, tool execution, background wait, slow tools, and the preceding tools associated with context growth |
| **Handoff** | Editable Markdown with goals, constraints, files, commands, recent summaries, and an optional Git snapshot. Generation uses zero LLM tokens. |
| **Digest** | 7-day / 30-day session trends, cold-break cause share, top sessions by context, Markdown export, and sanitized 1200×630 PNG report cards |

### New in v1.7.0

- **Pure Obsidian × Frost-White Monochrome Workbench**: Rebuilt the visual palette into deep matte obsidian (`#09090b`) and crisp frost-white (`#ffffff / #f5f5f7`) with soft snow-white aurora focus rims, zero multi-color noise, zero colorful system emojis (unified thin linear monochrome SVG icons everywhere), and a single restrained crimson accent (`#e5484d`) reserved strictly for real cache breaks and danger alerts.
- **Pinned Projects & Private Project Notes**: Pin high-priority workspaces to the top of **Recent Projects** and attach a private local note (≤120 chars, redacted and never exported into shareable preset bundles). Also available via CLI: `agy-relay project pin|unpin|note <key>`.
- **Expandable `SKILL.md` Summaries & Duplicate Provenance**: Click any row in **Loaded Skills** to expand its sanitized `SKILL.md` frontmatter description and inspect side-by-side duplicate source provenance (`Exact copy` vs `Divergent`) without exposing any local directory paths.

### Included in v1.6.0

- **Minimal Overview Hub & Single-Row Tab Shell**: Replaced heavy multi-bar chrome with a clean single-row tab bar and matte graphite landing hub — unified aurora-glow omnibar search, 4 crisp entry rows, quick scene preset cards, **Recent Projects** 2-column workspace cards with 1-click preset matching, and **Recent Files** (sanitized relative paths, edit/create/read badges, touch count, 1-click copy).
- **Transparent Skills Inventory**: Browse and search every loaded skill in **Plugins & Skills** with active/loose/duplicate filter chips, source attribution, and estimated token cost—zero local user home paths exposed.
- **CLI `recent` Command**: Run `agy-relay recent [--json]` to inspect recent project workspaces and file touches from your terminal (honors paused tracking and ignored sessions).

### Included in v1.5.0

- **Zero-Conflict Reliability & Third-Party Plugin Compatibility**: Audits modern `.mcp.json` alongside `mcp_config.json` (deduplicated per plugin), `.agent-plugin/plugin.json` & `.claude-plugin/plugin.json` manifests, and `hooks/hooks.json`. All plugin toggles and preset transitions run through an in-process FIFO lock so rapid clicks never race `agy plugin`. Added **Pin enabled** one-click protection and hover change previews so new users never accidentally disable everyday plugins.
- **Opt-In Session Tracking & Per-Session Exclusion**: Click **Track** in the command bar anytime to pause session stats and switch to pure plugin-only mode (**zero** transcript or SQLite reads until re-enabled). Exclude individual temporary/private conversations from Digest rollups with one click and restore anytime.
- **Single-Accent Luminous Workbench & Edge-to-Edge Split Panes**: Zero outer gaps across the full VS Code split layout; stripped away noisy multi-color clutter in favor of matte obsidian + silver typography led by a luminous amber accent, subtle aurora-sheen focus borders, smooth hover light-sweep buttons, and a status-bar **Aurora FX / Calm FX** toggle.

### Included in v1.4.0

- **VS Code / DeskMind Industrial Workbench UI**: Complete visual overhaul replacing rounded web cards with a razor-sharp anodized charcoal IDE shell (`36px` command titlebar, `46px` activity bar with live status badges, `34px` editor tab bar, `26px` session telemetry breadcrumb, `24px` bottom status bar, and `2px`-radius high-density plugin rows) that blends natively into Antigravity's side pane. Both Dark Charcoal and crisp Light IDE themes are supported.
- **Matching Industrial Digest Share Card**: Updated the 1200×630 offline PNG report card to the same cast-iron telemetry dashboard aesthetic.

### Included in v1.3.0

- **Curated Starter Templates (`presets/catalog.json`)**: Open **✨ Templates** in **Diet & Presets** to pick from 6 built-in bilingual starter scenes (`Minimal Coding`, `Frontend & UI Studio`, `Google Workspace Office`, `Video & 3D Studio`, `Mobile & HarmonyOS`, `Web Audit & Debug`). Each template automatically adapts to the plugins installed on your machine—skipping missing ones gracefully—and credits community contributors (`@github-handle`) right in the card.
- **Switch & Relay Workflow**: Click the **🔁 Switch & Relay** icon on any scene card to apply that scene's plugins, immediately switch to **Handoff**, and generate a fresh 0-LLM redacted handoff so you can **Launch New Chat** with a clean KV-Cache.
- **Open Community Contributions**: Want your workflow template included in AGY Relay? Add an entry to [`presets/catalog.json`](presets/catalog.json) via PR (CI validates schema, safety, and zero local paths automatically) or use the [Scene Preset Submission Issue Form](.github/ISSUE_TEMPLATE/preset-submission.yml). See [CONTRIBUTING.md](CONTRIBUTING.md).

### Included since v1.2.0

- **Categorized Compact Plugin Deck**: Plugins auto-group by domain (`Core`, `Dev`, `Office`, `Creative`, `Browser`, `Other`) with status/category filter chips, search, flat/grouped toggle, and descriptions collapsed by default (click any title or `ⓘ` to inspect details).
- **Workspace-Aware Scene Recommendations + Preset JSON Export/Import**: Attach optional `matchers` (e.g. `oh-package.json5`, `remotion.config.*`, `tailwind.config.*`) to any preset. Relay reads only level-1 workspace entries and suggests the right scene—never auto-toggling plugins without your click. Export clean JSON bundles (no local paths or snapshots) and merge-import safely.
- **O(1) Live Tail Watch & Pre-Compaction Alerts**: Toggle **Live** in the session bar to incrementally poll byte offsets every 5 seconds while visible, with instant warnings at 260K / 360K+ and one-click jump to **0-LLM Handoff**.
- **Cross-Session Digest & Shareable Card**: Inspect 7d/30d KV-Cache trends and export a 1200×630 Warm Obsidian / Warm Paper PNG report card offline under strict `img-src data:` CSP (zero local paths or private titles).

Live switches always use the official `agy plugin enable <dir>` and `agy plugin disable <dir>` commands and never edit Antigravity’s `config.json`. All write and management RPCs stay locked behind `visibility: ["app"]`.

[Try the bilingual demo](https://quasarforge-boy.github.io/agy-relay/) with two sessions, six categorized plugins, three scenes, curated templates, workspace recommendations, and 7d/30d digest cards. Switch between **Dark Workbench** and **Light IDE** themes or save the HTML for offline use. Demo changes reset on page reload.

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
node ./bin/agy-relay.mjs preset save "Video Studio" --plugins remotion-pack,creative-pack --icon 🎬 --matchers remotion.config.*
node ./bin/agy-relay.mjs preset list --json
node ./bin/agy-relay.mjs preset recommend --workspace .
node ./bin/agy-relay.mjs preset export --out presets.json
node ./bin/agy-relay.mjs preset import presets.json
node ./bin/agy-relay.mjs preset apply video-studio
node ./bin/agy-relay.mjs preset pin-enabled
node ./bin/agy-relay.mjs preset undo
node ./bin/agy-relay.mjs preset delete video-studio
node ./bin/agy-relay.mjs tracking off
node ./bin/agy-relay.mjs tracking on
node ./bin/agy-relay.mjs catalog list
node ./bin/agy-relay.mjs catalog add frontend-studio --apply
node ./bin/agy-relay.mjs recent
node ./bin/agy-relay.mjs project pin agy-relay
node ./bin/agy-relay.mjs project note agy-relay "v1.7 release workbench"
node ./bin/agy-relay.mjs digest --days 7 --md --lang en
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
