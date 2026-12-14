import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildPresetFromTemplate, resolveCatalog, validateCatalog } from "../src/core/catalog-model.mjs";
import { getCatalogView, installCatalogPreset, loadCatalog } from "../src/core/catalog.mjs";
import { demoRpc, getDemoBundle } from "../src/core/demo-data.mjs";
import { emptyState, safeDirectory, SELF_PLUGIN_ID } from "../src/core/preset-model.mjs";
import { loadPresetState, togglePinnedPlugin, undoLastPreset } from "../src/core/presets.mjs";
import { shareableText } from "../src/core/redaction.mjs";
import { createRelayMcpRuntime } from "../src/mcp/server.mjs";
import { put, putJson, tempWorkspace } from "./fixtures.mjs";

const find = (catalog, id) => catalog.templates.find((item) => item.id === id);

test("the canonical catalog contains six portable bilingual starters and matches every demo field", () => {
  const catalog = JSON.parse(readFileSync(new URL("../presets/catalog.json", import.meta.url), "utf8"));
  assert.deepEqual(loadCatalog(), catalog);
  assert.equal(catalog.schemaVersion, 1);
  assert.equal(catalog.updatedAt, "2026-12-14");
  const ids = catalog.templates.map((item) => item.id);
  assert.deepEqual(ids, ["minimal-coding", "frontend-studio", "google-office", "video-3d-studio",
    "mobile-harmony", "web-debug-audit"]);
  assert.equal(new Set(ids).size, ids.length);
  for (const item of catalog.templates) {
    assert.ok(item.nameZh && item.descriptionZh && item.tags.length);
    assert.equal(item.author, "@QuasarForge-boy");
    assert.match(item.author, /^@[A-Za-z0-9][A-Za-z0-9-]{0,38}$/);
    assert.ok(item.plugins.every(safeDirectory));
    assert.ok(item.categories.every((key) => ["core", "dev", "office", "creative", "browser", "other"].includes(key)));
    assert.ok(item.matchers.length <= 12);
    assert.ok(item.matchers.every((matcher) => /^[^\p{Cc}]{1,64}$/u.test(matcher)));
    for (const value of Object.values(item).flat()) assert.equal(shareableText(value), value);
  }
  const demo = getDemoBundle();
  assert.deepEqual(demoRpc(demo, "get_catalog"), resolveCatalog(catalog, demo.startupAudit, demo.presetState));
});

test("validation rejects invalid schema, duplicate IDs, unsafe or private fields and malformed matchers", () => {
  const catalog = loadCatalog();
  const item = catalog.templates[0];
  for (const invalid of [null, {}, { ...catalog, schemaVersion: "1" }, { ...catalog, templates: [] },
    { ...catalog, updatedAt: "2026-02-30" }, { ...catalog, extra: true }]) {
    assert.throws(() => validateCatalog(invalid), TypeError);
  }
  assert.throws(() => validateCatalog({ ...catalog, templates: [item, item] }), /Duplicate template ID/);
  for (const [patch, reason] of [
    [{ id: "two words" }, /slug/], [{ id: "-bad" }, /slug/], [{ name: " " }, /name/],
    [{ nameZh: "字".repeat(49) }, /nameZh/], [{ description: "x".repeat(161) }, /description/],
    [{ descriptionZh: "\n" }, /descriptionZh/], [{ icon: "⚡".repeat(9) }, /icon/],
    [{ author: "@-bad" }, /author/], [{ author: "@" + "a".repeat(40) }, /author/],
    [{ plugins: ["../evil"] }, /plugin/], [{ plugins: ["--flag"] }, /plugin/],
    [{ plugins: ["a", "a"] }, /plugin/], [{ plugins: "a" }, /plugin/],
    [{ categories: ["unknown"] }, /categories/], [{ workflowHint: "execute" }, /workflowHint/],
    [{ matchers: ["a\u0000b"] }, /matcher/], [{ matchers: ["x".repeat(65)] }, /matcher/],
    [{ matchers: Array(13).fill("*") }, /12/], [{ matchers: [""] }, /matcher/],
    [{ tags: [null] }, /tags/], [{ tags: ["file:private"] }, /path/],
    [{ name: "a%5cb" }, /path/], [{ description: "token=placeholder" }, /secret/],
    [{ matchers: ["%2fprivate"] }, /path/], [{ extra: true }, /unexpected/],
  ]) {
    assert.throws(() => validateCatalog({ ...catalog, templates: [{ ...item, ...patch }] }), reason);
  }
});

test("exact matches take priority over categories and include disabled plugins in template order", () => {
  const state = emptyState();
  state.presets.push({ id: "frontend-studio" });
  state.pinnedPlugins.push("another-browser");
  const plugins = [
    { directory: SELF_PLUGIN_ID, category: "core", estimatedTokens: 50 },
    { directory: "another-browser", category: "browser", estimatedTokens: 100 },
    { directory: "local-agents-hub", category: "core", estimatedTokens: 12 },
    { directory: "stitch-design-pack", category: "creative", estimatedTokens: 7, enabled: false },
  ];
  const item = find(resolveCatalog(loadCatalog(), { plugins }, state), "frontend-studio");
  assert.equal(item.matchMode, "exact");
  assert.equal(item.alreadyInstalled, true);
  assert.deepEqual(item.matchedPlugins, ["stitch-design-pack", "local-agents-hub"]);
  assert.deepEqual(item.missingPlugins, ["qiaomu-ui-learn", "chrome-devtools-plugin"]);
  assert.equal(item.estimatedTokens, 19);
  assert.deepEqual(buildPresetFromTemplate(item, { lang: "zh" }), {
    id: item.id, name: item.nameZh, icon: item.icon, plugins: item.matchedPlugins, matchers: item.matchers,
  });
});

test("fallback uses only safe category matches, with an empty minimal preset when Relay is the only core plugin", () => {
  const plugins = [
    { directory: SELF_PLUGIN_ID, category: "core", estimatedTokens: 50 },
    { directory: "a-browser", category: "browser", estimatedTokens: 5 },
    { directory: "design", category: "creative", estimatedTokens: 8 },
    { directory: "--unsafe", category: "creative", estimatedTokens: 99 },
  ];
  const catalog = resolveCatalog(loadCatalog(), { plugins }, emptyState());
  const frontend = find(catalog, "frontend-studio");
  assert.equal(frontend.alreadyInstalled, false);
  assert.equal(frontend.matchMode, "category");
  assert.deepEqual(frontend.matchedPlugins, ["a-browser", "design"]);
  assert.deepEqual(frontend.missingPlugins, frontend.plugins);
  assert.equal(frontend.estimatedTokens, 13);
  const minimal = find(catalog, "minimal-coding");
  assert.equal(minimal.matchMode, "minimal");
  assert.equal(minimal.estimatedTokens, 0);
  assert.deepEqual(buildPresetFromTemplate(minimal).plugins, []);
  assert.deepEqual(minimal.missingPlugins, ["local-agents-hub"]);
  plugins.push({ directory: "other-hub", category: "core" });
  const updated = find(resolveCatalog(loadCatalog(), { plugins }, emptyState()), "minimal-coding");
  assert.equal(updated.matchMode, "category");
  assert.deepEqual(updated.matchedPlugins, ["other-hub"]);
});

function setup(t) {
  const { root, paths } = tempWorkspace(t);
  paths.dataDir = path.join(root, "relay data");
  const config = putJson(path.join(paths.configDir, "config.json"), { plugins: {}, untouched: true });
  const before = readFileSync(config);
  const calls = [];
  function install(name, enabled) {
    putJson(path.join(paths.configDir, "plugins", name, "plugin.json"), { name, disabled: !enabled });
  }
  for (const name of [SELF_PLUGIN_ID, "keep", "old", "remotion-pack"]) install(name, name !== "remotion-pack");
  const runner = (name, enabled) => {
    calls.push([name, enabled]);
    install(name, enabled);
    return { ok: true };
  };
  return { root, paths, calls, runner, config, before };
}

test("save-only validates an injected catalog before writing, supports overrides and never toggles plugins", async (t) => {
  const { root, paths, runner, calls, config, before } = setup(t);
  const catalog = loadCatalog();
  const { nameZh, descriptionZh, ...item } = catalog.templates[0];
  const catalogPath = path.join(root, "catalog.json");
  putJson(catalogPath, { ...catalog, templates: [{ ...item, id: "custom", plugins: ["old"] }] });
  const options = { paths, runner, catalogPath, templateId: "custom", lang: "zh", apply: false };
  const saved = await installCatalogPreset(options);
  assert.equal(saved.ok, true);
  assert.equal(saved.preset.name, item.name);
  assert.deepEqual(saved.matchedPlugins, ["old"]);
  assert.equal(saved.catalog.templates[0].alreadyInstalled, true);
  assert.deepEqual(saved.catalog, getCatalogView({ paths, catalogPath }));
  assert.equal(saved.presetState.activePresetId, null);
  const renamed = await installCatalogPreset({ ...options, id: "copy", name: "Copy" });
  assert.equal(renamed.preset.id, "copy");
  assert.equal(renamed.preset.name, "Copy");
  await assert.rejects(installCatalogPreset({ ...options, templateId: "missing" }), /not found/);
  putJson(catalogPath, { ...catalog, templates: [item, item] });
  await assert.rejects(installCatalogPreset(options), /Duplicate/);
  assert.deepEqual(loadPresetState({ paths }), renamed.presetState);
  assert.deepEqual(calls, []);
  assert.deepEqual(readFileSync(config), before);
});

test("save and apply preserves pins, refreshes state and supports undo and a pins-only minimal preset", async (t) => {
  const { paths, runner, calls, config, before } = setup(t);
  togglePinnedPlugin({ paths, directory: "keep", pinned: true });
  const result = await installCatalogPreset({ paths, runner, templateId: "video-3d-studio", apply: true, lang: "zh" });
  assert.equal(result.ok, true);
  assert.equal(result.preset.name, "视频与三维创作");
  assert.deepEqual(result.preset.matchers, ["remotion.config.*", "*.blend"]);
  assert.deepEqual(result.matchedPlugins, ["remotion-pack"]);
  assert.deepEqual(result.missingPlugins, ["creative-pack"]);
  assert.deepEqual(calls, [["remotion-pack", true], ["old", false]]);
  assert.equal(result.presetState.activePresetId, result.templateId);
  assert.deepEqual(result.catalog, getCatalogView({ paths }));
  assert.equal(find(result.catalog, result.templateId).alreadyInstalled, true);
  await undoLastPreset({ paths, runner });
  const minimal = await installCatalogPreset({ paths, runner, templateId: "minimal-coding", id: "lean", apply: true });
  assert.deepEqual(minimal.preset.plugins, []);
  assert.equal(minimal.presetState.activePresetId, "lean");
  assert.deepEqual(minimal.startupAudit.plugins.filter((p) => p.enabled).map((p) => p.directory), [SELF_PLUGIN_ID, "keep"]);
  assert.deepEqual(readFileSync(config), before);
});

test("a partial agy failure preserves the saved template and a recoverable undo snapshot", async (t) => {
  const { paths, runner, calls, config, before } = setup(t);
  const result = await installCatalogPreset({
    paths, templateId: "video-3d-studio", apply: true,
    runner: (dir, on) => on ? runner(dir, on) : { ok: false, code: "AGY_CLI_FAILED" },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "AGY_CLI_FAILED");
  assert.equal(result.fallbackCommand, "agy plugin disable keep");
  assert.equal(result.presetState.activePresetId, null);
  assert.equal(find(result.catalog, result.templateId).alreadyInstalled, true);
  assert.deepEqual(result.presetState.lastSnapshot.enabledPlugins, [SELF_PLUGIN_ID, "keep", "old"]);
  const restored = await undoLastPreset({ paths, runner });
  assert.deepEqual(calls, [["remotion-pack", true], ["remotion-pack", false]]);
  assert.equal(restored.presetState.lastSnapshot, null);
  assert.deepEqual(readFileSync(config), before);
});

test("only app-visible relay_rpc exposes catalog operations and rejects invalid params before saving", async (t) => {
  const { paths, runner, calls, config, before } = setup(t);
  const { handleRequest } = createRelayMcpRuntime({ paths, runner });
  const request = (method, params) => handleRequest({ jsonrpc: "2.0", id: 1, method, params });
  const rpc = (method, params) => request("tools/call", { name: "relay_rpc", arguments: { method, params } });
  const { tools } = (await request("tools/list")).result;
  assert.deepEqual(tools.map((tool) => tool.name), ["open_relay", "relay_rpc"]);
  assert.deepEqual(tools[1]._meta.ui.visibility, ["app"]);
  for (const method of ["get_catalog", "install_catalog_preset"]) {
    assert.ok(tools[1].inputSchema.properties.method.enum.includes(method));
    assert.equal((await request(method, {})).error.code, -32601);
    assert.equal((await request("tools/call", { name: method, arguments: {} })).error.code, -32602);
  }
  assert.deepEqual((await rpc("get_catalog")).result.structuredContent, getCatalogView({ paths }));
  assert.equal((await rpc("get_catalog", { paths: {} })).error.code, -32602);
  const templateId = "video-3d-studio";
  for (const params of [{}, null, [], { templateId: " " }, { templateId: 1 }, { templateId: "unknown" },
    { templateId, name: null }, { templateId, name: "a".repeat(49) }, { templateId, id: 2 },
    { templateId, id: "two words" }, { templateId, lang: "fr" }, { templateId, apply: "true" },
    { templateId, catalogPath: "other" }, { templateId, runner: {} }, { templateId, plugins: [] }]) {
    assert.equal((await rpc("install_catalog_preset", params)).error?.code, -32602);
  }
  assert.deepEqual(loadPresetState({ paths }), emptyState());
  const saved = (await rpc("install_catalog_preset", { templateId, lang: "zh" })).result.structuredContent;
  assert.equal(saved.preset.name, "视频与三维创作");
  assert.deepEqual(calls, []);
  const applied = (await rpc("install_catalog_preset", {
    templateId, id: "movies", name: "Movies", apply: true,
  })).result.structuredContent;
  assert.equal(applied.presetState.activePresetId, "movies");
  assert.equal(applied.preset.name, "Movies");
  assert.deepEqual(calls, [["remotion-pack", true], ["keep", false], ["old", false]]);
  assert.deepEqual(readFileSync(config), before);
});

test("catalog CLI lists and saves local matches, and only --apply runs the fixture agy executable", (t) => {
  const { root, paths, config, before } = setup(t);
  const bin = path.join(paths.agyDir, "bin");
  const log = path.join(root, "calls.log");
  const win = process.platform === "win32";
  const executable = put(path.join(bin, win ? "agy.cmd" : "agy"), win
    ? '@echo off\r\necho %*>>"%RELAY_LOG%"\r\n'
    : '#!/bin/sh\necho "$@" >> "$RELAY_LOG"\n');
  chmodSync(executable, 0o755);
  const env = { ...process.env, AGY_RELAY_DATA_DIR: paths.dataDir, AGY_RELAY_AGY_DIR: paths.agyDir,
    AGY_RELAY_CONFIG_DIR: paths.configDir, AGY_RELAY_AGENTS_DIR: paths.agentsDir, RELAY_LOG: log };
  for (const key of Object.keys(env)) if (key.toLowerCase() === "path") delete env[key];
  env.PATH = win ? [bin, path.join(process.env.SystemRoot, "System32")].join(path.delimiter) : bin;
  const cli = fileURLToPath(new URL("../bin/agy-relay.mjs", import.meta.url));
  function run(status, ...args) {
    const child = spawnSync(process.execPath, [cli, "catalog", ...args], { env, encoding: "utf8", timeout: 15000 });
    assert.ifError(child.error);
    assert.equal(child.status, status, child.stderr || child.stdout);
    return args.includes("--json") ? JSON.parse(child.stdout) : child.stdout;
  }
  assert.match(run(0, "--help"), /catalog add <template-id>/);
  assert.match(run(0, "list"), /frontend-studio/);
  assert.deepEqual(run(0, "list", "--json"), getCatalogView({ paths }));
  assert.match(run(0, "add", "minimal-coding"), /Saved minimal-coding/);
  const saved = run(0, "add", "video-3d-studio", "--lang", "zh", "--json");
  assert.equal(saved.preset.name, "视频与三维创作");
  assert.equal(saved.presetState.activePresetId, null);
  assert.equal(run(2, "add", "--json").ok, false);
  assert.equal(run(2, "list", "--apply", "--json").ok, false);
  assert.equal(run(2, "add", "minimal-coding", "--lang", "fr", "--json").ok, false);
  assert.equal(run(1, "add", "missing", "--json").ok, false);
  assert.equal(existsSync(log), false);
  const applied = run(0, "add", "video-3d-studio", "--id", "movies", "--name", "My Movies", "--apply", "--json");
  assert.equal(applied.preset.name, "My Movies");
  assert.equal(applied.presetState.activePresetId, "movies");
  assert.deepEqual(readFileSync(log, "utf8").trim().split(/\r?\n/),
    ["plugin enable remotion-pack", "plugin disable keep", "plugin disable old"]);
  assert.deepEqual(readFileSync(config), before);
});

test("demo catalog save and apply return refreshed views and allow undo without mutating the initial bundle", () => {
  const demo = getDemoBundle();
  const templateId = "frontend-studio";
  const saved = demoRpc(demo, "install_catalog_preset", { templateId, lang: "zh" });
  assert.equal(saved.preset.name, "前端视觉设计台");
  assert.deepEqual(saved.preset.plugins, ["stitch-design-pack", "local-agents-hub"]);
  assert.deepEqual(saved.missingPlugins, ["qiaomu-ui-learn", "chrome-devtools-plugin"]);
  assert.equal(find(saved.catalog, templateId).alreadyInstalled, true);
  assert.equal(find(demoRpc(demo, "get_catalog"), templateId).alreadyInstalled, false);
  assert.deepEqual(saved.startupAudit, demo.startupAudit);
  assert.equal(saved.presetState.activePresetId, null);
  const applied = demoRpc(saved, "install_catalog_preset", { templateId, id: "custom", name: "My UI", apply: true });
  assert.equal(applied.preset.name, "My UI");
  assert.equal(applied.presetState.activePresetId, "custom");
  assert.deepEqual(applied.enabled, ["stitch-design-pack"]);
  assert.deepEqual(applied.catalog, demoRpc(applied, "get_catalog"));
  assert.deepEqual(demoRpc(applied, "undo_preset").startupAudit, demo.startupAudit);
  assert.throws(() => demoRpc(demo, "install_catalog_preset", { templateId: "unknown" }), /not found/);
});
