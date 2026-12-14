import { auditCache, evaluateAlert } from "./cache-audit.mjs";
import { digestAccumulator } from "./digest-model.mjs";
import { buildHandoff } from "./handoff-format.mjs";
import { analyzeLatency } from "./latency.mjs";
import {
  emptyState, exportPresetBundle, finishChange, importPresetBundle, planChange, removePreset, safeDirectory, setPin, upsert,
} from "./preset-model.mjs";
import { buildStartupReport } from "./startup-report.mjs";
import { parseTranscriptText } from "./transcript-format.mjs";
import { rankPresets } from "./workspace-model.mjs";

const baseTime = Date.UTC(2026, 4, 12, 9);
const iso = (seconds) => new Date(baseTime + seconds * 1000).toISOString();
const step = (step_index, seconds, type, fields) => ({
  step_index, type, status: "COMPLETED", created_at: iso(seconds), ...fields,
});
const user = (index, seconds, content) => step(index, seconds, "USER_INPUT", { content });
const planner = (index, seconds, input_tokens, cache_read_tokens, output_tokens, content, tool_calls = [], model = "gemini-4-neon-xhigh") =>
  step(index, seconds, "PLANNER_RESPONSE", {
    model, input_tokens, cache_read_tokens, output_tokens, content, tool_calls,
  });
const tool = (index, start, end, name) => step(index, start, "GENERIC", {
  tool_name: name,
  content: "Created At: " + iso(start) + "\nCompleted At: " + iso(end) + "\nCompleted successfully.",
});

function demoAnalysis(conversationId, title, records) {
  const lines = records.map((item) => JSON.stringify(item) + "\n");
  const steps = parseTranscriptText(lines.join(""));
  const workspaceLabel = conversationId === "demo-heavy" ? "dashboard" : "relay-cli";
  const session = {
    conversationId,
    title,
    modifiedAt: records.at(-1).created_at,
    workspaceLabel,
    status: "COMPLETED",
    parentConversationId: null,
    notFullyIdle: false,
  };
  const cache = auditCache(steps);
  return { steps, lines, analysis: {
    session, workspaceLabel, stepCount: steps.length, cache, alert: evaluateAlert(cache), latency: analyzeLatency(steps),
  } };
}

function demoPresets() {
  const presets = [
    ["video-studio", "Video Studio", "剪视频工作台", "🎬", ["remotion-pack", "creative-pack"], ["remotion.config.*"]],
    ["minimal-coding", "Minimal Coding", "极速纯码", "⚡", ["local-agents-hub"], ["relay-cli"]],
    ["design-desk", "Design Desk", "前端设计台", "🎨", ["stitch-design-pack", "local-agents-hub"], ["tailwind.config.*"]],
  ].map(([id, name, nameZh, icon, plugins, matchers]) => ({ id, name, nameZh, icon, plugins, matchers, updatedAt: iso(0) }));
  return { ...emptyState(), presets };
}

function demoStartup(enabled) {
  const plugins = [];
  const inventory = [
    ["workspace-review", "config", 1200], ["arkcli-build", "agents", 860],
    ["arkcli-test", "agents", 650], ["remotion-render", "config", 1280],
    ["remotion-preview", "antigravity", 780], ["markdown-format", "builtin", 600],
  ];
  const servers = [{
    source: "global", pluginName: null, serverKey: "local-docs", active: true,
    legacyServerUrl: true, schemaBytes: 8240, tools: new Set(["find_page", "read_page"]),
  }];
  const catalog = [
    ["agy-relay", "AGY Relay", "Session diagnostics and handoff", 0, 0, 0, "app", 2],
    ["local-agents-hub", "Local Agents Hub", "Workspace review and build automation", 14, 2350, 5, "project-inspector", 16],
    ["remotion-pack", "Remotion Pack", "Video composition and rendering", 26, 4980, 2, "render", 9],
    ["creative-pack", "Creative Pack", "Storyboard and audio production", 19, 3410, 3, "studio", 12],
    ["stitch-design-pack", "Stitch Design Pack", "Prototypes and design systems", 22, 3680, 1, "design", 11],
    ["hm-pack", "HarmonyOS Pack", "ArkUI development and device tests", 32, 5950, 4, "device", 21],
  ];
  for (const [directory, displayName, description, skillCount, tokens, subagentCount, serverKey, tools] of catalog) {
    const active = enabled ? enabled.has(directory) : directory !== "stitch-design-pack";
    const source = "plugin:" + directory;
    plugins.push({ directory, displayName, description, name: directory, enabled: active, skillCount,
      subagentCount, ruleCount: 0, hookCount: 0 });
    for (let i = 0; i < skillCount; i++) {
      const name = !i && directory === "local-agents-hub" ? "workspace-review" : directory + "-" + i;
      const chars = Math.floor((i + 1) * tokens / skillCount) - Math.floor(i * tokens / skillCount);
      inventory.push([name, source, chars * 4, active]);
    }
    servers.push({
      source, pluginName: directory, serverKey, active, legacyServerUrl: false, schemaBytes: tools * 2860,
      tools: new Set(Array.from({ length: tools }, (_, i) => !i && serverKey === "project-inspector"
        ? "inspect_workspace_configuration_and_build_targets" : "action_" + i)),
    });
  }
  const skills = inventory.map(([name, source, descriptionChars, active = true]) => ({
    name, directory: name, source, descriptionChars, active, loose: source !== "builtin" && !source.startsWith("plugin:"),
    hash: name === "workspace-review" ? "9c1d1a2093bdb4669e0c204782cf25d94b24b3911b21b15b04d300bd10fe672bd" : null,
  }));
  return buildStartupReport({ plugins, skills, servers });
}

function demoRecommendation(conversationId, state, startupAudit) {
  const workspace = conversationId === "demo-lean"
    ? { workspaceLabel: "relay-cli", entries: ["package.json"], signals: ["node"] }
    : { workspaceLabel: "dashboard", entries: ["tailwind.config.js", "vite.config.ts", "package.json"],
      signals: ["design", "web", "node"] };
  return rankPresets(workspace, state, startupAudit);
}

function demoDigest(analyses, { days = 7, limit = 40 } = {}) {
  const digest = digestAccumulator(days, limit, baseTime + 900000);
  for (const analysis of analyses) digest.add(Date.parse(analysis.session.modifiedAt), analysis);
  const titles = ["Profile asset loading", "Review component tests", "Update color tokens", "Trace build latency"];
  for (let i = 1; i < days; i++) {
    if (i % 7 === 5) continue;
    const ms = baseTime - i * 86400000;
    const size = 18000 + (i * 37000) % 195000;
    const sample = demoAnalysis("demo-history-" + i, titles[i % titles.length], [
      user(0, 0, "Check the build."),
      planner(1, 8, size, 0, 220, "Running checks."),
      tool(2, 9, 20 + i, "run_command"),
      planner(3, 43 + i, 8000 + i * 700, Math.floor(size * (i % 3 ? 0.94 : 0.62)), 370, "Checks passed."),
    ]);
    digest.add(ms, sample.analysis);
  }
  return digest.finish();
}

function demoDelta({ conversationId, byteOffset = 0, prevSize, prevMtimeMs, prevBreakCount }) {
  const { lines, analysis } = demoSessions().find((s) => s.analysis.session.conversationId === conversationId) ?? {};
  if (!analysis) throw new Error("Unknown demo session.");
  const bytes = new TextEncoder().encode(lines.join(""));
  const size = bytes.length, mtimeMs = Date.parse(analysis.session.modifiedAt);
  const cursor = { conversationId, size, mtimeMs, byteOffset: size };
  if (byteOffset === size && prevSize === size && Math.floor(prevMtimeMs) === mtimeMs) return { changed: false, ...cursor };
  const reset = byteOffset > size;
  const tail = bytes.subarray(reset ? 0 : byteOffset);
  const alert = evaluateAlert(analysis.cache, { prevBreakCount: reset ? 0 : prevBreakCount });
  return { changed: true, ...cursor, reset, addedBytes: tail.length,
    deltaSteps: parseTranscriptText(new TextDecoder().decode(tail)).length, analysis: { ...analysis, alert }, alert };
}

export function demoRpc({ startupAudit, presetState, activeAnalysis, sessionId }, method, params = {}) {
  const state = structuredClone(presetState);
  const enabled = new Set(startupAudit.plugins.filter((p) => p.enabled).map((p) => p.directory));
  const { directory, pinned, id } = params;
  const conversationId = params.conversationId ?? sessionId ?? activeAnalysis?.session.conversationId ?? "demo-heavy";
  switch (method) {
    case "match_workspace": return demoRecommendation(conversationId, state, startupAudit);
    case "poll_session_delta": return demoDelta({ ...params, conversationId });
    case "get_digest": return demoDigest(demoSessions().map((s) => s.analysis), params);
    case "export_presets": return exportPresetBundle(state);
    case "import_presets": return importPresetBundle(state, params.bundle, { mode: params.mode });
    case "get_presets": return state;
    case "save_preset": return upsert(state, params);
    case "delete_preset": return removePreset(state, id);
    case "toggle_pin": return setPin(state, directory, pinned);
    case "toggle_plugin":
      if (!safeDirectory(directory)) throw new Error("Invalid plugin directory.");
      if (!params.enabled && state.pinnedPlugins.includes(directory)) throw new Error("Plugin is pinned.");
      if (params.enabled) enabled.add(directory);
      else enabled.delete(directory);
      return { ok: true, directory, enabled: params.enabled, startupAudit: demoStartup(enabled) };
    case "apply_preset":
    case "undo_preset": {
      const change = planChange(state, startupAudit, id, method === "undo_preset");
      for (const name of change.enabled) enabled.add(name);
      for (const name of change.disabled) enabled.delete(name);
      return finishChange(state, change, demoStartup(enabled));
    }
    default: throw new Error("Unknown demo action.");
  }
}

const dashboardChecks = [
  "summary-cards", "activity-feed", "capacity-forecast", "customer-cohorts", "data-freshness",
  "error-breakdown", "event-stream", "export-preview", "filter-presets", "geography-map",
  "health-indicators", "incident-history", "infrastructure-costs", "latency-percentiles",
  "monthly-rollup", "notification-rules", "pipeline-stages", "quota-usage", "regional-slices",
  "release-markers", "retention-curves", "revenue-trends", "service-dependencies", "traffic-mix",
  "usage-distribution", "workspace-access", "year-over-year", "time-window-comparison",
  "permission-matrix", "scheduled-reports", "retention-policies", "time-zone-boundaries",
  "response-contracts", "integration-status", "sampling-coverage", "service-latency",
  "artifact-publishing", "segment-comparison", "audit-events", "account-summary",
];
const verificationCalls = dashboardChecks.flatMap((name) => [
  { name: "read_file", args: { path: `packages/dashboard/src/features/analytics/${name}/__fixtures__/baseline-dashboard-response.ts` } },
  { name: "read_file", args: { path: `packages/dashboard/src/features/analytics/${name}/__tests__/dashboard-build-regression.test.ts` } },
  { name: "run_command", args: { command: `node --test packages/dashboard/src/features/analytics/${name}/__tests__/dashboard-build-regression.test.ts --test-reporter=spec` } },
]);
const demoGit = {
  "demo-heavy": "git branch --show-current\nperf/dashboard-fixtures\n\ngit status --short\n M test/dashboard.test.mjs\n\ngit diff --stat\n test/dashboard.test.mjs | 16 ++++++++++------",
  "demo-lean": "git branch --show-current\ndocs/inspect-help\n\ngit status --short\n M bin/runner.mjs\n\ngit diff --stat\n bin/runner.mjs | 2 +-",
};

function demoSessions() {
  const heavy = demoAnalysis("demo-heavy", "Investigate a slow dashboard build", [
    user(0, 0, "Find the dashboard build slowdown. Keep the fix small and preserve the exported API. The fixture-only credential is api_key=demo-dashboard-placeholder."),
    planner(1, 5, 10000, 0, 310, "I’ll inspect the dashboard and its build inputs.", [
      { name: "read_file", args: { path: "src/dashboard.ts" } },
    ]),
    tool(2, 6, 20, "read_file"),
    planner(3, 40, 185000, 10000, 1080, "The input bundle contains generated dashboard data.", [
      { name: "run_command", args: { command: "node --test test/dashboard.test.mjs" } },
    ]),
    tool(4, 41, 83, "run_command"),
    planner(5, 99, 94000, 195000, 602, "The tests pass. A full fixture dump dominates the test output."),
    user(6, 430, "Limit the test output. Leave the production dashboard behavior unchanged."),
    planner(7, 436, 240000, 54000, 708, "I’ll cap the fixture diagnostics in the test harness.", [
      { name: "edit_file", args: { path: "test/dashboard.test.mjs" } },
    ]),
    tool(8, 437, 449, "edit_file"),
    planner(9, 463, 76000, 4000, 410, "I capped the diagnostic output. Rerun the focused test and record the build time."),
    planner(10, 472, 12000, 79500, 246, "The compact fixture now fits the test-report output limit."),
    planner(11, 480, 42000, 90000, 310, "I traced the remaining delay to shared fixture serialization."),
    planner(12, 493, 85000, 130000, 280, "The generated fixture import expands the planner context."),
    planner(13, 511, 111000, 213000, 340, "I’ll compare the same fixture with the faster planner."),
    planner(14, 530, 245000, 175000, 210, "The faster planner reproduced the slowdown.", [], "gemini-4-flash"),
    user(15, 538, "Run the fixture compatibility checks. Keep test names and baseline response formats stable, including empty responses and date-range boundaries."),
    planner(16, 550, 21000, 412000, 385, "I’ll verify each dashboard feature against its baseline fixture.", verificationCalls, "gemini-4-flash"),
    tool(17, 551, 588, "run_command"),
    step(18, 618, "SYSTEM_MESSAGE", { content: "Background verification complete." }),
    planner(19, 630, 224000, 170000, 429, "All feature-specific baselines pass, including empty responses and date-range boundaries. The compatibility suite uses direct assertions on baseline response shape and order.", [], "gemini-4-flash"),
    user(20, 645, "Record the remaining validation steps and leave the benchmark as a separate follow-up."),
    planner(21, 652, 135000, 155000, 335, "The focused fixture tests pass. Next, run the dashboard build twice on the same runner and record both timings. Compare cold-build timings separately from warm-build timings.", [], "gemini-4-flash"),
    planner(22, 661, 27900, 240500, 176, "The change is limited to test diagnostics. Keep the baseline responses intact and open a follow-up for the shared fixture serialization benchmark.", [], "gemini-4-flash"),
  ]);
  const lean = demoAnalysis("demo-lean", "Clarify the CLI help text", [
    user(0, -900, "Clarify the inspect command help and verify its output."),
    planner(1, -897, 5200, 0, 160, "I’ll read the command definition.", [
      { name: "read_file", args: { path: "bin/runner.mjs" } },
    ]),
    tool(2, -896, -895, "read_file"),
    planner(3, -892, 650, 5120, 220, "The inspect description now explains which session is selected."),
    user(4, -875, "Confirm that --help exits successfully."),
    planner(5, -871, 480, 5680, 120, "The help command returned exit code 0."),
  ]);
  return [heavy, lean];
}

export function getDemoBundle({ conversationId = "demo-heavy", handoffOptions = {} } = {}) {
  const [heavy, lean] = demoSessions();
  const analyses = [heavy.analysis, lean.analysis];
  const active = conversationId === lean.analysis.session.conversationId ? lean : heavy;
  const startupAudit = demoStartup(), presetState = demoPresets();
  const { includeGit = true, ...options } = handoffOptions;
  return {
    sessions: [heavy.analysis.session, lean.analysis.session],
    analyses,
    activeAnalysis: active.analysis,
    handoffPreview: buildHandoff(active.analysis.session, active.steps, {
      ...options, git: includeGit ? demoGit[active.analysis.session.conversationId] : null,
    }),
    startupAudit, presetState,
    workspaceRecommendation: demoRecommendation(conversationId, presetState, startupAudit),
    digests: { 7: demoDigest(analyses), 30: demoDigest(analyses, { days: 30 }) },
  };
}
