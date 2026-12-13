import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Script } from "node:vm";
import { gunzipSync } from "node:zlib";
import { demoRpc, getDemoBundle } from "../src/core/demo-data.mjs";
import { copy } from "../src/ui/copy.js";
import { dietView, latencyView, xrayView } from "../src/ui/views.js";
import { presetDraft } from "../src/ui/scenes.js";

const files = ["dist/app.html", "docs/index.html"];
const hash = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

for (const file of files) {
  test(`${file} is a complete, self-contained MCP App document`, () => {
    const bytes = readFileSync(new URL(`../${file}`, import.meta.url));
    assert.ok(bytes.length <= 245_000, `${file} takes ${bytes.length} bytes`);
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
    for (const token of ["#0f0b07", "#f8f5ef", "#e2a044", "#b86f10", "--c-sage", "--c-lilac", "--c-rose",
      "--c-wheat", "--c-azure", ".eyebrow-rule", "data:image/svg+xml", ".sparkline", ".ruler", ".metrics", ".tbl-scroll", ".kicker"]) {
      assert.ok(css.includes(token), `Missing visual token ${token}`);
    }
    assert.match(css, /\[data-theme=light\]|\[data-theme="light"\]/);

    const sdkBundle = gunzipSync(Buffer.from(encoded, "base64")).toString("utf8");
    assert.doesNotThrow(() => new Script(loader));
    assert.doesNotThrow(() => new Script(sdkBundle));
    for (const key of ["copy-id", "prev-session", "next-session", "toggle_plugin", "get_presets", "save_preset",
      "delete_preset", "toggle_pin", "apply_preset", "undo_preset", "preset-form", "undo-preset", "data-toggle"]) {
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
