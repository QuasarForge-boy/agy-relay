import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { installCatalogPreset } from "../src/core/catalog.mjs";
import { demoRpc, getDemoBundle } from "../src/core/demo-data.mjs";
import { buildDigest } from "../src/core/digest.mjs";
import { togglePlugin, withPluginLock } from "../src/core/plugin-control.mjs";
import { emptyState, pinEnabled, setSessionIgnored, setTracking } from "../src/core/preset-model.mjs";
import {
  applyPreset, loadPresetState, savePreset, setSessionTracking, toggleIgnoredSession, undoLastPreset,
} from "../src/core/presets.mjs";
import { auditStartup } from "../src/core/startup-diet.mjs";
import { createRelayMcpRuntime } from "../src/mcp/server.mjs";
import { planner, put, putJson, tempWorkspace, writeSession } from "./fixtures.mjs";

function setup(t) {
  const { root, paths } = tempWorkspace(t);
  paths.dataDir = path.join(root, "relay-data");
  const plugin = (name, ...parts) => path.join(paths.configDir, "plugins", name, ...parts);
  const install = (name, enabled) => putJson(plugin(name, "plugin.json"), { name, disabled: !enabled });
  const session = (id, tokens = 100) => {
    const file = writeSession(paths, id, [planner(0, 0, tokens, 0)]);
    const recent = new Date(Date.now() - 1000);
    fs.utimesSync(file, recent, recent);
    return file;
  };
  return { paths, plugin, install, session };
}

function runtimeFor(paths, runner) {
  const runtime = createRelayMcpRuntime({ paths, runner });
  const request = (method, params) => runtime.handleRequest({ jsonrpc: "2.0", id: 1, method, params });
  const call = (method, params) => request("tools/call", { name: "relay_rpc", arguments: { method, params } });
  const rpc = async (method, params) => {
    const { result, error } = await call(method, params);
    assert.ifError(error);
    assert.ok(!result.isError, result.content[0].text);
    return result.structuredContent;
  };
  const open = async (args = {}) => (await request("tools/call", { name: "open_relay", arguments: args })).result;
  return { request, call, rpc, open };
}

// Record attempts as well as successful reads. Session discovery can silently catch filesystem errors.
async function observeReads(action) {
  const files = [], originals = {};
  for (const key of ["realpathSync", "readdirSync", "statSync", "readFileSync", "createReadStream"]) {
    originals[key] = fs[key];
    fs[key] = (file, ...args) => {
      files.push(String(file));
      return originals[key](file, ...args);
    };
  }
  syncBuiltinESMExports();
  try {
    await action();
  } finally {
    Object.assign(fs, originals);
    syncBuiltinESMExports();
  }
  return files;
}

test("plugin audits use manifest priority, merge hook files and deduplicate MCP keys per plugin", (t) => {
  const { paths, plugin, install } = setup(t);
  install("standard", true);
  putJson(plugin("standard", ".agent-plugin", "plugin.json"), { name: "shadow" });
  putJson(plugin("standard", ".mcp.json"), { mcpServers: { shared: {} } });
  put(plugin("agent", "plugin.json"), "{");
  putJson(plugin("agent", ".agent-plugin", "plugin.json"), { name: "first" });
  putJson(plugin("agent", ".claude-plugin", "plugin.json"), { name: "second" });
  putJson(plugin("agent", "mcp_config.json"), { mcpServers: { shared: { disabled: true }, legacy: {} } });
  putJson(plugin("agent", ".mcp.json"), { mcpServers: { shared: {}, modern: {} } });
  putJson(plugin("agent", "hooks.json"), { hooks: { Start: [{}] } });
  putJson(plugin("agent", "hooks", "hooks.json"), { hooks: { End: [{}, {}] } });
  putJson(plugin("claude", "plugin.json"), []);
  putJson(plugin("claude", ".agent-plugin", "plugin.json"), false);
  putJson(plugin("claude", ".claude-plugin", "plugin.json"), { name: "third", disabled: true });
  put(plugin("claude", "hooks.json"), "{");
  putJson(plugin("claude", "hooks", "hooks.json"), { hooks: [{}] });
  put(plugin("claude", "mcp_config.json"), '{"mcpServers":{"broken":{}}');
  putJson(plugin("claude", ".mcp.json"), { mcpServers: { only: {} } });
  put(plugin("broken", "plugin.json"), "bad");
  put(plugin("broken", ".mcp.json"), "{");
  put(plugin("broken", "hooks"), "not a directory");
  fs.symlinkSync(plugin("missing"), plugin("broken", ".agent-plugin"), "junction");

  const { plugins, heavyMcps } = auditStartup({ paths });
  const byDir = Object.fromEntries(plugins.map((p) => [p.directory, [p.name, p.enabled, p.mcpCount, p.hookCount]]));
  assert.deepEqual(byDir, {
    standard: ["standard", true, 1, 0], agent: ["first", true, 3, 3],
    claude: ["third", false, 1, 1], broken: ["broken", true, 0, 0],
  });
  const agent = heavyMcps.filter((s) => s.pluginName === "first");
  assert.deepEqual(agent.map((s) => [s.serverKey, s.active]), [["legacy", true], ["modern", true], ["shared", false]]);
});

test("the FIFO lock releases after synchronous throws, rejected tasks and failed toggles", async (t) => {
  const { paths, install } = setup(t);
  install("one", true);
  install("two", true);
  const order = [];
  const runner = async (dir) => {
    order.push(dir);
    await setImmediate();
    if (dir === "one") throw new Error("mock CLI failure");
    return { ok: true };
  };
  const results = await Promise.allSettled([
    withPluginLock(async () => { await setImmediate(); order.push("start"); throw new Error("rejected"); }),
    withPluginLock(() => { order.push("second"); throw new Error("sync"); }),
    togglePlugin("one", false, { paths, runner }),
    togglePlugin("agy-relay", false, { paths, runner }),
    togglePlugin("two", false, { paths, runner }),
  ]);
  assert.deepEqual(order, ["start", "second", "one", "two"]);
  assert.equal(results[0].reason.message, "rejected");
  assert.equal(results[1].reason.message, "sync");
  assert.equal(results[2].value.ok, false);
  assert.equal(results[3].reason.code, "SELF_PROTECTED");
  assert.equal(results[4].value.ok, true);
});

test("concurrent toggles, apply, undo and catalog installs run one entire transition at a time", async (t) => {
  const { paths, install } = setup(t);
  install("old", true);
  install("remotion-pack", false);
  install("gdocs", false);
  savePreset({ paths, name: "Video", plugins: ["remotion-pack"] });
  const calls = [];
  let active = 0, peak = 0;
  const runner = async (name, enabled) => {
    peak = Math.max(peak, ++active);
    calls.push([name, enabled]);
    await setImmediate();
    install(name, enabled);
    active--;
  };
  const options = { paths, runner };
  const results = await Promise.all([
    togglePlugin("gdocs", true, options),
    applyPreset({ ...options, id: "video" }),
    undoLastPreset(options),
    installCatalogPreset({ ...options, templateId: "video-3d-studio", id: "shared", apply: true }),
    installCatalogPreset({ ...options, templateId: "google-office", id: "shared", apply: true }),
    togglePlugin("old", true, options),
  ]);
  assert.ok(results.every((result) => result.ok));
  assert.equal(peak, 1);
  assert.deepEqual(calls, [
    ["gdocs", true],
    ["remotion-pack", true], ["gdocs", false], ["old", false],
    ["gdocs", true], ["old", true], ["remotion-pack", false],
    ["remotion-pack", true], ["gdocs", false], ["old", false],
    ["gdocs", true], ["remotion-pack", false],
    ["old", true],
  ]);
});

test("a failed first preset action preserves privacy choices made during the CLI call", async (t) => {
  const { paths, install } = setup(t);
  install("old", true);
  savePreset({ paths, name: "Empty" });
  const result = await applyPreset({ paths, id: "empty", runner: async () => {
    setSessionTracking({ paths, enabled: false });
    toggleIgnoredSession({ paths, conversationId: "private", ignored: true });
    return { ok: false };
  } });
  assert.equal(result.ok, false);
  const state = loadPresetState({ paths });
  assert.equal(state.lastSnapshot, null);
  assert.equal(state.trackingEnabled, false);
  assert.deepEqual(state.ignoredSessions, ["private"]);
});

const badIds = [null, 123, "", " ", ".", "..", "a/b", "a\\b", "a:b", "a.", "a ", "a\nb", "\u007f", "a".repeat(129)];

test("state v1 validates local preferences, deduplicates IDs and enforces the 200-session cap", (t) => {
  const { paths } = setup(t);
  const file = path.join(paths.dataDir, "presets.json");
  const defaults = emptyState();
  assert.equal(defaults.trackingEnabled, true);
  assert.deepEqual(defaults.ignoredSessions, []);
  assert.throws(() => setTracking(defaults, 0), TypeError);
  assert.throws(() => setSessionIgnored(defaults, "good", 1), TypeError);
  for (const id of badIds) assert.throws(() => setSessionIgnored(defaults, id, true), TypeError);
  putJson(file, { schemaVersion: 1, presets: [] });
  assert.deepEqual(loadPresetState({ paths }), defaults);
  const ids = Array.from({ length: 201 }, (_, i) => "session-" + i);
  putJson(file, { ...defaults, trackingEnabled: "false", ignoredSessions: [...badIds, ids[0], ...ids] });
  const state = loadPresetState({ paths });
  assert.equal(state.trackingEnabled, true);
  assert.deepEqual(state.ignoredSessions, ids.slice(0, 200));
  assert.throws(() => setSessionIgnored(state, ids[200], true), TypeError);
  assert.equal(setSessionIgnored(state, ids[0], true).ignoredSessions.length, 200);
  setSessionIgnored(state, ids[0], false);
  assert.equal(setSessionIgnored(state, "a".repeat(128), true).ignoredSessions.length, 200);
});

test("preference RPCs are app-only and reject unsafe IDs, invalid flags and extra parameters", async (t) => {
  const { paths } = setup(t);
  const { request, call } = runtimeFor(paths);
  const { tools } = (await request("tools/list")).result;
  assert.deepEqual(tools.map((tool) => tool.name), ["open_relay", "relay_rpc"]);
  assert.deepEqual(tools[1]._meta.ui.visibility, ["app"]);
  for (const method of ["set_session_tracking", "set_session_ignored", "pin_enabled_plugins"]) {
    assert.ok(tools[1].inputSchema.properties.method.enum.includes(method));
  }
  for (const conversationId of badIds) {
    assert.equal((await call("set_session_ignored", { conversationId, ignored: true })).error.code, -32602);
  }
  for (const [method, params] of [
    ["set_session_ignored", { conversationId: "ok", ignored: "true" }],
    ["set_session_ignored", { conversationId: "ok", ignored: true, paths: {} }],
    ["set_session_tracking", { enabled: 0 }],
    ["set_session_tracking", { enabled: false, paths: {} }],
    ["pin_enabled_plugins", { directory: "foo" }],
  ]) assert.equal((await call(method, params)).error.code, -32602);
  assert.equal(fs.existsSync(paths.dataDir), false);
});

test("paused open, digest and automatic polling avoid session discovery and allow explicit analysis", async (t) => {
  const { paths, session } = setup(t);
  session("visible");
  const { open, rpc } = runtimeFor(paths);
  assert.equal((await rpc("set_session_tracking", { enabled: false })).trackingEnabled, false);
  const reads = await observeReads(async () => {
    const { content, structuredContent: data } = await open();
    assert.match(content[0].text, /tracking is paused/i);
    assert.equal(data.tab, "diet");
    assert.equal(data.trackingPaused, true);
    assert.deepEqual(data.sessions, []);
    assert.equal(data.activeAnalysis, null);
    const zh = await open({ lang: "zh", tab: "latency" });
    assert.equal(zh.structuredContent.tab, "latency");
    assert.match(zh.content[0].text, /已暂停/);
    const digest = await rpc("get_digest", { days: 3, limit: 1 });
    assert.equal(digest.trackingPaused, true);
    assert.equal(digest.dailyBuckets.length, 3);
    assert.ok(digest.dailyBuckets.every((day) => day.sessions === 0));
    assert.equal(digest.sessionCount, 0);
    assert.equal(digest.totalSteps, 0);
    assert.deepEqual(digest.topSessions, []);
    assert.deepEqual(await rpc("poll_session_delta"), { changed: false, trackingPaused: true });
  });
  assert.deepEqual(reads.filter((file) => /[\\/](brain|annotations|conversation_summaries\.db)([\\/]|$)/.test(file)), []);
  const explicit = { conversationId: "visible" };
  const onDemand = (await open(explicit)).structuredContent;
  assert.equal(onDemand.trackingPaused, false);
  assert.equal(onDemand.activeAnalysis.session.conversationId, "visible");
  assert.equal((await rpc("analyze_session", explicit)).stepCount, 1);
  assert.equal((await rpc("poll_session_delta", explicit)).changed, true);
  assert.equal(loadPresetState({ paths }).trackingEnabled, false);
  await rpc("set_session_tracking", { enabled: true });
  const restored = (await open()).structuredContent;
  assert.equal(restored.trackingPaused, false);
  assert.equal(restored.tab, "xray");
  assert.equal(restored.sessions.length, 1);
  assert.equal(restored.activeAnalysis.stepCount, 1);
  assert.equal((await rpc("get_digest")).sessionCount, 1);
});

test("digest filtering skips ignored transcripts before title lookup and restores them on unignore", async (t) => {
  const { paths, session } = setup(t);
  session("private", 9000);
  session("visible", 100);
  const { rpc } = runtimeFor(paths);
  const conversationId = "private";
  assert.equal((await rpc("get_digest")).sessionCount, 2);
  const result = await rpc("set_session_ignored", { conversationId, ignored: true });
  assert.deepEqual(result.ignoredSessions, [conversationId]);
  const reads = await observeReads(async () => {
    for (const digest of [
      await rpc("get_digest"),
      await buildDigest({ paths, ignoredSessions: [conversationId] }),
      await buildDigest({ paths, ignoredSessions: new Set([conversationId]), limit: 1 }),
    ]) {
      assert.equal(digest.sessionCount, 1);
      assert.equal(digest.peakContextTokens, 100);
      assert.equal(digest.topSessions[0].conversationId, "visible");
    }
  });
  assert.ok(reads.some((file) => file.includes(path.join("brain", "visible"))));
  assert.deepEqual(reads.filter((file) => file.includes(path.join("brain", "private"))), []);
  await rpc("set_session_ignored", { conversationId, ignored: false });
  assert.equal((await rpc("get_digest")).sessionCount, 2);
  assert.equal((await buildDigest({ paths, ignoredSessions: loadPresetState({ paths }).ignoredSessions })).peakContextTokens, 9000);
});

test("preset bundles omit local privacy preferences and merging keeps them intact", async (t) => {
  const { paths } = setup(t);
  const { rpc, call } = runtimeFor(paths);
  await rpc("set_session_tracking", { enabled: false });
  await rpc("set_session_ignored", { conversationId: "private", ignored: true });
  savePreset({ paths, name: "Keep" });
  const bundle = await rpc("export_presets");
  assert.deepEqual(Object.keys(bundle).sort(), ["exportedAt", "format", "pinnedPlugins", "presets", "schemaVersion"]);
  assert.doesNotMatch(JSON.stringify(bundle), /private|trackingEnabled|ignoredSessions/);
  assert.equal((await call("import_presets", { bundle: { ...bundle, trackingEnabled: true } })).error.code, -32602);
  await rpc("import_presets", { bundle: { ...bundle, pinnedPlugins: ["other"] } });
  const state = loadPresetState({ paths });
  assert.equal(state.trackingEnabled, false);
  assert.deepEqual(state.ignoredSessions, ["private"]);
  assert.deepEqual(state.pinnedPlugins, ["agy-relay", "other"]);
});

test("pin-enabled is idempotent, persists safe enabled plugins and protects them during apply", async (t) => {
  const { paths, install } = setup(t);
  install("keep", true);
  install("also", true);
  install("off", false);
  const calls = [];
  const { rpc } = runtimeFor(paths, async (dir) => calls.push(dir));
  const pins = await rpc("pin_enabled_plugins");
  assert.deepEqual(pins.added, ["also", "keep"]);
  assert.deepEqual(pins.pinnedPlugins, ["agy-relay", "also", "keep"]);
  assert.deepEqual(loadPresetState({ paths }).pinnedPlugins, pins.pinnedPlugins);
  assert.deepEqual((await rpc("pin_enabled_plugins")).added, []);
  savePreset({ paths, name: "Empty" });
  assert.deepEqual((await rpc("apply_preset", { id: "empty" })).disabled, []);
  assert.deepEqual(calls, []);
  assert.deepEqual(pinEnabled(emptyState(), { plugins: [
    { directory: "../bad", enabled: true }, { directory: "string", enabled: "true" },
  ] }).pinnedPlugins, ["agy-relay"]);
});

test("offline demo mirrors pins, ignored sessions, paused digests and polling", () => {
  const demo = getDemoBundle();
  const run = (method, params) => {
    const result = demoRpc(demo, method, params);
    if (result.presetState) demo.presetState = result.presetState;
    return result;
  };
  const enabled = demo.startupAudit.plugins.filter((p) => p.enabled).map((p) => p.directory);
  assert.deepEqual(run("pin_enabled_plugins").pinnedPlugins, enabled);
  assert.deepEqual(run("apply_preset", { id: "minimal-coding" }).disabled, []);
  const before = run("get_digest");
  for (const conversationId of ["demo-heavy", "demo-history-1"]) {
    run("set_session_ignored", { conversationId, ignored: true });
  }
  assert.equal(run("get_digest").sessionCount, before.sessionCount - 2);
  run("set_session_tracking", { enabled: false });
  const paused = run("get_digest", { days: 2 });
  assert.equal(paused.trackingPaused, true);
  assert.equal(paused.sessionCount, 0);
  assert.equal(paused.dailyBuckets.length, 2);
  assert.deepEqual(run("poll_session_delta"), { changed: false, trackingPaused: true });
  run("set_session_tracking", { enabled: true });
  run("set_session_ignored", { conversationId: "demo-heavy", ignored: false });
  assert.equal(run("get_digest").sessionCount, before.sessionCount - 1);
});

test("CLI tracking, pin-enabled and digest share isolated persistent preferences", (t) => {
  const { paths, session, install } = setup(t);
  session("private");
  session("visible");
  install("keep", true);
  install("off", false);
  const cli = fileURLToPath(new URL("../bin/agy-relay.mjs", import.meta.url));
  const env = {
    ...process.env, AGY_RELAY_DATA_DIR: paths.dataDir, AGY_RELAY_AGY_DIR: paths.agyDir,
    AGY_RELAY_CONFIG_DIR: paths.configDir, AGY_RELAY_AGENTS_DIR: paths.agentsDir,
  };
  const run = (...args) => execFileSync(process.execPath, [cli, ...args], { env, encoding: "utf8", timeout: 10000 });
  const json = (...args) => JSON.parse(run(...args, "--json"));
  assert.equal(json("tracking", "status").trackingEnabled, true);
  assert.equal(json("tracking", "off").trackingEnabled, false);
  assert.match(run("tracking", "status"), /off/);
  assert.equal(json("digest").trackingPaused, true);
  assert.deepEqual(json("preset", "pin-enabled").pinnedPlugins, ["agy-relay", "keep"]);
  assert.match(run("preset", "pin-enabled"), /No new plugins/);
  toggleIgnoredSession({ paths, conversationId: "private", ignored: true });
  assert.equal(json("tracking", "on").trackingEnabled, true);
  const digest = json("digest");
  assert.equal(digest.sessionCount, 1);
  assert.equal(digest.topSessions[0].conversationId, "visible");
  assert.deepEqual(loadPresetState({ paths }).pinnedPlugins, ["agy-relay", "keep"]);
});
