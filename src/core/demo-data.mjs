import { buildRecentProjects, extractRecentFilesFromSteps, mergeRecentFiles } from "./activity-model.mjs";
import { auditCache, evaluateAlert } from "./cache-audit.mjs";
import { buildPresetFromTemplate, resolveCatalog } from "./catalog-model.mjs";
import { digestAccumulator } from "./digest-model.mjs";
import { buildHandoff } from "./handoff-format.mjs";
import { analyzeLatency } from "./latency.mjs";
import {
  emptyState, exportPresetBundle, finishChange, importPresetBundle, pinEnabled, planChange, removePreset, setProjectPref,
  safeDirectory, setPin, setSessionIgnored, setTracking, upsert,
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

// Offline mirror of presets/catalog.json for browsers and Node 20 without JSON imports.
// test/catalog.test.mjs compares every field with the canonical catalog.
const demoCatalog = {
  schemaVersion: 1,
  updatedAt: "2026-12-14",
  templates: [
    {
      id: "minimal-coding", icon: "⚡", name: "Minimal Coding", nameZh: "极速纯码",
      description: "Keep local coding agents and pinned tools available while you edit, test, and review code.",
      descriptionZh: "保留本地编程助手和已固定的工具，专注于写代码、跑测试和代码审查。",
      author: "@QuasarForge-boy", tags: ["coding", "minimal", "agents"],
      plugins: ["local-agents-hub"],
      categories: ["core"], matchers: [],
      workflowHint: "diet_minimal",
    },
    {
      id: "frontend-studio", icon: "🎨", name: "Frontend & UI Studio", nameZh: "前端视觉设计台",
      description: "Turn a design into components, then check layout, spacing, and responsive behavior in the browser.",
      descriptionZh: "将设计稿拆成组件，在浏览器中检查布局、间距和不同屏幕尺寸下的显示效果。",
      author: "@QuasarForge-boy", tags: ["frontend", "design", "tailwind"],
      plugins: ["stitch-design-pack", "qiaomu-ui-learn", "chrome-devtools-plugin", "local-agents-hub"],
      categories: ["creative", "browser"], matchers: ["tailwind.config.*", "vite.config.*", "next.config.*"],
      workflowHint: "switch_and_relay",
    },
    {
      id: "google-office", icon: "📄", name: "Google Workspace Office", nameZh: "办公文档套件",
      description: "Gather notes from Drive and Gmail, summarize figures in Sheets, and prepare slides for your next meeting.",
      descriptionZh: "从云端硬盘和邮件中收集资料，用表格汇总数据，为下次会议准备演示文稿。",
      author: "@QuasarForge-boy", tags: ["office", "documents", "meetings"],
      plugins: ["gdocs", "gdrive", "gmail", "gslides", "gsheets", "gcalendar", "office-pack"],
      categories: ["office"], matchers: [],
      workflowHint: "switch_and_relay",
    },
    {
      id: "video-3d-studio", icon: "🎬", name: "Video & 3D Studio", nameZh: "视频与三维创作",
      description: "Prepare 3D assets, sequence shots in Remotion, and preview timing before the final render.",
      descriptionZh: "准备三维素材，在 Remotion 中编排镜头，渲染前预览画面节奏。",
      author: "@QuasarForge-boy", tags: ["video", "3d", "remotion"],
      plugins: ["remotion-pack", "creative-pack"],
      categories: ["creative"], matchers: ["remotion.config.*", "*.blend"],
      workflowHint: "switch_and_relay",
    },
    {
      id: "mobile-harmony", icon: "📱", name: "Mobile & HarmonyOS", nameZh: "移动与鸿蒙开发",
      description: "Build HarmonyOS and Android apps, run device tests, and investigate failures from the command line.",
      descriptionZh: "构建鸿蒙和 Android 应用，运行真机测试，并通过命令行排查故障。",
      author: "@QuasarForge-boy", tags: ["mobile", "harmonyos", "android"],
      plugins: ["hm-pack", "arkcli-pack", "android-cli-plugin", "local-agents-hub"],
      categories: ["dev"], matchers: ["oh-package.json5", "build-profile.json5", "AndroidManifest.xml"],
      workflowHint: "switch_and_relay",
    },
    {
      id: "web-debug-audit", icon: "🔍", name: "Web Audit & Debug", nameZh: "浏览器调试排障",
      description: "Reproduce browser bugs, inspect network requests and console errors, and verify fixes with Playwright.",
      descriptionZh: "复现浏览器问题，检查网络请求和控制台错误，用 Playwright 验证修复效果。",
      author: "@QuasarForge-boy", tags: ["browser", "debug", "playwright"],
      plugins: ["chrome-devtools-plugin", "cdp-pack"],
      categories: ["browser"], matchers: ["playwright.config.*"],
      workflowHint: "switch_and_relay",
    },
  ],
};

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
  const descriptions = new Map([
    ["workspace-review", "Review pending changes and flag missing tests before a build."],
    ["arkcli-build", "Build a HarmonyOS application and summarize compiler diagnostics."],
    ["arkcli-test", "Run ArkUI tests and group failures by component."],
    ["remotion-render", "Render a composition to MP4 with synchronized audio."],
    ["remotion-preview", "Preview key frames and check caption timing."],
    ["markdown-format", "Normalize Markdown headings, lists and code fences."],
  ]);
  for (const [directory, , description] of catalog) descriptions.set("plugin:" + directory, description);
  const skills = inventory.map(([name, source, descriptionChars, active = true]) => ({
    description: descriptions.get(name) ?? descriptions.get(source),
    name, directory: name, source, descriptionChars, active, loose: source !== "builtin" && !source.startsWith("plugin:"),
    hash: name === "workspace-review" ? "9c1d1a2093bdb4669e0c204782cf25d94b24b3911b21b15b04d300bd10fe672bd" : null,
  }));
  return buildStartupReport({ plugins, skills, servers });
}

function demoWorkspace(conversationId) {
  return conversationId === "demo-lean"
    ? { workspaceLabel: "relay-cli", entries: ["package.json"], signals: ["node"] }
    : { workspaceLabel: "dashboard", entries: ["tailwind.config.js", "vite.config.ts", "package.json"],
      signals: ["design", "web", "node"] };
}

function demoRecommendation(conversationId, state, startupAudit) {
  return rankPresets(demoWorkspace(conversationId), state, startupAudit);
}

function demoHub(presetState, startupAudit, { limitSessions = 12, limitFiles = 20, limitProjects = 8 } = {},
  sessions = undefined) {
  if (presetState.trackingEnabled === false) return { trackingPaused: true, recentFiles: [], recentProjects: [] };
  const history = (sessions ?? demoSessions()).map(({ analysis: { session }, steps }) => ({
    ...session, ...demoWorkspace(session.conversationId), steps,
  }));
  history.push({
    conversationId: "demo-video", title: "Render the launch trailer", modifiedAt: iso(-86400),
    workspaceLabel: "video-studio", entries: ["remotion.config.ts", "intro.blend"], signals: ["video", "creative"],
    steps: [
      { createdAt: iso(-86700), toolCalls: [{ name: "view_file", args: { path: "remotion.config.ts" } }] },
      { createdAt: iso(-86500), toolCalls: [{ name: "write_file", args: { path: "src/LaunchTrailer.tsx" } }] },
      { createdAt: iso(-86400), toolCalls: [{ name: "edit_file", args: { path: "src/Root.tsx" } }] },
    ],
  });
  const contexts = history.filter((s) => !presetState.ignoredSessions.includes(s.conversationId)).slice(0, limitSessions);
  const lists = contexts.map(({ steps, conversationId, title, workspaceLabel }) =>
    extractRecentFilesFromSteps(steps, { conversationId, sessionTitle: title, workspaceLabel, limit: Infinity }));
  return {
    trackingPaused: false, recentFiles: mergeRecentFiles(lists, { limit: limitFiles }),
    recentProjects: buildRecentProjects(contexts, { presetState, startupAudit, limit: limitProjects }),
  };
}

function demoDigest(analyses, { days = 7, limit = 40 } = {}, state = {}) {
  const digest = digestAccumulator(days, limit, baseTime + 900000);
  if (state.trackingEnabled === false) return { ...digest.finish(), trackingPaused: true };
  const ignored = new Set(state.ignoredSessions);
  for (const analysis of analyses) {
    if (!ignored.has(analysis.session.conversationId)) digest.add(Date.parse(analysis.session.modifiedAt), analysis);
  }
  const titles = ["Profile asset loading", "Review component tests", "Update color tokens", "Trace build latency"];
  for (let i = 1; i < days; i++) {
    if (i % 7 === 5 || ignored.has("demo-history-" + i)) continue;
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
  function changePreset(presetId, undo = false) {
    const change = planChange(state, startupAudit, presetId, undo);
    for (const name of change.enabled) enabled.add(name);
    for (const name of change.disabled) enabled.delete(name);
    return finishChange(state, change, demoStartup(enabled));
  }
  switch (method) {
    case "get_catalog": return resolveCatalog(demoCatalog, startupAudit, state);
    case "install_catalog_preset": {
      const { templateId } = params;
      const view = resolveCatalog(demoCatalog, startupAudit, state);
      const template = view.templates.find((item) => item.id === templateId);
      const saved = upsert(state, buildPresetFromTemplate(template, params));
      const result = params.apply === true ? changePreset(saved.preset.id) : { ok: true, ...saved, startupAudit };
      return {
        ...result, templateId, matchedPlugins: template.matchedPlugins, missingPlugins: template.missingPlugins,
        catalog: resolveCatalog(demoCatalog, result.startupAudit, state),
      };
    }
    case "get_workspace_hub": return demoHub(state, startupAudit, params);
    case "match_workspace": return demoRecommendation(conversationId, state, startupAudit);
    case "poll_session_delta":
      if (state.trackingEnabled === false && params.conversationId === undefined) {
        return { changed: false, trackingPaused: true };
      }
      return demoDelta({ ...params, conversationId });
    case "get_digest": return demoDigest(demoSessions().map((s) => s.analysis), params, state);
    case "set_session_tracking": return setTracking(state, params.enabled);
    case "set_session_ignored": return setSessionIgnored(state, params.conversationId, params.ignored);
    case "pin_enabled_plugins": return pinEnabled(state, startupAudit);
    case "set_project_pref": return setProjectPref(state, params);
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
    case "apply_preset": return changePreset(id);
    case "undo_preset": return changePreset(id, true);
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
    workspaceHub: demoHub(presetState, startupAudit, {}, [heavy, lean]),
    workspaceRecommendation: demoRecommendation(conversationId, presetState, startupAudit),
    digests: { 7: demoDigest(analyses), 30: demoDigest(analyses, { days: 30 }) },
  };
}
