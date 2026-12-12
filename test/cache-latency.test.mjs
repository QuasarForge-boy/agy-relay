import assert from "node:assert/strict";
import test from "node:test";
import { auditCache } from "../src/core/cache-audit.mjs";
import { analyzeLatency } from "../src/core/latency.mjs";
import { parseTranscriptText } from "../src/core/transcript.mjs";
import { iso, jsonl, planner, record } from "./fixtures.mjs";

const stepsFrom = (records) => parseTranscriptText(jsonl(records));

test("classifies five cache break causes in strict priority and calculates waste", () => {
  const cache = auditCache(stepsFrom([
    planner(1, 0, 10000, 0),
    record(2, "SYSTEM_MESSAGE", 340),
    planner(3, 350, 5000, 0, { model: "model-b" }),
    planner(4, 650, 5000, 1000, { model: "model-c" }),
    record(5, "SYSTEM_MESSAGE", 944),
    planner(6, 950, 6000, 500, { model: "model-c" }),
    record(7, "SYSTEM_MESSAGE", 967),
    planner(8, 980, 6000, 1000, { model: "model-c" }),
    planner(9, 995, 6000, 1000, { model: "model-c" }),
  ]));
  assert.deepEqual(cache.breaks.map(({ cause }) => cause), [
    "COMPACTION_RESET", "MODEL_SWITCH", "TTL_IDLE_EXPIRE", "SYSTEM_WAKEUP_SHIFT", "PREFIX_DRIFT_OTHER",
  ]);
  assert.deepEqual(cache.breaks.map(({ wastedTokens }) => wastedTokens), [5000, 4000, 5500, 5500, 6000]);
  assert.equal(cache.coldBreakCount, 5);
  assert.equal(cache.totalWastedTokens, 26000);
  assert.equal(cache.latestContextTokens, 7000);
  assert.equal(cache.peakContextTokens, 10000);
  assert.equal(cache.totalCacheRead, 3500);
  assert.equal(cache.totalUncachedInput, 38000);
  assert.equal(cache.totalOutput, 600);
  assert.equal(cache.overallCacheHitRate, 3500 / 41500);
  assert.equal(cache.timeline.length, 6);
  assert.equal(cache.health, "critical");
  assert.ok(cache.healthScore >= 0 && cache.healthScore <= 100);
  assert.deepEqual(cache.watermarks, {
    maxWindow: 512000, costTierLine: 200000, ttftWarnLine: 260000, compactRiskLine: 400000,
  });
});

test("checks both cache-break boundaries and honors the configured context window", () => {
  const atPercentage = auditCache(stepsFrom([
    planner(1, 0, 20000, 0), planner(2, 1, 3600, 16400),
  ]), { maxWindow: 20000 });
  assert.equal(atPercentage.coldBreakCount, 0);
  assert.equal(atPercentage.health, "critical");
  const atMinimum = auditCache(stepsFrom([
    planner(1, 0, 4000, 0), planner(2, 1, 3000, 1000),
  ]));
  assert.equal(atMinimum.coldBreakCount, 1);
  assert.equal(atMinimum.totalWastedTokens, 3000);
  const belowMinimum = auditCache(stepsFrom([
    planner(1, 0, 10000, 0), planner(2, 1, 2999, 7001),
  ]));
  assert.equal(belowMinimum.coldBreakCount, 0);
});

test("splits turns, avoids double-counting overlapping tools, and ranks context growth", () => {
  const latency = analyzeLatency(stepsFrom([
    record(0, "USER_INPUT", 0),
    planner(1, 10, 10000, 0, { tool_calls: [{ name: "read_file" }, { name: "run_command" }] }),
    record(2, "GENERIC", 12, { content: "Created At: " + iso(12) + "\nCompleted At: " + iso(32) }),
    record(3, "GENERIC", 18, { content: "Created At: " + iso(18) + "\nCompleted At: " + iso(28) }),
    planner(4, 45, 5000, 10000, { tool_calls: [{ name: "read_file" }] }),
    record(5, "USER_INPUT", 75),
    planner(6, 80, 25000, 15000),
  ]));
  assert.deepEqual(latency.turns.map(({ modelSec, toolSec, userIdleSec }) => ({
    modelSec, toolSec, userIdleSec,
  })), [
    { modelSec: 25, toolSec: 20, userIdleSec: 30 },
    { modelSec: 5, toolSec: 0, userIdleSec: 0 },
  ]);
  assert.deepEqual(latency.totals, { modelSec: 30, toolSec: 20, bgWaitSec: 0, userIdleSec: 30, activeSec: 50 });
  assert.deepEqual(latency.slowestTools, [
    { name: "read_file", count: 1, totalSec: 20, maxSec: 20, avgSec: 20 },
    { name: "run_command", count: 1, totalSec: 10, maxSec: 10, avgSec: 10 },
  ]);
  assert.deepEqual(latency.bloatCulprits, [
    { stepIndex: 6, prevStepIndex: 4, deltaContext: 25000, toolNames: ["read_file"] },
    { stepIndex: 4, prevStepIndex: 1, deltaContext: 5000, toolNames: ["read_file", "run_command"] },
  ]);
});

test("caps a missing GENERIC duration at 600 seconds", () => {
  const latency = analyzeLatency(stepsFrom([
    record(0, "USER_INPUT", 0),
    planner(1, 2, 100, 0, { tool_calls: [{ name: "run_command" }] }),
    record(2, "GENERIC", 5),
    planner(3, 900, 10, 100),
    record(4, "USER_INPUT", 901),
  ]));
  assert.deepEqual(latency.totals, { modelSec: 300, toolSec: 600, bgWaitSec: 0, userIdleSec: 1, activeSec: 900 });
  assert.equal(latency.slowestTools[0].totalSec, 600);
});

test("separates async SYSTEM_MESSAGE wait into bgWaitSec without inflating modelSec", () => {
  const latency = analyzeLatency(stepsFrom([
    record(0, "USER_INPUT", 0),
    planner(1, 5, 1000, 0, { tool_calls: [{ name: "run_command" }] }),
    record(2, "GENERIC", 6, { content: "Created At: " + iso(6) + "\nCompleted At: " + iso(10) }),
    record(3, "SYSTEM_MESSAGE", 110, { content: "Background task finished" }),
    planner(4, 115, 500, 1000),
  ]));
  assert.equal(latency.totals.bgWaitSec, 100);
  assert.equal(latency.totals.toolSec, 4);
  assert.equal(latency.totals.modelSec, 11);
});
