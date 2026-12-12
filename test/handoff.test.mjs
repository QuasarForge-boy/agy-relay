import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { generateHandoff, redactSecretsText } from "../src/core/handoff.mjs";
import { analyzeSession, listSessions } from "../src/core/sessions.mjs";
import { planner, put, record, tempWorkspace, writeSession } from "./fixtures.mjs";

test("redacts credential formats and assignments with transparent counts", () => {
  const secrets = [
    "ghp_fakeGitHubToken000",
    "gho_fakeOAuthToken000",
    "github_pat_fakeFineGrainedToken000",
    "sk-fakeOpenAIKey000",
    "sk-ant-fakeAnthropicKey000",
    "AIzaFakeGoogleKey000",
    "AKIAFAKEA1B2C3D4E5F6",
    "Bearer fake.bearer.token",
    "-----BEGIN OPENSSH PRIVATE KEY-----\nfixture-key-material\n-----END OPENSSH PRIVATE KEY-----",
    "plain-password",
    "plain-api-key",
    "plain-token",
    "plain-secret",
  ];
  const text = [
    ...secrets.slice(0, 9),
    "password=" + secrets[9],
    'api_key="' + secrets[10] + '"',
    "token=" + secrets[11],
    "secret='" + secrets[12] + "'",
    "ordinary text",
  ].join("\n");
  const redacted = redactSecretsText(text);
  for (const secret of secrets) assert.ok(!redacted.text.includes(secret));
  assert.equal(redacted.redactionCount, 13);
  assert.equal(redacted.text.match(/\[REDACTED\]/g).length, 13);
  assert.match(redacted.text, /ordinary text/);
  assert.deepEqual(redactSecretsText(redacted.text), { text: redacted.text, redactionCount: 0 });
});

test("handoff extracts deterministic local context, prioritizes edits, and computes savings", async (t) => {
  const { paths } = tempWorkspace(t);
  const fence = String.fromCharCode(96).repeat(3);
  writeSession(paths, "handoff-origin", [
    record(0, "USER_INPUT", 0, {
      content: "First goal: ship the report.\n" + fence + "\n" + "huge log\n".repeat(100) + fence,
    }),
    planner(1, 1, 4000, 0, { content: "Old planner response", tool_calls: [
      { name: "read_file", args: { path: "notes.md" } },
      { name: "read_file", args: { path: "src/report.mjs" } },
    ] }),
    record(2, "USER_INPUT", 2, { content: "Old middle prompt" }),
    record(3, "USER_INPUT", 3, { content: "Prompt A: retain output compatibility" }),
    planner(4, 4, 200, 4000, {
      content: "Summary A: changed the report",
      tool_calls: [{ name: "edit_file", args: '{"file_path":"./src/report.mjs"}' }],
    }),
    record(5, "USER_INPUT", 5, { content: "Prompt B: keep the formatting" }),
    record(6, "USER_INPUT", 6, { content: "Prompt C: add this fake token=handoff-fixture-secret" }),
    planner(7, 7, 5800, 4200, {
      thinking: "Internal reasoning that should not be copied",
      content: "Summary B: focused checks passed",
      tool_calls: [{ name: "exec_command", args: { cmd: "node --test ./test/report.test.mjs" } }],
    }),
  ]);
  put(path.join(paths.agyDir, "annotations", "handoff-origin.pbtxt"),
    'metadata { title: "A \\"quoted\\" 报告 ghp_fakeTitleToken" }');
  writeSession(paths, "unrelated", [
    record(0, "USER_INPUT", 0, { content: "Unrelated conversation private fixture" }),
  ], { mtime: 20 });

  const options = { paths, includeGit: false };
  const result = await generateHandoff("handoff-origin", options);
  assert.deepEqual(result, await generateHandoff("handoff-origin", options));
  assert.match(result.markdown, /A "quoted" 报告/);
  for (const line of ["First goal", "Prompt A", "Prompt B", "Prompt C", "Summary A", "Summary B",
    "node --test ./test/report.test.mjs", "Continue in the new conversation"]) {
    assert.ok(result.markdown.includes(line));
  }
  for (const line of ["Unrelated conversation", "huge log", "Old middle prompt", "Old planner response",
    "Internal reasoning", "handoff-fixture-secret", "ghp_fakeTitleToken"]) {
    assert.ok(!result.markdown.includes(line));
  }
  assert.equal(result.markdown.match(/src\/report\.mjs/g).length, 1);
  assert.ok(result.markdown.indexOf("src/report.mjs") < result.markdown.indexOf("notes.md"));
  assert.equal(result.redactionCount, 2);
  assert.equal(result.beforeTokens, 10000);
  assert.equal(result.afterTokens, Math.ceil(result.markdown.length / 3.5));
  assert.equal(result.savedTokens, result.beforeTokens - result.afterTokens);
  assert.equal(result.savedPercent, 100 * result.savedTokens / result.beforeTokens);
  assert.match(result.markdown, new RegExp("10000 → " + result.afterTokens));

  const short = await generateHandoff("handoff-origin", { ...options, maxChars: 325, lang: "zh" });
  assert.ok(short.markdown.length <= 325);
  assert.match(short.markdown, /在新会话中继续/);
  assert.equal(short.afterTokens, Math.ceil(short.markdown.length / 3.5));
  await assert.rejects(generateHandoff("missing", options), /Conversation transcript not found/);
  await assert.rejects(analyzeSession("../unrelated", options), /Conversation transcript not found/);
  const sessions = await listSessions({ paths });
  assert.deepEqual(sessions.map(({ conversationId }) => conversationId), ["unrelated", "handoff-origin"]);
  assert.equal(sessions[0].title, "Unrelated conversation private fixture");
});

test("session discovery uses escaped annotation titles and read-only SQLite enrichment when available", async (t) => {
  const { paths } = tempWorkspace(t);
  const prompt = "\n\n " + "A".repeat(100) + "\nfollow-up line";
  writeSession(paths, "database-session", [record(0, "USER_INPUT", 0, { content: prompt })], { mtime: 5 });
  writeSession(paths, "annotation-session", [record(0, "USER_INPUT", 0, { content: prompt })]);
  put(path.join(paths.agyDir, "annotations", "annotation-session.pbtxt"),
    String.raw`title:"Release \"notes\" \344\270\255"`);
  const dbPath = path.join(paths.agyDir, "conversation_summaries.db");
  const uri = pathToFileURL(paths.agentsDir).href;
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import("node:sqlite"));
  } catch {
    put(dbPath, "SQLite unavailable fixture");
  }
  if (DatabaseSync) {
    const db = new DatabaseSync(dbPath);
    db.exec("CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT, workspace_uris TEXT, status TEXT, parent_conversation_id TEXT, not_fully_idle INTEGER)");
    db.prepare("INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?)")
      .run("database-session", "A database title", JSON.stringify([uri]), "COMPLETED", "parent-session", 0);
    db.close();
  }
  const sessions = await listSessions({ paths });
  assert.equal(sessions[1].title, 'Release "notes" 中');
  assert.equal(sessions[0].title, DatabaseSync ? "A database title" : "A".repeat(80));
  if (DatabaseSync) {
    assert.deepEqual(sessions[0].workspaceUris, [uri]);
    assert.equal(sessions[0].status, "COMPLETED");
    assert.equal(sessions[0].parentConversationId, "parent-session");
    assert.equal(sessions[0].notFullyIdle, false);
  }
});
