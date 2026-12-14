import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { appendFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { demoRpc, getDemoBundle } from "../src/core/demo-data.mjs";
import { buildDigest, formatDigestMarkdown } from "../src/core/digest.mjs";
import { evaluateAlert, pollSessionDelta } from "../src/core/live-watch.mjs";
import { emptyState, exportPresetBundle, importPresetBundle, upsert } from "../src/core/preset-model.mjs";
import { exportPresets, importPresets, loadPresetState, savePreset } from "../src/core/presets.mjs";
import { analyzeSession } from "../src/core/sessions.mjs";
import { buildStartupReport } from "../src/core/startup-report.mjs";
import { detectWorkspaceSignals, parseWorkspacePath, recommendPreset } from "../src/core/workspace-match.mjs";
import { createRelayMcpRuntime } from "../src/mcp/server.mjs";
import { iso, jsonl, planner, put, putJson, record, tempWorkspace, writeSession } from "./fixtures.mjs";

function setup(t) {
  const { root, paths } = tempWorkspace(t);
  paths.dataDir = path.join(root, "relay-data");
  const workspace = path.join(root, "private parent", "Studio 中");
  put(path.join(workspace, "remotion.config.mjs"), "");
  put(path.join(workspace, "nested", "package.json"), "");
  return { root, paths, workspace };
}

test("startup categories use all metadata fields, exact word boundaries and stable precedence", () => {
  const plugins = [
    { directory: "agy-relay" }, { name: "settings-drive" }, { displayName: "GMail Chrome" },
    { description: "Browser for Figma" }, { directory: "3D-code" }, { directory: "hm-pack" },
    { directory: "codec-calendarish" },
  ].map((p) => ({ name: "fixture", directory: "fixture", ...p }));
  const report = buildStartupReport({ plugins, skills: [], servers: [] });
  assert.deepEqual(report.plugins.map((p) => p.category), ["core", "core", "office", "browser", "creative", "dev", "other"]);
});

test("workspace parsing decodes Windows and POSIX URLs and rejects invalid or remote inputs", (t) => {
  const { workspace } = setup(t);
  assert.equal(parseWorkspacePath(pathToFileURL(workspace).href), workspace);
  assert.equal(parseWorkspacePath("file:///D:/My%20Projects/%E4%B8%AD"), "D:\\My Projects\\中");
  assert.equal(parseWorkspacePath("file:///d%3A/My%20Projects"), "d:\\My Projects");
  assert.equal(parseWorkspacePath("file:///home/alice/My%20Project"), "/home/alice/My Project");
  assert.equal(parseWorkspacePath(workspace), workspace);
  assert.equal(parseWorkspacePath("."), process.cwd());
  for (const bad of [null, "", "https://host", "file://remote/folder", "file:///bad%00name", "file:///%GG", "\\\\host\\share"]) {
    assert.equal(parseWorkspacePath(bad), null);
  }
});

test("workspace detection reads only the first four accessible roots and never descends", (t) => {
  const { root, workspace } = setup(t);
  const roots = [path.join(root, "missing"), workspace];
  for (const name of ["AppScope", "demo.blend", "figma.config.ts", "nuxt.config.js", "pyproject.toml"]) {
    put(path.join(workspace, name), "");
  }
  for (let i = 1; i <= 4; i++) {
    const dir = path.join(root, "extra-" + i);
    put(path.join(dir, i === 4 ? "package.json" : "file-" + i), "");
    roots.push(dir);
  }
  const data = detectWorkspaceSignals(roots);
  assert.equal(data.workspaceLabel, "Studio 中");
  assert.deepEqual(data.signals, ["harmonyos", "video", "creative", "design", "web", "python"]);
  assert.ok(data.entries.includes("file-3"));
  assert.ok(!data.entries.includes("package.json"));
  put(path.join(workspace, "package.json"), "");
  assert.ok(detectWorkspaceSignals([workspace]).signals.includes("node"));
  assert.doesNotMatch(JSON.stringify(data), /private parent/);
});

test("explicit root and label patterns outrank heuristics, and installed enabled sets determine activity", (t) => {
  const { workspace } = setup(t);
  const presetState = emptyState();
  presetState.pinnedPlugins.push("keep");
  upsert(presetState, { name: "Video", plugins: ["remotion"] });
  upsert(presetState, { name: "Studio", plugins: ["draw", "missing"], matchers: ["REMOTION.*.mjs"] });
  const startupAudit = { plugins: ["agy-relay", "keep", "draw", "remotion"].map((directory) => ({
    directory, enabled: directory !== "remotion", category: directory === "draw" ? "creative" : "other",
  })) };
  const recommend = () => recommendPreset({ workspacePaths: [pathToFileURL(workspace).href], presetState, startupAudit });
  const best = recommend();
  assert.equal(best.recommendedPresetId, "studio");
  assert.equal(best.confidence, "high");
  assert.equal(best.alreadyActive, true);
  assert.equal(best.candidates[1].confidence, "medium");
  assert.doesNotMatch(JSON.stringify(best), /private parent|remotion\.config|agy-relay-test-/);
  startupAudit.plugins[1].enabled = false;
  assert.equal(recommend().alreadyActive, false);
  presetState.presets[1].matchers = ["diO 中"];
  assert.equal(recommend().confidence, "high");
  presetState.presets[1].matchers = [];
  assert.equal(recommend().recommendedPresetName, "Video");
  assert.equal(recommend().confidence, "medium");
  presetState.presets.shift();
  assert.equal(recommend().recommendedPresetId, "studio");
  assert.equal(recommendPreset({ presetState, startupAudit }).recommendedPresetId, null);
});

test("legacy presets gain matchers, edits preserve them, and malformed patterns cannot overwrite state", (t) => {
  const { paths } = setup(t);
  const file = putJson(path.join(paths.dataDir, "presets.json"), {
    ...emptyState(), presets: [{ id: "work", name: "Work", plugins: [] }],
  });
  assert.deepEqual(loadPresetState({ paths }).presets[0].matchers, []);
  savePreset({ paths, name: "Build", id: "work", matchers: [" *.blend ", "*.blend", "AppScope"] });
  savePreset({ paths, name: "Model", id: "work" });
  assert.deepEqual(loadPresetState({ paths }).presets[0].matchers, ["*.blend", "AppScope"]);
  const before = readFileSync(file);
  for (const matchers of [null, {}, Array(13).fill("*"), [1], ["  "], ["a\nb"], ["a".repeat(65)]]) {
    assert.throws(() => savePreset({ paths, name: "Invalid", matchers }), /matcher/i);
    assert.deepEqual(readFileSync(file), before);
  }
  assert.deepEqual(savePreset({ paths, name: "Model", id: "work", matchers: [] }).preset.matchers, []);
});

test("shareable preset bundles allow only portable fields and merge pins and presets without losing undo", (t) => {
  const { workspace, paths } = setup(t);
  const state = emptyState();
  state.pinnedPlugins = ["keep", "keep"];
  upsert(state, { id: "edit", name: "Edit", plugins: ["a", "a"], matchers: ["*.blend", "/private parent/root"] });
  Object.assign(state.presets[0], { localPath: workspace, name: "Edit D:\\private parent\\secret" });
  state.activePresetId = "edit";
  state.lastSnapshot = { enabledPlugins: ["a"], localPath: workspace };
  const bundle = exportPresetBundle(state);
  assert.equal(bundle.format, "agy-relay-presets");
  assert.equal(bundle.schemaVersion, 1);
  assert.ok(Number.isFinite(Date.parse(bundle.exportedAt)));
  assert.deepEqual(bundle.pinnedPlugins, ["agy-relay", "keep"]);
  assert.deepEqual(Object.keys(bundle.presets[0]).sort(), ["icon", "id", "matchers", "name", "plugins"]);
  assert.deepEqual(bundle.presets[0].matchers, ["*.blend"]);
  assert.doesNotMatch(JSON.stringify(bundle), /activePresetId|lastSnapshot|updatedAt|private parent|localPath/);
  const saved = { ...emptyState(), activePresetId: "edit", pinnedPlugins: ["local"], lastSnapshot: state.lastSnapshot };
  upsert(saved, { id: "edit", name: "Original" });
  putJson(path.join(paths.dataDir, "presets.json"), saved);
  const extra = { id: "new", name: "New", plugins: ["b", "b"] };
  bundle.presets.push(extra, extra);
  const { importedCount, updatedCount, skippedCount, presetState } = importPresets({ paths, bundle });
  assert.deepEqual([importedCount, updatedCount, skippedCount], [1, 1, 1]);
  assert.deepEqual(presetState.lastSnapshot, saved.lastSnapshot);
  assert.equal(presetState.activePresetId, "edit");
  assert.deepEqual(presetState.pinnedPlugins, ["agy-relay", "local", "keep"]);
  assert.deepEqual(presetState.presets[1].plugins, ["b"]);
  assert.deepEqual(exportPresets({ paths }).presets[0], bundle.presets[0]);
  assert.deepEqual(readdirSync(paths.dataDir), ["presets.json"]);
});

test("strict bundle validation rejects unsafe pins, duplicate records with invalid fields, and partial merges", () => {
  const state = emptyState();
  const item = { id: "one", name: "One", plugins: ["safe"] };
  const bundle = { schemaVersion: 1, presets: [item] };
  for (const bad of [null, [], {}, { ...bundle, format: "other" }, { ...bundle, schemaVersion: 2 },
    { ...bundle, pinnedPlugins: ["../escape"] }, { ...bundle, lastSnapshot: {} }, { ...bundle, presets: "x" }]) {
    assert.throws(() => importPresetBundle(state, bad));
  }
  for (const fields of [{ id: "../../" }, { name: "" }, { icon: "<bad>" }, { icon: 1 }, { icon: "123456789" },
    { plugins: ["-flag"] }, { plugins: ["bad/path"] }, { matchers: [null] }, { unexpected: true }]) {
    assert.throws(() => importPresetBundle(state, { ...bundle, presets: [item, { ...item, ...fields }] }));
    assert.deepEqual(state, emptyState());
  }
  assert.throws(() => importPresetBundle(state, bundle, { mode: "replace" }));
  assert.equal(importPresetBundle(state, bundle).importedCount, 1);
});

test("alert thresholds include their boundaries and take priority over a newly observed cold break", () => {
  const latestBreak = { wastedTokens: 30000 };
  const cache = { coldBreakCount: 2, breaks: [{ wastedTokens: 48000 }, latestBreak] };
  const alert = (latestContextTokens, prevBreakCount = 1) => evaluateAlert({ ...cache, latestContextTokens }, { prevBreakCount });
  assert.deepEqual(alert(360000), { level: "critical", code: "near_compaction_400k", latestContextTokens: 360000, threshold: 400000 });
  assert.deepEqual(alert(260000), { level: "warning", code: "soft_260k", latestContextTokens: 260000, threshold: 260000 });
  assert.deepEqual(alert(259999), { level: "warning", code: "new_cold_break", latestContextTokens: 259999, latestBreak });
  assert.deepEqual(alert(100, 2), { level: "none", code: "ok", latestContextTokens: 100 });
  latestBreak.wastedTokens--;
  assert.equal(alert(100).code, "ok");
});

function cursor({ byteOffset, size, mtimeMs, analysis }) {
  return { byteOffset, prevSize: size, prevMtimeMs: mtimeMs, prevBreakCount: analysis.cache.coldBreakCount };
}

test("polling the latest unchanged transcript does no content reads, appends use byte positions, truncation resets", async (t) => {
  const { paths } = setup(t);
  const file = writeSession(paths, "watch", [record(0, "USER_INPUT", 0, { content: "视频🎬" }), planner(1, 1, 50000, 0)]);
  const first = await pollSessionDelta({ paths });
  assert.equal(first.deltaSteps, 2);
  assert.equal(first.byteOffset, fs.statSync(file).size);
  const reads = [], originals = {};
  for (const name of ["readFileSync", "createReadStream", "openSync", "readSync"]) {
    originals[name] = fs[name];
    fs[name] = (...args) => {
      reads.push([name, args[3], args[4]]);
      return originals[name](...args);
    };
  }
  syncBuiltinESMExports();
  try {
    const same = await pollSessionDelta({ paths, ...cursor(first), prevMtimeMs: first.mtimeMs + 0.9 });
    assert.deepEqual(same, { changed: false, conversationId: "watch", size: first.size,
      byteOffset: first.byteOffset, mtimeMs: first.mtimeMs });
    assert.deepEqual(reads, []);
    const tail = jsonl([planner(2, 3, 40000, 5000, { content: "变更" }), planner(3, 6, 600, 45000)]);
    appendFileSync(file, tail);
    reads.length = 0;
    const change = await pollSessionDelta({ paths, conversationId: "watch", ...cursor(first) });
    assert.deepEqual(reads.find(([name]) => name === "readSync"), ["readSync", Buffer.byteLength(tail), first.byteOffset]);
    assert.equal(change.addedBytes, Buffer.byteLength(tail));
    assert.equal(change.deltaSteps, 2);
    assert.equal(change.reset, false);
    assert.equal(change.alert.code, "new_cold_break");
    assert.deepEqual(change.analysis, await analyzeSession("watch", { paths }));
    writeFileSync(file, jsonl([planner(0, 0, 123, 0)]));
    const reset = await pollSessionDelta({ paths, ...cursor(change) });
    assert.equal(reset.reset, true);
    assert.equal(reset.addedBytes, reset.size);
    assert.equal(reset.deltaSteps, 1);
    assert.equal(reset.analysis.cache.latestContextTokens, 123);
    assert.equal(reset.analysis.cache.coldBreakCount, 0);
    const rewrite = await pollSessionDelta({ paths, ...cursor(reset), prevMtimeMs: reset.mtimeMs - 5 });
    assert.equal(rewrite.changed, true);
    assert.equal(rewrite.addedBytes, 0);
  } finally {
    Object.assign(fs, originals);
    syncBuiltinESMExports();
  }
  await assert.rejects(pollSessionDelta({ paths, conversationId: "../watch" }), /not found/);
});

test("digest weights all step contexts, counts all step types and reports UTC dates, causes and ranked titles", async (t) => {
  const { paths } = setup(t);
  const nowMs = Date.parse(iso(3600));
  writeSession(paths, "large", [
    record(0, "USER_INPUT", 0, { content: "Check D:\\private parent\\client\\build" }),
    planner(1, 2, 40000, 0), record(2, "GENERIC", 4, { content: "Created At: " + iso(4) + "\nCompleted At: " + iso(7) }),
    planner(3, 10, 10000, 40000), record(4, "SYSTEM_MESSAGE", 18), planner(5, 20, 40000, 10000),
  ], { mtime: 20 });
  writeSession(paths, "medium", [
    record(0, "USER_INPUT", 0, { content: "Check token=hidden-value" }),
    planner(1, 1, 16000, 0), planner(2, 5, 12000, 0, { model: "alternate" }),
  ], { mtime: 5 });
  writeSession(paths, "small", [
    record(0, "USER_INPUT", 0, { content: "Read /private parent/secret" }), planner(1, 1, 8000, 2000),
  ], { mtime: -6 * 86400 });
  writeSession(paths, "tiny", [planner(0, 1, 4000, 1000)], { mtime: -86400 });
  writeSession(paths, "older", [planner(0, 2, 900000, 0)], { mtime: -10 * 86400 });
  writeSession(paths, "future", [planner(0, 1, 800000, 0)], { mtime: 7200 });
  const d = await buildDigest({ paths, nowMs });
  assert.equal(d.generatedAt, iso(3600));
  assert.equal(d.sessionCount, 4);
  assert.equal(d.totalSteps, 12);
  assert.deepEqual([d.totalActiveSec, d.totalModelSec, d.totalToolSec, d.totalBgWaitSec], [18, 15, 3, 8]);
  assert.equal(d.weightedCacheHitRate, 53000 / 183000);
  assert.equal(d.peakContextTokens, 50000);
  assert.equal(d.totalColdBreaks, 2);
  assert.equal(d.totalWastedTokens, 52000);
  assert.deepEqual(d.causeBreakdown, [
    { cause: "SYSTEM_WAKEUP_SHIFT", count: 1, wastedTokens: 40000, share: 40000 / 52000 },
    { cause: "MODEL_SWITCH", count: 1, wastedTokens: 12000, share: 12000 / 52000 },
  ]);
  assert.deepEqual(d.topSessions.map((s) => s.conversationId), ["large", "medium", "small"]);
  assert.equal(d.dailyBuckets.length, 7);
  assert.equal(d.dailyBuckets[0].date, "2026-05-06");
  assert.equal(d.dailyBuckets[1].cacheHitRate, 0);
  assert.deepEqual(d.dailyBuckets.at(-1), { date: "2026-05-12", sessions: 2, peakContextTokens: 50000,
    cacheHitRate: 50000 / 168000, coldBreaks: 2, wastedTokens: 52000 });
  const month = await buildDigest({ paths, days: 30, nowMs });
  assert.equal(month.dailyBuckets.length, 30);
  assert.equal(month.sessionCount, 5);
  assert.equal(month.topSessions[0].conversationId, "older");
  const en = formatDigestMarkdown(d, { startupAudit: { budget: { budgetPct: 72.1 } } });
  const zh = formatDigestMarkdown(d, { lang: "zh" });
  assert.match(en, /session digest/);
  assert.match(en, /72\.1%/);
  assert.match(zh, /会话摘要/);
  assert.match(zh, /模型切换/);
  assert.doesNotMatch(JSON.stringify(d) + en + zh, /private parent|hidden-value|secret|D:\\/);
});

test("empty digest is zero-filled and invalid day or session limits fail before discovery", async (t) => {
  const { paths } = setup(t);
  const empty = await buildDigest({ paths, days: 90, limit: 100 });
  assert.equal(empty.dailyBuckets.length, 90);
  assert.equal(empty.weightedCacheHitRate, 0);
  assert.equal(empty.sessionCount, 0);
  for (const params of [{ days: 0 }, { days: 91 }, { days: 1.5 }, { limit: 101 }, { limit: "7" }, { limit: -1 }]) {
    await assert.rejects(buildDigest({ paths, ...params }), RangeError);
  }
});

function runtimeFor(paths) {
  const runtime = createRelayMcpRuntime({ paths });
  const request = (method, params) => runtime.handleRequest({ jsonrpc: "2.0", id: 1, method, params });
  const call = (name, args) => request("tools/call", { name, arguments: args });
  const rpc = (method, params) => call("relay_rpc", { method, params });
  return { request, call, rpc };
}

test("only the app RPC exposes Phase 1 methods, and session responses omit raw workspace URIs", async (t) => {
  const { paths, workspace } = setup(t);
  const file = writeSession(paths, "live", [planner(0, 0, 360000, 0)]);
  const now = new Date(Date.now() - 2000);
  fs.utimesSync(file, now, now);
  const sqlite = await import("node:sqlite").catch(() => null);
  if (sqlite) {
    const db = new sqlite.DatabaseSync(path.join(paths.agyDir, "conversation_summaries.db"));
    try {
      db.exec("CREATE TABLE conversations (id TEXT, workspace_uris TEXT)");
      db.prepare("INSERT INTO conversations VALUES (?, ?)").run("live", JSON.stringify([pathToFileURL(workspace).href]));
    } finally {
      db.close();
    }
  }
  const { request, call, rpc } = runtimeFor(paths);
  const { tools } = (await request("tools/list")).result;
  assert.deepEqual(tools.map((tool) => tool.name), ["open_relay", "relay_rpc"]);
  assert.deepEqual(tools[1]._meta.ui.visibility, ["app"]);
  assert.ok(tools[0].inputSchema.properties.tab.enum.includes("digest"));
  for (const method of ["match_workspace", "poll_session_delta", "get_digest", "export_presets", "import_presets"]) {
    assert.ok(tools[1].inputSchema.properties.method.enum.includes(method));
    assert.equal((await call(method, {})).error.code, -32602);
  }
  const data = async (method, params) => {
    const response = await rpc(method, params);
    assert.equal(response.error, undefined, JSON.stringify(response.error));
    assert.ok(!response.result.isError, response.result.content[0].text);
    return response.result.structuredContent;
  };
  const saved = await data("save_preset", { name: "Film", plugins: ["video"], matchers: ["remotion.*"] });
  const bundle = await data("export_presets");
  assert.deepEqual(bundle.presets[0].matchers, saved.preset.matchers);
  assert.equal((await data("import_presets", { bundle })).updatedCount, 1);
  const match = await data("match_workspace", { workspacePaths: [workspace] });
  assert.equal(match.recommendedPresetId, "film");
  if (sqlite) assert.deepEqual(await data("match_workspace", { conversationId: "live" }), match);
  const digest = await data("get_digest", { days: 30 });
  assert.equal(digest.sessionCount, 1);
  const delta = await data("poll_session_delta");
  assert.equal(delta.alert.level, "critical");
  assert.equal((await data("poll_session_delta", cursor(delta))).changed, false);
  const analysis = await data("analyze_session", { conversationId: "live" });
  const opened = (await call("open_relay", { tab: "digest" })).result.structuredContent;
  assert.equal(opened.tab, "digest");
  assert.deepEqual(opened.activeAnalysis, analysis);
  assert.equal(analysis.alert.code, "near_compaction_400k");
  assert.equal(analysis.workspaceLabel, sqlite ? "Studio 中" : "");
  assert.doesNotMatch(JSON.stringify([opened, await data("list_sessions"), delta, match, digest]), /workspaceUris|private(%20| )parent/);
});

test("RPC rejects malformed Phase 1 inputs with -32602 and never accepts path overrides", async (t) => {
  const { paths } = setup(t);
  const { rpc } = runtimeFor(paths);
  for (const [method, params] of [
    ["get_digest", { days: "7" }], ["get_digest", { days: 91 }], ["get_digest", { limit: 0 }],
    ["match_workspace", { workspacePaths: [1] }], ["match_workspace", { conversationId: "../bad" }],
    ["match_workspace", { workspacePaths: ["https://example.com"] }],
    ["poll_session_delta", { byteOffset: -1 }], ["poll_session_delta", { prevMtimeMs: null }],
    ["poll_session_delta", { prevBreakCount: 1.1 }], ["poll_session_delta", { paths }],
    ["export_presets", { out: "bad" }], ["import_presets", { bundle: null }],
    ["import_presets", { bundle: { schemaVersion: 1, presets: [], pinnedPlugins: ["../bad"] } }],
    ["import_presets", { mode: "replace", bundle: { schemaVersion: 1, presets: [] } }],
    ["save_preset", { name: "Bad", matchers: [1] }],
  ]) assert.equal((await rpc(method, params)).error?.code, -32602, method);
});

test("CLI saves matchers, recommends, exports atomically, imports, protects config and formats digests", (t) => {
  const { paths, root, workspace } = setup(t);
  const env = { ...process.env, AGY_RELAY_AGY_DIR: paths.agyDir, AGY_RELAY_DATA_DIR: paths.dataDir,
    AGY_RELAY_CONFIG_DIR: paths.configDir, AGY_RELAY_AGENTS_DIR: paths.agentsDir };
  const cli = fileURLToPath(new URL("../bin/agy-relay.mjs", import.meta.url));
  function run(status, ...args) {
    const result = spawnSync(process.execPath, [cli, ...args], { env, encoding: "utf8", cwd: workspace, timeout: 10000 });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr || result.stdout);
    return result.stdout;
  }
  const json = (...args) => JSON.parse(run(0, ...args, "--json"));
  const saved = json("preset", "save", "Director", "--plugins", "video", "--matchers", "remotion.*,*.blend");
  assert.deepEqual(saved.preset.matchers, ["remotion.*", "*.blend"]);
  const match = json("preset", "recommend", "--workspace", workspace);
  assert.equal(match.recommendedPresetId, "director");
  assert.doesNotMatch(JSON.stringify(match), /private parent/);
  assert.match(run(0, "preset", "recommend"), /Director/);
  const bundle = JSON.parse(run(0, "preset", "export"));
  const out = put(path.join(root, "bundle.json"), "old");
  run(0, "preset", "export", "--out", out);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")).presets, bundle.presets);
  json("preset", "delete", "director");
  assert.equal(json("preset", "import", out).importedCount, 1);
  assert.deepEqual(loadPresetState({ paths }).presets[0].matchers, saved.preset.matchers);
  const config = put(path.join(paths.configDir, "config.json"), "{}");
  run(2, "preset", "export", "--out", config);
  assert.equal(readFileSync(config, "utf8"), "{}");
  assert.equal(json("digest", "--days", "30").dailyBuckets.length, 30);
  assert.match(run(0, "digest", "--lang", "zh", "--md"), /^# .*会话摘要/);
  run(2, "digest", "--days", "91");
  run(2, "digest", "--lang", "fr");
});

test("demo RPC fixtures use the same match, watch, alert, digest and preset contracts offline", () => {
  const bundle = getDemoBundle();
  const run = (method, params) => demoRpc(bundle, method, params);
  assert.deepEqual(bundle.startupAudit.plugins.map((p) => p.category), ["core", "core", "creative", "creative", "creative", "dev"]);
  assert.ok(bundle.presetState.presets.every((p) => p.matchers.length));
  assert.deepEqual(run("match_workspace"), bundle.workspaceRecommendation);
  assert.equal(run("match_workspace").recommendedPresetId, "design-desk");
  assert.equal(run("match_workspace", { conversationId: "demo-lean" }).recommendedPresetId, "minimal-coding");
  const delta = run("poll_session_delta");
  assert.equal(delta.alert.code, "soft_260k");
  assert.equal(run("poll_session_delta", cursor(delta)).changed, false);
  assert.equal(run("poll_session_delta", { conversationId: "demo-lean" }).alert.code, "ok");
  for (const days of [7, 30]) {
    const digest = run("get_digest", { days });
    assert.deepEqual(digest, bundle.digests[days]);
    assert.equal(digest.dailyBuckets.length, days);
    assert.ok(digest.totalWastedTokens > 0);
  }
  assert.ok(bundle.digests[30].sessionCount > bundle.digests[7].sessionCount);
  const exported = run("export_presets");
  assert.equal(run("import_presets", { bundle: exported }).updatedCount, 3);
  assert.throws(() => run("import_presets", { bundle: { ...exported, pinnedPlugins: ["../unsafe"] } }));
});
