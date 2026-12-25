import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { buildRecentProjects, extractRecentFilesFromSteps, mergeRecentFiles } from "../src/core/activity-model.mjs";
import { getWorkspaceHub } from "../src/core/activity.mjs";
import { demoRpc, getDemoBundle } from "../src/core/demo-data.mjs";
import { savePreset, setSessionTracking, toggleIgnoredSession } from "../src/core/presets.mjs";
import { buildStartupReport } from "../src/core/startup-report.mjs";
import { createRelayMcpRuntime } from "../src/mcp/server.mjs";
import { iso, planner, put, tempWorkspace, writeSession } from "./fixtures.mjs";

const paused = { trackingPaused: true, recentProjects: [], recentFiles: [] };
const call = (name, args) => ({ name, args });
const privateText = /alice|bob|file:|workspaceUris|workspaceKey|folder|secret-value/i;

function fixture(t) {
  const { root, paths } = tempWorkspace(t);
  paths.dataDir = path.join(root, "data");
  writeSession(paths, "live", [planner(1, 2, 50, 0, {
    tool_calls: [call("read_file", { path: "/Users/alice/main.ts" })],
  })], { tail: '{"step_index":' });
  return paths;
}

test("skills inventory orders active costs and flags cross-source duplicates without folders", () => {
  const skills = [
    ["large", "config", true, 81], ["small", "agents", false, 900], ["small", "config", true, 4],
  ].map(([name, source, active, descriptionChars]) => ({
    name, source, active, descriptionChars, directory: name, folder: "C:\\Users\\alice\\skills",
  }));
  const report = buildStartupReport({ skills: skills.reverse(), plugins: [], servers: [] });
  assert.deepEqual(report.skills.map((s) => [s.name, s.active, s.estimatedTokens, s.duplicate]),
    [["large", true, 21, false], ["small", true, 1, true], ["small", false, 225, true]]);
  assert.doesNotMatch(JSON.stringify(report), privateText);
});

test("file activity retains strongest action, newest session and only safe path segments", () => {
  const first = extractRecentFilesFromSteps([{ createdAt: iso(1), toolCalls: [
    call("READ_FILE", { Path: "C:\\Users\\alice\\Repo\\src\\x.ts?token=secret-value" }),
    call("edit_file", { file_path: "src/x.ts" }), call("write_file", { TargetFile: "src/x.ts" }),
    call("replace_file_content", { absolute_path: "/Users/alice/note.md" }),
    call("read_file", { AbsolutePath: "C:\\Users\\alice\\other\\test.js" }),
    call("read_file", { path: "/home/bob/a/b/c/d.txt" }),
    call("open_file", { path: "https://example.com" }), call("edit", { path: 42 }),
  ] }], { workspacePaths: ["c:/users/ALICE/repo/"], sessionTitle: "/home/bob/notes" });
  assert.deepEqual(first.map((f) => f.displayPath), ["src/x.ts", "…/note.md", "…/other/test.js", "…/b/c/d.txt"]);
  assert.equal(first[1].action, "edited");
  assert.doesNotMatch(JSON.stringify(first), privateText);
  const broad = extractRecentFilesFromSteps([{ toolCalls: [
    call("read_file", { path: "/home/bob/lib.js" }), call("read_file", { path: "src/users/profile.ts" }),
  ] }], { workspacePaths: ["/home"] });
  assert.deepEqual(broad.map((file) => file.displayPath), ["lib.js", "src/users/profile.ts"]);
  const next = extractRecentFilesFromSteps([{ timestampMs: Date.parse(iso(2)), toolCalls: [
    call("write_file", { filePath: "src/X.ts#L3" }), call("view_file", { path: "src/x.ts" }),
  ] }], { conversationId: "next", sessionTitle: "Follow-up" });
  assert.equal(next[0].action, "created");
  assert.deepEqual(mergeRecentFiles([first, next], { limit: 1 }), [{ ...next[0], touches: 5, action: "edited" }]);
});

test("projects combine signals and matchers without publishing grouping keys", () => {
  const base = { workspaceKey: "C:/Users/alice/Studio", workspaceLabel: "Studio" };
  const projects = buildRecentProjects([
    { ...base, conversationId: "older", modifiedAt: iso(1), entries: ["remotion.config.ts"], signals: ["video"] },
    { ...base, conversationId: "new", modifiedAt: iso(2), title: "/home/bob", signals: ["video", "creative"] },
    { workspaceLabel: " " },
  ], getDemoBundle());
  assert.equal(projects.length, 1);
  assert.equal(projects[0].sessionCount, 2);
  assert.equal(projects[0].latestSessionId, "new");
  assert.deepEqual(projects[0].signals, ["creative", "video"]);
  assert.equal(projects[0].recommendedPresetId, "video-studio");
  assert.equal(projects[0].confidence, "high");
  assert.doesNotMatch(JSON.stringify(projects), privateText);
});

test("live hub ranks level-one markers and tolerates incomplete transcripts", async (t) => {
  const paths = fixture(t);
  const sqlite = await import("node:sqlite").catch(() => null);
  if (sqlite) {
    const root = path.join(paths.agyDir, "alice", "studio");
    put(path.join(root, "remotion.config.ts"), "");
    savePreset({ paths, id: "film", name: "Film", matchers: ["remotion.config.*"] });
    const db = new sqlite.DatabaseSync(path.join(paths.agyDir, "conversation_summaries.db"));
    try {
      db.exec("CREATE TABLE conversations (id TEXT, workspace_uris TEXT, title TEXT)");
      db.prepare("INSERT INTO conversations VALUES (?, ?, ?)").run("live", JSON.stringify([pathToFileURL(root).href]), root);
    } finally { db.close(); }
  }
  const hub = await getWorkspaceHub({ paths });
  assert.equal(hub.recentFiles[0].name, "main.ts");
  if (sqlite) assert.equal(hub.recentProjects[0].recommendedPresetId, "film");
  assert.doesNotMatch(JSON.stringify(hub), privateText);
});

test("paused and ignored sessions are excluded before transcript discovery or reads", async (t) => {
  const paths = fixture(t);
  writeSession(paths, "hidden", [planner(0, 0, 20, 0)], { mtime: 5 });
  toggleIgnoredSession({ paths, conversationId: "hidden", ignored: true });
  const reads = [];
  const original = {};
  for (const key of ["readFileSync", "createReadStream", "realpathSync", "statSync", "readdirSync"]) {
    original[key] = fs[key];
    fs[key] = (file, ...args) => {
      reads.push(String(file));
      return original[key](file, ...args);
    };
  }
  syncBuiltinESMExports();
  try {
    const hub = await getWorkspaceHub({ paths, limitSessions: 1 });
    assert.equal(hub.recentFiles[0].conversationId, "live");
    assert.ok(reads.some((file) => file.endsWith("transcript.jsonl")));
    assert.ok(!reads.some((file) => file.includes("hidden")));
    setSessionTracking({ paths, enabled: false });
    reads.length = 0;
    assert.deepEqual(await getWorkspaceHub({ paths }), paused);
    assert.ok(!reads.some((file) => file.includes(paths.agyDir)));
  } finally {
    Object.assign(fs, original);
    syncBuiltinESMExports();
  }
});

test("app-only hub RPC validates all limits and excludes raw paths", async (t) => {
  const runtime = createRelayMcpRuntime({ paths: fixture(t) });
  const request = (method, params) => runtime.handleRequest({ jsonrpc: "2.0", id: 1, method, params });
  const rpc = (params) => request("tools/call", { name: "relay_rpc", arguments: { method: "get_workspace_hub", params } });
  const { tools } = (await request("tools/list", {})).result;
  assert.deepEqual(tools.find((tool) => tool.name === "relay_rpc")._meta.ui.visibility, ["app"]);
  assert.ok(!tools.some((tool) => tool.name === "get_workspace_hub"));
  for (const params of [{ limitFiles: 0 }, { limitProjects: 51 }, { limitSessions: 1.1 }, { paths: {} }]) {
    assert.equal((await rpc(params)).error.code, -32602);
  }
  const { result } = await rpc({ limitFiles: 50 });
  assert.equal(result.structuredContent.recentFiles.length, 1);
  assert.doesNotMatch(JSON.stringify(result), privateText);
});

test("demo hub recommends three presets and respects tracking and session limits", () => {
  const bundle = getDemoBundle();
  const hub = (params) => demoRpc(bundle, "get_workspace_hub", params);
  assert.deepEqual(hub(), bundle.workspaceHub);
  assert.deepEqual(hub().recentProjects.map((p) => p.recommendedPresetId), ["design-desk", "minimal-coding", "video-studio"]);
  bundle.presetState.ignoredSessions = ["demo-heavy"];
  assert.doesNotMatch(JSON.stringify(hub()), /demo-heavy|dashboard/);
  assert.equal(hub({ limitSessions: 1 }).recentProjects.length, 1);
  bundle.presetState.trackingEnabled = false;
  assert.deepEqual(hub(), paused);
});

test("recent CLI prints tables or JSON and honors paused tracking", (t) => {
  const paths = fixture(t);
  const env = { ...process.env, AGY_RELAY_DATA_DIR: paths.dataDir, AGY_RELAY_AGY_DIR: paths.agyDir,
    AGY_RELAY_CONFIG_DIR: paths.configDir, AGY_RELAY_AGENTS_DIR: paths.agentsDir };
  const run = (...args) => execFileSync(process.execPath, ["bin/agy-relay.mjs", "recent", ...args], { env, encoding: "utf8" });
  assert.match(run(), /Recent Projects[\s\S]*Recent Files[\s\S]*main.ts/);
  const data = run("--json");
  assert.doesNotMatch(data, privateText);
  assert.equal(JSON.parse(data).recentFiles.length, 1);
  setSessionTracking({ paths, enabled: false });
  assert.match(run(), /paused/);
  assert.deepEqual(JSON.parse(run("--json")), paused);
});
