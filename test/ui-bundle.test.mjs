import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Script } from "node:vm";
import { gunzipSync } from "node:zlib";
import { demoRpc, getDemoBundle } from "../src/core/demo-data.mjs";
import { copy } from "../src/ui/copy.js";
import { buildShareCardSvg, digestMarkdown, digestView } from "../src/ui/digest.js";
import { dietView, homeView, latencyView, xrayView } from "../src/ui/views.js";
import { presetDraft, recBanner } from "../src/ui/scenes.js";

const files = ["dist/app.html", "docs/index.html"];
const hash = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

for (const file of files) {
  test(`${file} is a complete, self-contained MCP App document`, () => {
    const bytes = readFileSync(new URL(`../${file}`, import.meta.url));
    assert.ok(bytes.length <= 285_000, `${file} takes ${bytes.length} bytes`);
    const html = bytes.toString("utf8").replace(/\r\n?/g, "\n");
    assert.match(html, /^<!doctype html>\s*<html\b[^>]*>\s*<head>[^]*<\/head>\s*<body>[^]*<\/body>\s*<\/html>\s*$/i);
    assert.match(html, /<title>AGY Relay<\/title>/);
    assert.match(html, /<main\b[^>]+id="panel"[^>]+role="tabpanel"/);
    assert.match(html, /<nav\b[^>]+role="tablist"/);
    assert.doesNotMatch(html, /<script\b[^>]*\bsrc\s*=/i);
    assert.doesNotMatch(html, /<link\b[^>]*\bstylesheet\b/i);
    assert.doesNotMatch(html, /__INLINE_(?:CSS|JS|PAYLOAD)__|__CSP__/);

    const [, csp] = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"\s*>/) ?? [];
    const [, css] = html.match(/<style>([^]*?)<\/style>/) ?? [];
    const [, encoded] = html.match(/<script id="relay-payload" type="application\/octet-stream">([A-Za-z0-9+/=]+)<\/script>/) ?? [];
    const [, loader] = html.match(/<script>([^]*?)<\/script>/) ?? [];
    assert.ok(csp && css && encoded && loader, "Missing CSP, inline stylesheet, SDK payload, or loader");
    assert.doesNotMatch(css, /@import\b|url\(\s*['"]?(?:https?:)?\/\//i);
    assert.doesNotMatch(html, /<(?:img|iframe|source|link)\b[^>]*(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i);
    for (const token of ["#09090b", "#0d0d10", "#121216", "#f5f5f7", "#ffffff", "#e5484d",
      ".shell-root", ".topbar", ".top-tabs", ".hub-page", ".hub-search", ".hub-card-grid", ".statusbar",
      ".aurora-focus", ".aurora-edge", ".sparkline", ".ruler", ".metrics", ".tbl-scroll"]) {
      assert.ok(css.includes(token), `Missing visual token ${token}`);
    }
    assert.match(css, /\[data-theme=light\]|\[data-theme="light"\]/);

    const sdkBundle = gunzipSync(Buffer.from(encoded, "base64")).toString("utf8");
    assert.doesNotThrow(() => new Script(loader));
    assert.doesNotThrow(() => new Script(sdkBundle));
    for (const key of ["copy-id", "prev-session", "next-session", "live-toggle", "tracking-toggle", "toggle_plugin",
      "get_presets", "save_preset", "delete_preset", "toggle_pin", "apply_preset", "undo_preset", "match_workspace",
      "get_workspace_hub", "poll_session_delta", "get_digest", "export_presets", "import_presets", "get_catalog",
      "install_catalog_preset", "set_session_tracking", "set_session_ignored", "pin_enabled_plugins",
      "set_project_pref", "preset-form", "undo-preset", "data-toggle", "plugin-search", "hub-search",
      "skill-search", "export-card", "toggle-catalog", "data-relay-apply", "pin-enabled", "fx-toggle",
      "data-pin-project", "data-note-project", "data-expand-skill"]) {
      assert.ok(sdkBundle.includes(key), `Missing control or RPC ${key}`);
    }
    for (const signature of ["ui/initialize", "ui/notifications/initialized", "ui/notifications/tool-result", "ui/message", "getHostCapabilities", "callServerTool", "relay_rpc"]) {
      assert.ok(sdkBundle.includes(signature), `Missing bundled MCP App SDK or app signature ${signature}`);
    }
    assert.ok(loader.includes("DecompressionStream('gzip')"));
    assert.equal(loader.includes("window.__AGY_RELAY_DEFAULT_DEMO__ = true"), file === "docs/index.html");

    assert.deepEqual(csp.split("; "), ["default-src 'none'", `script-src ${hash(loader)} ${hash(sdkBundle)}`,
      `style-src ${hash(css)}`, "img-src data:", "base-uri 'none'", "form-action 'none'"]);
  });
}

test("offline fixtures exercise both sessions, cache-break causes, and live handoff options", () => {
  const heavy = getDemoBundle();
  assert.deepEqual(new Set(heavy.activeAnalysis.cache.breaks.map(({ cause }) => cause)), new Set([
    "MODEL_SWITCH", "TTL_IDLE_EXPIRE", "SYSTEM_WAKEUP_SHIFT", "COMPACTION_RESET", "PREFIX_DRIFT_OTHER",
  ]));
  assert.ok(heavy.activeAnalysis.latency.totals.bgWaitSec > 0);
  assert.ok(heavy.activeAnalysis.latency.totals.userIdleSec > 0);
  assert.equal(heavy.handoffPreview.redactionCount, 1);
  assert.match(heavy.handoffPreview.markdown, /Workspace Git snapshot/);
  const revised = getDemoBundle({ handoffOptions: { maxChars: 8000, lang: "zh", includeGit: false, redactSecrets: false } });
  assert.ok(revised.handoffPreview.markdown.length <= 8000);
  assert.match(revised.handoffPreview.markdown, /会话交接/);
  assert.doesNotMatch(revised.handoffPreview.markdown, /Git 快照/);
  assert.equal(revised.handoffPreview.redactionCount, 0);
  const lean = getDemoBundle({ conversationId: "demo-lean" });
  assert.equal(lean.activeAnalysis.cache.health, "healthy");
  assert.equal(lean.handoffPreview.conversationId, lean.activeAnalysis.session.conversationId);
});

test("demo views render live charts, metrics, protected switches, editable scenes and undo", () => {
  const state = { ...getDemoBundle(), lang: "en" };
  const t = copy.en;
  const run = (method, params) => {
    const { startupAudit, presetState } = demoRpc(state, method, params);
    if (startupAudit) state.startupAudit = startupAudit;
    if (presetState) state.presetState = presetState;
  };
  const view = () => dietView(state, t);
  const xray = xrayView(state.activeAnalysis, t, "en");
  assert.equal(xray.match(/class="sparkline"/g).length, 3);
  assert.match(xray, /class="ruler"/);
  assert.equal(latencyView(state.activeAnalysis, t).match(/class="card metric /g).length, 6);
  assert.equal(view().match(/role="switch"/g).length, 6);
  assert.match(view(), /data-toggle="agy-relay"[^>]*disabled/);
  assert.deepEqual(state.presetState.presets.map((p) => p.id), ["video-studio", "minimal-coding", "design-desk"]);
  assert.match(dietView({ ...state, lang: "zh" }, copy.zh), /剪视频工作台/);
  const initial = state.startupAudit;
  run("toggle_plugin", { directory: "creative-pack", enabled: false });
  assert.ok(state.startupAudit.budget.budgetPct < initial.budget.budgetPct);
  run("toggle_pin", { directory: "hm-pack", pinned: true });
  assert.match(view(), /data-toggle="hm-pack"[^>]*disabled/);
  state.draftPreset = presetDraft(state);
  assert.match(view(), /id="preset-form"/);
  run("save_preset", { ...state.draftPreset, name: "Offline", plugins: ["creative-pack"] });
  state.draftPreset = null;
  run("save_preset", { ...presetDraft(state, "offline"), name: "<Review>" });
  assert.match(view(), /&lt;Review&gt;/);
  const before = state.startupAudit;
  run("apply_preset", { id: "offline" });
  assert.deepEqual(state.startupAudit.plugins.filter((p) => p.enabled).map((p) => p.directory),
    ["agy-relay", "creative-pack", "hm-pack"]);
  assert.match(view(), /id="undo-preset"/);
  run("undo_preset");
  assert.deepEqual(state.startupAudit, before);
  run("delete_preset", { id: "offline" });
  assert.doesNotMatch(view(), /&lt;Review&gt;|id="undo-preset"/);
});

test("v1.2 UI renders categorized compact plugin cards, workspace banner, digest view and sanitized SVG card", () => {
  const bundle = getDemoBundle();
  const state = {
    ...bundle, lang: "zh", pluginFilter: "all", pluginQuery: "", pluginGrouped: true, pluginShowDesc: false,
    expandedPlugins: new Set(), workspaceRec: bundle.workspaceRecommendation, digest: bundle.digests[7], digestDays: 7,
  };
  const compactHtml = dietView(state, copy.zh);
  assert.match(compactHtml, /class="plugin-group"/);
  assert.doesNotMatch(compactHtml, /class="plugin-detail"/);
  assert.match(recBanner(state, copy.zh), /design-desk/);

  state.expandedPlugins.add("remotion-pack");
  assert.match(dietView(state, copy.zh), /class="plugin-detail"[^>]*>.*Video composition/);

  state.pluginFilter = "cat:creative";
  const creativeHtml = dietView(state, copy.zh);
  assert.match(creativeHtml, /data-toggle="remotion-pack"/);
  assert.doesNotMatch(creativeHtml, /data-toggle="hm-pack"/);

  const dgHtml = digestView(state, copy.zh);
  assert.match(dgHtml, /id="export-card"/);
  assert.match(dgHtml, /class="digest-svg"/);
  const svg = buildShareCardSvg(state.digest, { lang: "zh", theme: "dark", startupAudit: state.startupAudit });
  assert.match(svg, /^<svg[^>]+width="1200" height="630"/);
  assert.match(svg, /AGY RELAY \/\/ 7D TELEMETRY DIGEST/);
  assert.doesNotMatch(svg, /Investigate a slow dashboard build/);
  assert.match(digestMarkdown(state.digest, { lang: "en", startupAudit: state.startupAudit }), /7-day session digest/);
});

test("v1.3 UI renders curated template catalog with author credit and switch-and-relay workflow", () => {
  const bundle = getDemoBundle();
  const catalog = demoRpc(bundle, "get_catalog");
  const state = {
    ...bundle, analysis: bundle.activeAnalysis, lang: "zh", catalog, catalogOpen: true,
    pluginFilter: "all", pluginQuery: "", pluginGrouped: true, pluginShowDesc: false, expandedPlugins: new Set(),
  };
  const html = dietView(state, copy.zh);
  assert.match(html, /id="catalog-box"/);
  assert.match(html, /@QuasarForge-boy/);
  assert.match(html, /前端视觉设计台/);
  assert.match(html, /data-catalog-apply="frontend-studio"/);
  assert.match(html, /data-relay-apply="video-studio"/);
});

test("v1.5 UI renders opt-in tracking pause, per-session ignore, pin-enabled control and single-accent card", () => {
  const bundle = getDemoBundle();
  const state = {
    ...bundle, analysis: bundle.activeAnalysis, lang: "zh", catalog: demoRpc(bundle, "get_catalog"),
    pluginFilter: "all", pluginQuery: "", pluginGrouped: true, pluginShowDesc: false, expandedPlugins: new Set(),
    digest: bundle.digests[7], digestDays: 7,
  };
  const dietHtml = dietView(state, copy.zh);
  assert.match(dietHtml, /id="pin-enabled"/);
  const dgHtml = digestView(state, copy.zh);
  assert.match(dgHtml, /data-ignore-session="demo-heavy"/);

  state.presetState = demoRpc(state, "set_session_ignored", { conversationId: "demo-heavy", ignored: true }).presetState;
  state.digest = demoRpc(state, "get_digest", { days: 7 });
  const ignoredHtml = digestView(state, copy.zh);
  assert.match(ignoredHtml, /id="restore-ignored"/);
  assert.doesNotMatch(ignoredHtml, /data-ignore-session="demo-heavy"/);

  state.presetState = demoRpc(state, "set_session_tracking", { enabled: false }).presetState;
  const pausedHtml = digestView(state, copy.zh);
  assert.match(pausedHtml, /id="enable-tracking"/);
  assert.match(pausedHtml, /id="goto-diet"/);
  assert.match(pausedHtml, /已暂停对话统计/);
});

test("v1.6 UI renders minimal AGY Relay overview hub, recent projects, recent files and skills inventory", () => {
  const bundle = getDemoBundle();
  const state = {
    ...bundle, analysis: bundle.activeAnalysis, lang: "zh", catalog: demoRpc(bundle, "get_catalog"),
    workspaceHub: bundle.workspaceHub, hubQuery: "", skillFilter: "all", skillQuery: "", skillsExpanded: false,
    pluginFilter: "all", pluginQuery: "", pluginGrouped: true, pluginShowDesc: false, expandedPlugins: new Set(),
  };
  const hubHtml = homeView(state, copy.zh);
  assert.match(hubHtml, /id="hub-search"/);
  assert.match(hubHtml, /video-studio/);
  assert.match(hubHtml, /data-copy-path=/);
  assert.match(hubHtml, /剪视频工作台/);
  state.hubQuery = "dashboard";
  const searchHtml = homeView(state, copy.zh);
  assert.match(searchHtml, /搜索结果/);
  assert.match(searchHtml, /dashboard-build-regression\.test\.ts/);

  const dietHtml = dietView(state, copy.zh);
  assert.match(dietHtml, /id="skills-panel"/);
  assert.match(dietHtml, /id="skill-search"/);
  assert.match(dietHtml, /workspace-review/);
});

test("v1.7 UI renders project pin/note controls and expandable SKILL.md detail drawers", () => {
  const bundle = getDemoBundle();
  const state = {
    ...bundle, analysis: bundle.activeAnalysis, lang: "zh", catalog: demoRpc(bundle, "get_catalog"),
    workspaceHub: bundle.workspaceHub, hubQuery: "", skillFilter: "all", skillQuery: "", skillsExpanded: false,
    expandedSkills: new Set(), editingProjectNote: null,
    pluginFilter: "all", pluginQuery: "", pluginGrouped: true, pluginShowDesc: false, expandedPlugins: new Set(),
  };
  const projectKey = state.workspaceHub.recentProjects.at(-1).projectKey;
  state.presetState = demoRpc(state, "set_project_pref", { projectKey, pinned: true, note: "Launch trailer work" }).presetState;
  state.workspaceHub = demoRpc(state, "get_workspace_hub");
  const hubHtml = homeView(state, copy.zh);
  assert.match(hubHtml, /is-pinned/);
  assert.match(hubHtml, /Launch trailer work/);
  assert.match(hubHtml, /data-pin-project=/);
  assert.match(hubHtml, /data-note-project=/);

  state.editingProjectNote = { projectKey, note: "Launch trailer work" };
  assert.match(homeView(state, copy.zh), /id="proj-note-form"/);

  const dupSkill = state.startupAudit.skills.find((s) => s.duplicate);
  assert.ok(dupSkill && dupSkill.description);
  state.expandedSkills.add(`${dupSkill.source}::${dupSkill.name}`);
  const dietHtml = dietView(state, copy.zh);
  assert.match(dietHtml, /class="skill-detail"/);
  assert.match(dietHtml, /同名重复来源/);
});
