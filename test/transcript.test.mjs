import assert from "node:assert/strict";
import test from "node:test";
import { parseTranscriptFile, parseTranscriptText } from "../src/core/transcript.mjs";
import { iso, jsonl, planner, record, tempWorkspace, writeSession } from "./fixtures.mjs";

test("Antigravity uncached input and cache reads add up to the context size", () => {
  const [response, zero] = parseTranscriptText(jsonl([planner(4, 1, 3200, 96800), planner(5, 2, 0, 0)]));
  assert.equal(response.stepIndex, 4);
  assert.equal(response.uncachedInput, 3200);
  assert.equal(response.cacheRead, 96800);
  assert.equal(response.totalContext, 100000);
  assert.equal(response.cacheHitRate, 0.968);
  assert.equal(response.outputTokens, 100);
  assert.equal(zero.totalContext, 0);
  assert.equal(zero.cacheHitRate, 0);
});

test("parses valid records in live files with blank lines and a trailing partial step", (t) => {
  const { paths } = tempWorkspace(t);
  const file = writeSession(paths, "partial", [
    record(0, "USER_INPUT", 0, { content: "first prompt" }),
    planner(1, 5, 1000, 9000),
  ], { tail: "\r\n   \n{\"step_index\":2,\"type\":\"PLANNER_RESP" });
  const steps = parseTranscriptFile(file);
  assert.deepEqual(steps.map(({ stepIndex }) => stepIndex), [0, 1]);
  assert.equal(steps[0].content, "first prompt");
  assert.equal(steps[1].totalContext, 10000);
  assert.deepEqual(parseTranscriptText(" \r\n{"), []);
});

test("GENERIC takes duration from the embedded Created At and Completed At timestamps", () => {
  const [tool, missing] = parseTranscriptText(jsonl([
    record(1, "GENERIC", 50, {
      content: "Created At: " + iso(9) + "\r\nCompleted At: " + iso(14) + "\r\nTool output",
    }),
    record(2, "GENERIC", 55, { content: "Tool with no explicit duration" }),
  ]));
  assert.equal(tool.durationSec, 5);
  assert.equal(tool.toolStartMs, Date.parse(iso(9)));
  assert.equal(tool.toolEndMs, Date.parse(iso(14)));
  assert.equal(missing.durationSec, null);
});
