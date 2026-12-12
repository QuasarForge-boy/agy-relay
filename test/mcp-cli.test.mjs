import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { getDemoBundle } from "../src/core/demo-data.mjs";
import { createRelayMcpRuntime } from "../src/mcp/server.mjs";
import { planner, put, record, tempWorkspace, writeSession } from "./fixtures.mjs";

const cli = fileURLToPath(new URL("../bin/agy-relay.mjs", import.meta.url));
const server = fileURLToPath(new URL("../src/mcp/server.mjs", import.meta.url));
const appHtml = fileURLToPath(new URL("../dist/app.html", import.meta.url));
const uiUri = "ui://agy-relay/app.html";
const rpc = (id, method, params) => ({ jsonrpc: "2.0", id, method, params });
const call = (id, name, args) => rpc(id, "tools/call", { name, arguments: args });

function withSession(t) {
  const { root, paths } = tempWorkspace(t);
  writeSession(paths, "latest", [
    record(0, "USER_INPUT", 0, { content: "Help improve the fixture." }),
    planner(1, 1, 5000, 0, { content: "Fixture improved." }),
    planner(2, 3, 1000, 5000, { content: "Ready for review." }),
  ], { mtime: 3 });
  const env = {
    ...process.env,
    AGY_RELAY_AGY_DIR: paths.agyDir,
    AGY_RELAY_CONFIG_DIR: paths.configDir,
    AGY_RELAY_AGENTS_DIR: paths.agentsDir,
  };
  delete env.AGY_RELAY_APP_HTML;
  return { root, paths, env };
}

function runCli(env, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { env, encoding: "utf8", timeout: 10000 });
  assert.ifError(result.error);
  return result;
}

test("stdio serves a full MCP JSON-RPC handshake, app metadata, HTML, and initial data", (t) => {
  const { env } = withSession(t);
  const messages = [
    rpc(1, "initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "fixture", version: "1" } }),
    { jsonrpc: "2.0", method: "notifications/initialized" },
    rpc(2, "tools/list"),
    rpc(3, "resources/list"),
    rpc(4, "resources/read", { uri: uiUri }),
    call(5, "open_relay", { tab: "latency", conversationId: "latest", lang: "zh" }),
    call(6, "relay_rpc", { method: "analyze_session", params: { conversationId: "latest" } }),
  ];
  const response = spawnSync(process.execPath, [server], {
    env, input: messages.map((message) => JSON.stringify(message)).join("\n") + "\n",
    encoding: "utf8", timeout: 10000,
  });
  assert.ifError(response.error);
  assert.equal(response.status, 0, response.stderr);
  const replies = response.stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line));
  assert.deepEqual(replies.map(({ id }) => id), [1, 2, 3, 4, 5, 6]);
  assert.ok(replies.every(({ jsonrpc }) => jsonrpc === "2.0"));
  const [initialize, toolList, resourceList, resourceRead, openRelay, relayRpc] = replies.map(({ result }) => result);
  assert.equal(initialize.protocolVersion, "2025-06-18");
  assert.equal(initialize.serverInfo.name, "agy-relay");
  assert.deepEqual(initialize.capabilities, { tools: {}, resources: {} });
  const [open, hidden] = toolList.tools;
  assert.equal(open.name, "open_relay");
  assert.equal(open._meta.ui.resourceUri, uiUri);
  assert.deepEqual(open._meta["com.google.antigravity/ui"].entrypoints, [
    { type: "aux_pane", title: "AGY Relay", hideFloatingComposer: true },
    { type: "global", title: "AGY Relay" },
  ]);
  assert.equal(hidden.name, "relay_rpc");
  assert.deepEqual(hidden._meta.ui.visibility, ["app"]);
  assert.equal(resourceList.resources[0].uri, uiUri);
  assert.deepEqual(resourceList.resources[0]._meta, { ui: { prefersBorder: false } });
  assert.equal(resourceRead.contents[0].mimeType, "text/html;profile=mcp-app");
  assert.equal(resourceRead.contents[0].text, readFileSync(appHtml, "utf8"));
  assert.equal(openRelay.content[0].type, "text");
  assert.equal(openRelay.structuredContent.lang, "zh");
  assert.equal(openRelay.structuredContent.tab, "latency");
  assert.equal(openRelay.structuredContent.sessions[0].conversationId, "latest");
  assert.equal(openRelay.structuredContent.startupAudit.budget.tokenBudget, 20000);
  assert.deepEqual(openRelay.structuredContent.activeAnalysis, relayRpc.structuredContent);
  assert.equal(relayRpc.structuredContent.cache.latestContextTokens, 6000);
});

test("runtime supports both older protocol versions, live resource reload, and every relay RPC operation", async (t) => {
  const { root, paths } = withSession(t);
  const file = put(path.join(root, "app.html"), "<!doctype html><title>First</title>");
  const runtime = createRelayMcpRuntime({ paths, appHtml: file });
  for (const version of ["2025-03-26", "2024-11-05"]) {
    const answer = await runtime.handleRequest(rpc(version, "initialize", { protocolVersion: version }));
    assert.equal(answer.result.protocolVersion, version);
  }
  const unsupported = await runtime.handleRequest(rpc(1, "initialize", { protocolVersion: "unknown" }));
  assert.equal(unsupported.result.protocolVersion, "2025-06-18");
  assert.match((await runtime.handleRequest(rpc(2, "resources/read", { uri: uiUri }))).result.contents[0].text, /First/);
  put(file, "<!doctype html><title>Second</title>");
  assert.match((await runtime.handleRequest(rpc(3, "resources/read", { uri: uiUri }))).result.contents[0].text, /Second/);
  const relay = async (method, params) => (await runtime.handleRequest(call(4, "relay_rpc", { method, params }))).result.structuredContent;
  assert.equal((await relay("list_sessions", { limit: 1 })).sessions[0].conversationId, "latest");
  assert.equal((await relay("analyze_session", { conversationId: "latest" })).cache.latestContextTokens, 6000);
  assert.match((await relay("generate_handoff", { conversationId: "latest", includeGit: false })).markdown, /Ready for review/);
  assert.equal((await relay("audit_startup")).budget.tokenBudget, 20000);
  const bundle = await relay("get_demo_bundle");
  assert.deepEqual(bundle, getDemoBundle());
  assert.equal(bundle.sessions.length, 2);
  assert.ok(bundle.activeAnalysis.cache.coldBreakCount > 0);
  assert.ok(bundle.activeAnalysis.latency.bloatCulprits.length > 0);
  assert.equal(bundle.analyses[1].cache.health, "healthy");
  assert.equal(bundle.analyses[1].cache.coldBreakCount, 0);
  assert.equal(bundle.handoffPreview.conversationId, bundle.activeAnalysis.session.conversationId);
  assert.equal(bundle.startupAudit.budget.tokenBudget, 20000);
  const missing = await runtime.handleRequest(call(5, "open_relay", { conversationId: "missing" }));
  assert.equal(missing.result.isError, true);
  assert.match(missing.result.content[0].text, /Conversation transcript not found/);
  const invalid = await runtime.handleRequest(call(6, "open_relay", { tab: "invalid" }));
  assert.equal(invalid.error.code, -32602);
});

test("open_relay keeps large snapshots below 500 KB using the newest timeline entries", async (t) => {
  const { paths } = tempWorkspace(t);
  writeSession(paths, "large", [
    record(0, "USER_INPUT", 0, { content: "Large session fixture" }),
    ...Array.from({ length: 2600 }, (_, index) => planner(index + 1, index + 1, 80, 10000, {
      model: "long-fixture-model".repeat(23),
    })),
  ]);
  const runtime = createRelayMcpRuntime({ paths });
  const response = await runtime.handleRequest(call(1, "open_relay", {}));
  assert.ok(Buffer.byteLength(JSON.stringify(response)) < 500000);
  const { activeAnalysis } = response.result.structuredContent;
  assert.equal(activeAnalysis.cache.timeline.at(-1).stepIndex, 2600);
  assert.ok(activeAnalysis.cache.timeline.length < 2600);
  assert.equal(activeAnalysis.cache.totalCacheRead, 2600 * 10000);
});

test("CLI returns JSON, Markdown, useful exit codes, and keeps config read-only", (t) => {
  const { root, paths, env } = withSession(t);
  const list = runCli(env, "sessions", "--limit", "1", "--json");
  assert.equal(list.status, 0, list.stderr);
  assert.equal(JSON.parse(list.stdout)[0].conversationId, "latest");
  const inspect = runCli(env, "inspect", "--json");
  assert.equal(inspect.status, 0, inspect.stderr);
  const analysis = JSON.parse(inspect.stdout);
  assert.equal(analysis.session.conversationId, "latest");
  assert.deepEqual(JSON.parse(runCli(env, "cache", "latest", "--json").stdout), analysis.cache);
  assert.deepEqual(JSON.parse(runCli(env, "latency", "latest", "--json").stdout), analysis.latency);
  assert.equal(JSON.parse(runCli(env, "diet", "--json").stdout).budget.tokenBudget, 20000);
  const output = path.join(root, "handoff.md");
  const handoff = runCli(env, "handoff", "--no-git", "--lang", "zh", "--max-chars", "450", "--out", output, "--json");
  assert.equal(handoff.status, 0, handoff.stderr);
  const { markdown } = JSON.parse(handoff.stdout);
  assert.equal(readFileSync(output, "utf8"), markdown);
  assert.ok(markdown.length <= 450);
  assert.match(markdown, /会话交接/);

  const config = put(path.join(paths.configDir, "config.json"), '{"plugins":{}}');
  const forbidden = runCli(env, "handoff", "--no-git", "--out", config);
  assert.equal(forbidden.status, 2);
  assert.equal(readFileSync(config, "utf8"), '{"plugins":{}}');
  assert.equal(runCli(env, "sessions", "--limit", "bad").status, 2);
  assert.equal(runCli(env, "unsupported").status, 2);
  const missing = runCli(env, "inspect", "missing", "--json");
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /Conversation transcript not found/);
  const help = runCli(env, "--help");
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Usage: agy-relay/);
  const version = runCli(env, "--version");
  assert.equal(version.status, 0, version.stderr);
  assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);
});
