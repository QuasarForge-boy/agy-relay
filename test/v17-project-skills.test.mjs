import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { buildRecentProjects } from "../src/core/activity-model.mjs";
import { demoRpc, getDemoBundle } from "../src/core/demo-data.mjs";
import { emptyState, exportPresetBundle, MAX_PROJECT_PREFS, safeProjectKey, setProjectPref } from "../src/core/preset-model.mjs";
import { loadPresetState, updateProjectPref } from "../src/core/presets.mjs";
import { auditStartup } from "../src/core/startup-diet.mjs";
import { createRelayMcpRuntime } from "../src/mcp/server.mjs";
import { iso, put, putJson, tempWorkspace } from "./fixtures.mjs";

function fixture(t) {
  const { paths, root } = tempWorkspace(t);
  return { ...paths, dataDir: path.join(root, "data") };
}

test("project preference validation, Unicode limits, redaction and private exports", () => {
  const state = emptyState();
  const change = (options) => setProjectPref(state, { projectKey: "repo", ...options });
  for (const projectKey of [null, 42, "", " x", "x ", "a/b", "a\\b", "x:y", "a..b", "a\x7fb", "x".repeat(97)]) {
    assert.equal(safeProjectKey(projectKey), false);
    assert.throws(() => change({ projectKey, pinned: true }), TypeError);
  }
  assert.ok(safeProjectKey("x".repeat(96)));
  for (const options of [{}, { pinned: 1 }, { note: null }, { note: "a\nb" }, { note: "😀".repeat(121) }]) {
    assert.throws(() => change(options), TypeError);
  }
  assert.equal(change({ note: "😀".repeat(120) }).pref.note.length, 240);
  assert.equal(change({ note: "  review   token=private-value " }).pref.note, "review token=[REDACTED]");
  assert.equal(change({ note: "C:\\Users\\alice\\work" }).pref.note, "[REDACTED]");
  assert.equal(change({ pinned: true }).pref.note, "[REDACTED]");
  assert.equal(change({ note: "" }).pref.pinned, true);
  assert.ok(!Object.hasOwn(exportPresetBundle(state), "projectPrefs"));
  assert.deepEqual(change({ pinned: false }).projectPrefs, {});
  change({ projectKey: "__proto__", pinned: true });
  assert.equal(Object.getPrototypeOf(state.projectPrefs), Object.prototype);
  assert.ok(Object.hasOwn(state.projectPrefs, "__proto__"));
});

test("only new entries count against the preference limit", () => {
  const state = emptyState();
  for (let i = 0; i < MAX_PROJECT_PREFS; i++) setProjectPref(state, { projectKey: String(i), pinned: true });
  assert.throws(() => setProjectPref(state, { projectKey: "extra", note: "x" }), TypeError);
  setProjectPref(state, { projectKey: "0", note: "keep" });
  setProjectPref(state, { projectKey: "1", pinned: false });
  setProjectPref(state, { projectKey: "extra", pinned: true });
  assert.equal(Object.keys(state.projectPrefs).length, 100);
});

test("legacy and corrupt preferences load defensively and round-trip", (t) => {
  const paths = fixture(t);
  const read = (projectPrefs) => {
    putJson(path.join(paths.dataDir, "presets.json"), { schemaVersion: 1, presets: [], projectPrefs });
    return loadPresetState({ paths }).projectPrefs;
  };
  for (const bad of [undefined, null, false, "oops", [{ pinned: true }]]) assert.deepEqual(read(bad), {});
  const prefs = read({ "../bad": { pinned: true }, missing: null, empty: { note: 3 },
    repo: { pinned: 1, note: "😀".repeat(130) }, remote: { note: "/Users/alice" }, key: { note: "token=hidden" } });
  assert.deepEqual(Object.keys(prefs), ["repo", "remote", "key"]);
  assert.deepEqual(prefs.repo, { pinned: true, note: "😀".repeat(120) });
  assert.doesNotMatch(JSON.stringify(prefs), /alice|hidden/);
  const result = updateProjectPref({ paths, projectKey: "repo", note: "review" });
  assert.deepEqual(loadPresetState({ paths }), result.presetState);
  assert.equal(Object.keys(read(Object.fromEntries(Array.from({ length: 105 }, (_, i) => [i, { pinned: true }])))).length, 100);
});

test("stable project keys disambiguate labels before sorting and limiting", () => {
  const contexts = ["Repo!", "repo", "/Users/alice", "Studio App", "a".repeat(120)].map((workspaceLabel, i) => ({
    workspaceLabel, workspaceKey: "/Users/alice/work/" + i, conversationId: String(i), modifiedAt: iso(i),
  }));
  const bundle = getDemoBundle();
  const projects = buildRecentProjects(contexts, bundle);
  assert.deepEqual(buildRecentProjects([...contexts].reverse(), bundle), projects);
  assert.equal(new Set(projects.map((p) => p.projectKey)).size, 5);
  assert.ok(projects.every((p) => safeProjectKey(p.projectKey) && !p.pinned && p.note === ""));
  assert.equal(projects[1].projectKey, "studio-app");
  for (const p of projects.slice(2)) assert.match(p.projectKey, /^(repo|redacted)-[0-9a-f]{8}$/);
  assert.doesNotMatch(JSON.stringify(projects), /alice|Users|workspaceKey/);
  const special = buildRecentProjects(contexts.slice(0, 2).map((c) => ({ ...c, workspaceLabel: "sk" })), bundle);
  assert.ok(special.every((p) => safeProjectKey(p.projectKey)));
  const projectKey = projects.at(-1).projectKey;
  setProjectPref(bundle.presetState, { projectKey, pinned: true, note: "first" });
  const [first] = buildRecentProjects(contexts, { ...bundle, limit: 1 });
  assert.equal(first.projectKey, projectKey);
  assert.equal(first.note, "first");
  assert.ok(first.pinned);
});

test("skill summaries preserve Unicode and show safe duplicate provenance", (t) => {
  const paths = fixture(t);
  const skill = (root, name, desc) => put(path.join(root, "skills", name, "SKILL.md"),
    "---\nname: " + name + "\ndescription: " + desc + "\n---\n");
  for (const root of [paths.configDir, paths.agentsDir]) skill(root, "review", "Check   token=hidden");
  skill(paths.configDir, "long", "😀".repeat(241));
  skill(paths.configDir, "local", "Inspect /Users/alice/work");
  const audit = auditStartup({ paths });
  assert.doesNotMatch(JSON.stringify(audit), /alice|hidden|folder|Users/);
  const [long] = audit.skills.filter((s) => s.name === "long");
  assert.equal(long.description, "😀".repeat(239) + "…");
  assert.deepEqual(long.duplicateSources, []);
  assert.equal(audit.skills.find((s) => s.name === "local").description, "[REDACTED]");
  const copies = audit.skills.filter((s) => s.duplicate);
  assert.equal(copies.length, 2);
  for (const copy of copies) {
    assert.equal(copy.description, "Check token=[REDACTED]");
    assert.deepEqual(copy.duplicateSources, ["config", "agents"].map((source) => ({ source, active: true, exactCopy: true })));
  }
});

test("app-only preference RPC validates parameters and persists sanitized notes", async (t) => {
  const paths = fixture(t);
  const runtime = createRelayMcpRuntime({ paths });
  const rpc = (params) => runtime.handleRequest({ id: 1, jsonrpc: "2.0", method: "tools/call",
    params: { name: "relay_rpc", arguments: { method: "set_project_pref", params } } });
  for (const params of [{ projectKey: "x" }, { projectKey: "x", paths, pinned: true }, { projectKey: "/bad", note: "" }]) {
    assert.equal((await rpc(params)).error.code, -32602);
  }
  const { result } = await rpc({ projectKey: "repo", pinned: true, note: "token=hidden" });
  assert.doesNotMatch(JSON.stringify(result), /hidden/);
  assert.deepEqual(result.structuredContent.pref, loadPresetState({ paths }).projectPrefs.repo);
  assert.ok(result.structuredContent.pref.pinned);
});

test("demo updates the next hub and describes all skills", () => {
  const bundle = getDemoBundle();
  assert.ok(bundle.startupAudit.skills.every((s) => s.description));
  assert.ok(bundle.startupAudit.skills.some((s) => s.duplicateSources.length === 2));
  const hub = () => demoRpc(bundle, "get_workspace_hub").recentProjects;
  const { projectKey } = hub().at(-1);
  Object.assign(bundle, demoRpc(bundle, "set_project_pref", { projectKey, pinned: true, note: "next" }));
  assert.equal(hub()[0].projectKey, projectKey);
  assert.equal(hub()[0].note, "next");
  assert.ok(hub()[0].pinned);
});

test("CLI pin, note, clear and unpin share isolated state", (t) => {
  const paths = fixture(t);
  const env = { ...process.env, AGY_RELAY_DATA_DIR: paths.dataDir, AGY_RELAY_AGY_DIR: paths.agyDir,
    AGY_RELAY_CONFIG_DIR: paths.configDir, AGY_RELAY_AGENTS_DIR: paths.agentsDir };
  const run = (action, ...args) => JSON.parse(execFileSync(process.execPath,
    ["bin/agy-relay.mjs", "project", action, "repo", ...args, "--json"], { env, encoding: "utf8" }));
  assert.ok(run("pin").pref.pinned);
  assert.equal(run("note", "check   build").pref.note, "check build");
  const { pref } = run("note", "--clear");
  assert.ok(pref.pinned);
  assert.equal(pref.note, "");
  assert.deepEqual(run("unpin").projectPrefs, {});
  assert.deepEqual(loadPresetState({ paths }).projectPrefs, {});
});
