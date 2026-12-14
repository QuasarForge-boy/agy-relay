# Contributing to AGY Relay / 参与贡献指南

Welcome! AGY Relay stays **`🟢 Standard Sandboxed`** (zero `.asar` patches, zero CDP, zero runtime dependencies, zero telemetry). The easiest and fastest way to contribute is adding a reusable **Scene Preset Template** to `presets/catalog.json` — your GitHub handle will be credited right inside the app!

欢迎参与共建！AGY Relay 坚持 **`🟢 标准沙箱`**（0 `.asar` 补丁、0 CDP、0 运行时依赖、0 遥测）。最快成为贡献者的方式是向 `presets/catalog.json` 提交一套常用**场景预设模板**，合入后你的 GitHub ID 将直接署名展示在侧边栏模板库中！

---

## 1. Submit a Scene Preset in 3 Minutes / 3 分钟贡献场景预设

Edit [`presets/catalog.json`](presets/catalog.json) and append an entry to `templates`:

```json
{
  "id": "python-data-lab",
  "name": "Python Data Lab",
  "nameZh": "Python 数据实验台",
  "description": "Lean Python, notebooks, and database workflow without heavy frontend packs.",
  "descriptionZh": "轻量 Python、数据分析与数据库工作流，关闭重型前端设计包。",
  "icon": "🧪",
  "author": "@your-github-handle",
  "tags": ["python", "data"],
  "plugins": ["local-agents-hub"],
  "categories": ["dev"],
  "matchers": ["pyproject.toml", "requirements.txt", "*.ipynb"],
  "workflowHint": "switch_and_relay"
}
```

### Validation Rules (Checked Automatically by CI)
- `id`: unique lowercase slug (`[a-z0-9_.-]`).
- `plugins`: every entry must be a safe plugin directory name (no paths, no `..`, no spaces). Missing plugins on another user's machine are skipped gracefully or matched via `categories` (`core` | `dev` | `office` | `creative` | `browser` | `other`).
- `matchers`: optional level-1 workspace root filenames or glob patterns (max 12).
- `author`: your `@github-handle`.
- **No secrets or local file paths** anywhere in the JSON.

> Don't want to open a PR? Use the **[Scene Preset Submission Issue Form](.github/ISSUE_TEMPLATE/preset-submission.yml)** and maintainers will help merge it with your credit!

---

## 2. Local Development & Verification / 本地开发与自检

Requires **Node.js ≥ 20** (zero runtime dependencies; dev dependencies are only used to bundle `dist/app.html` and `docs/index.html`).

```sh
npm ci
npm run verify
agy plugin validate --strict --json .
```

### Engineering Guardrails
1. **Zero runtime dependencies** in `src/core/`, `src/mcp/`, `bin/`, and `test/` (`node:*` built-ins only).
2. **Never edit `~/.gemini/config/config.json`** — live plugin toggles must only invoke the official `agy plugin enable/disable` CLI.
3. **App-only mutations**: management RPCs must stay behind `relay_rpc` (`visibility: ["app"]`).
4. **Offline self-contained UI**: no external CDNs, fonts, or network calls; strict SHA-256 CSP (`default-src 'none'`).

Thank you for helping make Antigravity workflows cleaner and faster!
