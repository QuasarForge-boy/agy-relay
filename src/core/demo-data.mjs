import { auditCache } from "./cache-audit.mjs";
import { buildHandoff } from "./handoff-format.mjs";
import { analyzeLatency } from "./latency.mjs";
import { buildStartupReport } from "./startup-report.mjs";
import { parseTranscriptText } from "./transcript-format.mjs";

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
  const steps = parseTranscriptText(records.map((item) => JSON.stringify(item)).join("\n"));
  const session = {
    conversationId,
    title,
    modifiedAt: records.at(-1).created_at,
    workspaceUris: [],
    status: "COMPLETED",
    parentConversationId: null,
    notFullyIdle: false,
  };
  return { steps, analysis: { session, cache: auditCache(steps), latency: analyzeLatency(steps) } };
}

function demoStartup() {
  const plugins = [
    { directory: "workspace-tools", name: "workspace-toolkit", enabled: true,
      skillCount: 1, subagentCount: 2, ruleCount: 1, hookCount: 0 },
  ];
  const inventory = [
    ["workspace-review", "plugin:workspace-tools", 18800],
    ["workspace-review", "config", 18800],
    ["arkcli-build", "agents", 10800],
    ["arkcli-test", "agents", 10000],
    ["remotion-render", "config", 8500],
    ["remotion-preview", "antigravity", 7400],
    ["markdown-format", "builtin", 1600],
    ["markdown-format", "config", 600, false],
  ];
  const skills = inventory.map(([name, source, descriptionChars, active = true]) => ({
    name, directory: name, source, descriptionChars, active,
    loose: source !== "builtin" && !source.startsWith("plugin:"),
    hash: name === "workspace-review"
      ? "9c1d1a2093bdb4669e0c204782cf25d94b24b3911b21b15b04d300bd10fe672bd"
      : null,
  }));
  const servers = [
    {
      source: "plugin:workspace-tools", pluginName: "workspace-toolkit", serverKey: "project-inspector",
      active: true, legacyServerUrl: false, schemaBytes: 45720,
      tools: new Set(["list_files", "inspect_workspace_configuration_and_build_targets", "find_symbols"]),
    },
    {
      source: "global", pluginName: null, serverKey: "local-docs", active: true,
      legacyServerUrl: true, schemaBytes: 8240, tools: new Set(["find_page", "read_page"]),
    },
  ];
  return buildStartupReport({ plugins, skills, servers });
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

export function getDemoBundle({ conversationId = "demo-heavy", handoffOptions = {} } = {}) {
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
    planner(22, 661, 7900, 240500, 176, "The change is limited to test diagnostics. Keep the baseline responses intact and open a follow-up for the shared fixture serialization benchmark.", [], "gemini-4-flash"),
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
  const active = conversationId === lean.analysis.session.conversationId ? lean : heavy;
  const { includeGit = true, ...options } = handoffOptions;
  return {
    sessions: [heavy.analysis.session, lean.analysis.session],
    analyses: [heavy.analysis, lean.analysis],
    activeAnalysis: active.analysis,
    handoffPreview: buildHandoff(active.analysis.session, active.steps, {
      ...options, git: includeGit ? demoGit[active.analysis.session.conversationId] : null,
    }),
    startupAudit: demoStartup(),
  };
}
