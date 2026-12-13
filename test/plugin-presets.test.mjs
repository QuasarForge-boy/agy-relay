import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { resolvePaths } from "../src/core/paths.mjs";
import { assertValidPluginDir, runAgyPluginToggle, SELF_PLUGIN_ID, togglePlugin } from "../src/core/plugin-control.mjs";
import { applyPreset, deletePreset, loadPresetState, savePreset, togglePinnedPlugin, undoLastPreset } from "../src/core/presets.mjs";
import { auditStartup } from "../src/core/startup-diet.mjs";
import { createRelayMcpRuntime } from "../src/mcp/server.mjs";
import { put, putJson, tempWorkspace } from "./fixtures.mjs";

function setup(t) {
  const { root, paths } = tempWorkspace(t);
  paths.dataDir = path.join(root, "relay data");
  const calls = [];
  const plugin = (name) => path.join(paths.configDir, "plugins", name);
  function install(name, enabled) {
    putJson(path.join(plugin(name), "plugin.json"), {
      name, displayName: name.toUpperCase(), description: "Hello token=fixture-secret", disabled: !enabled,
    });
    put(path.join(plugin(name), "skills", "build", "SKILL.md"), "---\nname: " + name + "\ndescription: 123456789\n---\n");
    putJson(path.join(plugin(name), "mcp_config.json"), { mcpServers: { one: {}, two: { disabled: true } } });
  }
  for (const name of [SELF_PLUGIN_ID, "keep", "old", "video", "extra"]) install(name, !["video", "extra"].includes(name));
  // Emulate the CLI in a temporary installation. Never use the real host.
  const runner = async (name, enabled) => {
    calls.push([name, enabled]);
    install(name, enabled);
    return { ok: true };
  };
  return { root, paths, calls, runner, plugin };
}

test("plugin control rejects unsafe directories, aliases, self-disable and unpin before running the CLI", async (t) => {
  const { root, paths, runner, calls, plugin } = setup(t);
  const outside = path.join(root, "outside");
  mkdirSync(outside);
  symlinkSync(outside, plugin("external"), "junction");
  put(plugin("file"), "fixture");
  for (const dir of [null, [], ".", "..", "../", "../old", "a b", "a;whoami", "a&b", "a|b", "a\\b", "missing", "file", "external"]) {
    assert.throws(() => assertValidPluginDir(dir, paths));
    await assert.rejects(runAgyPluginToggle(dir, true, { paths, runner }));
  }
  assert.equal(assertValidPluginDir("old", paths), plugin("old"));
  await assert.rejects(runAgyPluginToggle(SELF_PLUGIN_ID, false, { paths, runner }), { code: "SELF_PROTECTED" });
  assert.throws(() => togglePinnedPlugin({ paths, directory: SELF_PLUGIN_ID, pinned: false }), { code: "SELF_PROTECTED" });
  const failure = await togglePlugin("old", false, { paths, runner() { throw Object.assign(new Error(), { code: "ENOENT" }); } });
  assert.equal(failure.code, "AGY_CLI_NOT_FOUND");
  assert.equal(failure.fallbackCommand, "agy plugin disable old");
  assert.deepEqual(calls, []);
});

test("preset state recovers from missing or corrupt data, persists pins, and supports rename and delete", async (t) => {
  const { paths, runner } = setup(t);
  const file = path.join(paths.dataDir, "presets.json");
  assert.deepEqual(loadPresetState({ paths }).pinnedPlugins, [SELF_PLUGIN_ID]);
  put(file, "{");
  assert.deepEqual(loadPresetState({ paths }).presets, []);
  putJson(file, { schemaVersion: 1, presets: [], pinnedPlugins: [] });
  assert.deepEqual(loadPresetState({ paths }).pinnedPlugins, [SELF_PLUGIN_ID]);
  for (const name of ["", "  ", "a".repeat(49)]) assert.throws(() => savePreset({ paths, name }));
  assert.throws(() => savePreset({ paths, name: "Bad", plugins: ["../old"] }));
  const { preset } = savePreset({ paths, name: " Video Studio ", icon: "🎬", plugins: ["video", "video"] });
  assert.equal(preset.id, "video-studio");
  assert.equal(preset.name, "Video Studio");
  assert.deepEqual(preset.plugins, ["video"]);
  const { presetState } = savePreset({ paths, id: preset.id, name: "剪视频工作台", icon: "123456789" });
  assert.equal(presetState.presets.length, 1);
  assert.equal(presetState.presets[0].icon, "12345678");
  assert.deepEqual(loadPresetState({ paths }), presetState);
  togglePinnedPlugin({ paths, directory: "keep", pinned: true });
  await assert.rejects(togglePlugin("keep", false, { paths, runner }), { code: "PINNED" });
  togglePinnedPlugin({ paths, directory: "keep", pinned: false });
  assert.deepEqual(loadPresetState({ paths }).pinnedPlugins, [SELF_PLUGIN_ID]);
  await applyPreset({ paths, runner, id: preset.id });
  const deleted = deletePreset({ paths, id: "剪视频工作台" });
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.presetState.activePresetId, null);
  assert.deepEqual(deleted.presetState.presets, []);
  assert.deepEqual(readdirSync(paths.dataDir), ["presets.json"]);
});

test("startup audit redacts plugin metadata and apply/undo execute only the required sequential changes", async (t) => {
  const { paths, runner, calls } = setup(t);
  const before = auditStartup({ paths });
  const old = before.plugins.find((p) => p.directory === "old");
  assert.equal(old.displayName, "OLD");
  assert.equal(old.description, "Hello token=[REDACTED]");
  assert.equal(old.mcpCount, 2);
  assert.equal(old.estimatedTokens, 3);
  assert.equal(before.plugins.find((p) => p.directory === "video").estimatedTokens, 0);
  togglePinnedPlugin({ paths, directory: "keep", pinned: true });
  savePreset({ paths, name: "Video Studio", plugins: ["video", "extra", "uninstalled"] });
  const result = await applyPreset({ paths, id: "VIDEO STUDIO", runner });
  assert.deepEqual(calls, [["extra", true], ["video", true], ["old", false]]);
  assert.deepEqual(result.enabled, ["extra", "video"]);
  assert.deepEqual(result.disabled, ["old"]);
  assert.equal(result.presetState.activePresetId, "video-studio");
  assert.ok(result.afterBudgetPct > result.beforeBudgetPct);
  assert.deepEqual(result.presetState.lastSnapshot.enabledPlugins, [SELF_PLUGIN_ID, "keep", "old"]);
  const restored = await undoLastPreset({ paths, runner });
  assert.deepEqual(calls.slice(3), [["old", true], ["extra", false], ["video", false]]);
  assert.deepEqual(restored.startupAudit, before);
  assert.equal(restored.presetState.activePresetId, null);
  assert.equal(loadPresetState({ paths }).lastSnapshot, null);
  await assert.rejects(undoLastPreset({ paths, runner }), /No preset/);
});

test("a partial CLI failure stops the sequence and leaves a recoverable snapshot", async (t) => {
  const { paths, runner, calls } = setup(t);
  const before = auditStartup({ paths });
  savePreset({ paths, name: "Test", plugins: ["video"] });
  const result = await applyPreset({ paths, id: "test", runner: (dir, on) =>
    on ? runner(dir, on) : { ok: false, code: "AGY_CLI_FAILED" } });
  assert.equal(result.ok, false);
  assert.equal(result.presetState.activePresetId, null);
  assert.deepEqual(calls, [["video", true]]);
  assert.deepEqual((await undoLastPreset({ paths, runner })).startupAudit, before);
});

test("all seven plugin and preset methods are app-only, including initial state and live audit", async (t) => {
  const { paths, runner } = setup(t);
  const { handleRequest } = createRelayMcpRuntime({ paths, runner });
  const request = async (method, params) => (await handleRequest({ jsonrpc: "2.0", id: 1, method, params })).result;
  const { tools } = await request("tools/list");
  assert.deepEqual(tools.map((tool) => tool.name), ["open_relay", "relay_rpc"]);
  assert.deepEqual(tools[1]._meta.ui.visibility, ["app"]);
  const rpc = async (method, params) => {
    const result = await request("tools/call", { name: "relay_rpc", arguments: { method, params } });
    assert.ok(!result.isError, result.content[0].text);
    return result.structuredContent;
  };
  const opened = await request("tools/call", { name: "open_relay", arguments: { tab: "diet" } });
  assert.deepEqual(opened.structuredContent.presetState, await rpc("get_presets"));
  assert.equal((await rpc("toggle_plugin", { directory: "old", enabled: false })).startupAudit.budget.activeSkills, 2);
  assert.equal((await rpc("toggle_pin", { directory: "keep", pinned: true })).pinned, true);
  const { preset } = await rpc("save_preset", { name: "Quick", plugins: ["video"] });
  assert.deepEqual((await rpc("apply_preset", { id: preset.id })).enabled, ["video"]);
  assert.deepEqual((await rpc("undo_preset")).disabled, ["video"]);
  assert.equal((await rpc("delete_preset", { id: preset.id })).deleted, true);
});

test("CLI subcommands use the fixture agy executable and MCP honors both --data-dir forms", (t) => {
  const { root, paths } = setup(t);
  paths.agyDir = path.join(root, "fixture agy");
  const bin = path.join(paths.agyDir, "bin");
  const win = process.platform === "win32";
  const log = path.join(root, "calls.log");
  const file = put(path.join(bin, win ? "agy.cmd" : "agy"), win
    ? '@echo off\r\necho %*>>"%RELAY_LOG%"\r\n'
    : '#!/bin/sh\necho "$@" >> "$RELAY_LOG"\n');
  chmodSync(file, 0o755);
  const env = { ...process.env, AGY_RELAY_DATA_DIR: paths.dataDir, AGY_RELAY_AGY_DIR: paths.agyDir,
    AGY_RELAY_CONFIG_DIR: paths.configDir, AGY_RELAY_AGENTS_DIR: paths.agentsDir, RELAY_LOG: log };
  for (const key of Object.keys(env)) if (key.toLowerCase() === "path") delete env[key];
  const sysRoot = process.env.SystemRoot || process.env.SYSTEMROOT || "C:\\Windows";
  env.PATH = win ? bin + path.delimiter + path.join(sysRoot, "System32") : bin;
  const run = (file, args, input) => {
    const child = spawnSync(process.execPath, [fileURLToPath(new URL("../" + file, import.meta.url)), ...args],
      { env, input, encoding: "utf8", timeout: 10000 });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr || child.stdout);
    return JSON.parse(child.stdout);
  };
  const cli = (...args) => run("bin/agy-relay.mjs", [...args, "--json"]);
  assert.equal(cli("plugin", "enable", "video").enabled, true);
  assert.equal(cli("plugin", "disable", "old").enabled, false);
  assert.deepEqual(readFileSync(log, "utf8").trim().split(/\r?\n/), ["plugin enable video", "plugin disable old"]);
  const saved = cli("preset", "save", "My Studio", "--plugins", "keep,old", "--icon", "🎬", "--id", "scene");
  assert.equal(saved.preset.icon, "🎬");
  assert.equal(cli("preset", "list").presets[0].id, "scene");
  assert.equal(cli("preset", "apply", "my studio").ok, true);
  assert.equal(cli("preset", "undo").ok, true);
  for (const args of [["--data-dir", paths.dataDir], ["--data-dir=" + paths.dataDir]]) {
    env.AGY_RELAY_DATA_DIR = path.join(root, "other");
    const response = run("src/mcp/server.mjs", args, JSON.stringify({ jsonrpc: "2.0", id: 1,
      method: "tools/call", params: { name: "relay_rpc", arguments: { method: "get_presets" } } }) + "\n");
    assert.deepEqual(response.result.structuredContent.presets, [saved.preset]);
  }
  env.AGY_RELAY_DATA_DIR = paths.dataDir;
  assert.equal(cli("preset", "delete", "My Studio").deleted, true);
  assert.equal(resolvePaths(paths).dataDir, paths.dataDir);
});
