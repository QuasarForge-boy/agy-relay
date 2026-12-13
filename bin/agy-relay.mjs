#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateHandoff, redactSecretsText } from "../src/core/handoff.mjs";
import { resolvePaths } from "../src/core/paths.mjs";
import { togglePlugin } from "../src/core/plugin-control.mjs";
import { applyPreset, deletePreset, loadPresetState, savePreset, undoLastPreset } from "../src/core/presets.mjs";
import { analyzeSession, listSessions } from "../src/core/sessions.mjs";
import { auditStartup } from "../src/core/startup-diet.mjs";

const usage = [
  "Usage: agy-relay <command> [options]",
  "",
  "  sessions [--limit N] [--json]",
  "  inspect [conversationId] [--json]",
  "  cache [conversationId] [--json]",
  "  latency [conversationId] [--json]",
  "  handoff [conversationId] [--max-chars N] [--lang en|zh] [--no-git] [--out PATH] [--json]",
  "  diet [--json]",
  "  plugin enable|disable <directory> [--json]",
  "  preset list|undo [--json]",
  "  preset save <name> --plugins a,b [--icon 🎬] [--id slug] [--json]",
  "  preset apply|delete <id-or-name> [--json]",
  "",
  "Session commands use the most recently modified conversation when no ID is supplied.",
  "  --help      Show this help.",
  "  --version   Show the installed version.",
].join("\n");

const sessionCommands = new Set(["inspect", "cache", "latency", "handoff"]);
const extraOptions = {
  sessions: new Set(["--limit"]),
  handoff: new Set(["--max-chars", "--lang", "--no-git", "--out"]),
  preset: new Set(["--plugins", "--icon", "--id"]),
};

class UsageError extends Error {}

function parseArgs([command, ...args]) {
  if (!command || command === "--help" || args.includes("--help")) return { command: "help" };
  if (command === "--version" && !args.length) return { command: "version" };
  const manage = command === "plugin" || command === "preset";
  if (!sessionCommands.has(command) && command !== "sessions" && command !== "diet" && !manage) {
    throw new UsageError("Unknown command: " + command);
  }
  const options = { command, includeGit: true };
  if (manage) {
    options.action = args.shift();
    const actions = command === "plugin" ? ["enable", "disable"] : ["list", "save", "apply", "delete", "undo"];
    if (!actions.includes(options.action)) throw new UsageError("Expected " + command + " " + actions.join("|"));
  }
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--json") {
      options.json = true;
    } else if (extraOptions[command]?.has(arg) && (!manage || options.action === "save")) {
      if (arg === "--no-git") {
        options.includeGit = false;
        continue;
      }
      const value = args[++index];
      if (!value || value.startsWith("--")) throw new UsageError(arg + " requires a value");
      if (arg === "--limit" || arg === "--max-chars") {
        const number = Number(value);
        if (!/^\d+$/.test(value) || !Number.isSafeInteger(number)) {
          throw new UsageError(arg + " requires a nonnegative integer");
        }
        if (arg === "--limit") options.limit = number;
        else options.maxChars = number;
      } else if (arg === "--lang") {
        if (value !== "en" && value !== "zh") throw new UsageError("--lang requires en or zh");
        options.lang = value;
      } else if (manage) {
        options[arg.slice(2)] = value;
      } else {
        options.out = value;
      }
    } else if (manage && !arg.startsWith("-") && !options.target && !["list", "undo"].includes(options.action)) {
      options.target = arg;
    } else if (!arg.startsWith("-") && sessionCommands.has(command) && options.conversationId === undefined) {
      if (!arg.trim()) throw new UsageError("conversationId must be a nonempty string");
      options.conversationId = arg;
    } else {
      throw new UsageError("Unexpected argument: " + arg);
    }
  }
  if (manage && !["list", "undo"].includes(options.action) && !options.target?.trim()) {
    throw new UsageError("Missing argument for " + command + " " + options.action);
  }
  if (options.action === "save" && !options.plugins) throw new UsageError("preset save requires --plugins");
  return options;
}

async function managePlugins({ action, target, id, icon, plugins }) {
  switch (action) {
    case "enable":
    case "disable":
      return togglePlugin(target, action === "enable");
    case "list":
      return loadPresetState();
    case "save":
      return savePreset({ id, name: target, icon, plugins: plugins.split(",").map((item) => item.trim()) });
    case "apply":
      return applyPreset({ id: target });
    case "delete":
      return deletePreset({ id: target });
    case "undo":
      return undoLastPreset();
  }
}

function formatChange(result) {
  if (result.ok === false) return result.message + " " + result.fallbackCommand;
  if (result.presets) return table(["ID", "Name", "Plugins"], result.presets.map((p) => [p.id, p.name, p.plugins.join(", ")]));
  if (result.directory) return (result.enabled ? "Enabled " : "Disabled ") + result.directory;
  if (result.deleted) return "Deleted " + result.id;
  if (!result.startupAudit) return "Saved " + result.preset.id;
  return (result.restored ? "Restored previous plugins" : "Applied " + result.preset.id) +
    " · +" + result.enabled.length + " enabled · -" + result.disabled.length + " disabled · Budget " +
    result.beforeBudgetPct.toFixed(1) + "% → " + result.afterBudgetPct.toFixed(1) + "%";
}

function cellText(value) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ");
}

function table(headers, rows) {
  if (!rows.length) return "None.";
  const lines = [headers, ...rows.map((row) => row.map(cellText))];
  const widths = headers.map((header, index) => lines.reduce(
    (width, row) => Math.min(72, Math.max(width, row[index].length)), header.length,
  ));
  return lines.map((row) => row.map((value, index) => {
    const width = widths[index];
    return (value.length > width ? value.slice(0, width - 1) + "…" : value).padEnd(width);
  }).join("  ").trimEnd()).join("\n");
}

const count = (value) => value.toLocaleString("en-US");
const percent = (value) => (100 * value).toFixed(1) + "%";
const seconds = (value) => value.toFixed(1) + "s";

function bar(ratio) {
  const filled = Math.min(20, Math.max(0, Math.round(ratio * 20)));
  return "[" + "#".repeat(filled) + "-".repeat(20 - filled) + "]";
}

function formatCache(cache) {
  return [
    "KV-Cache  " + bar(cache.overallCacheHitRate) + " " + percent(cache.overallCacheHitRate) + " hit",
    "Health    " + cache.health + " (" + cache.healthScore + "/100)",
    "Context   " + count(cache.latestContextTokens) + " latest / " + count(cache.peakContextTokens) + " peak tokens",
    "Breaks    " + cache.coldBreakCount + "  |  " + count(cache.totalWastedTokens) + " wasted tokens",
    "",
    table(["Step", "Cause", "Gap", "Wasted tokens"], cache.breaks.map((item) => [
      item.stepIndex, item.cause, seconds(item.gapSeconds), count(item.wastedTokens),
    ])),
  ].join("\n");
}

function formatLatency(latency) {
  const totals = latency.totals;
  return [
    "Latency  " + seconds(totals.activeSec) + " active  |  " + seconds(totals.userIdleSec) + " user idle",
    "",
    table(["Turn step", "Model", "Tools", "User idle"], latency.turns.map((turn) => [
      turn.stepIndex, seconds(turn.modelSec), seconds(turn.toolSec), seconds(turn.userIdleSec),
    ])),
    "",
    "Slowest tools",
    table(["Name", "Count", "Total", "Average", "Max"], latency.slowestTools.map((tool) => [
      tool.name, tool.count, seconds(tool.totalSec), seconds(tool.avgSec), seconds(tool.maxSec),
    ])),
    "",
    "Context growth",
    table(["Step", "Added tokens", "Preceding tools"], latency.bloatCulprits.map((culprit) => [
      culprit.stepIndex, count(culprit.deltaContext), culprit.toolNames.join(", "),
    ])),
  ].join("\n");
}

function formatDiet({ budget, mcpNameRisks, duplicates, looseClusters, heavyMcps, recommendations }) {
  return [
    "Customization  " + bar(budget.budgetPct / 100) + " " + budget.budgetPct.toFixed(1) + "%",
    count(budget.estimatedCustomizationTokens) + " / " + count(budget.tokenBudget) +
      " estimated tokens  |  eviction risk: " + budget.evictionRisk,
    budget.activeSkills + " of " + budget.totalSkills + " skills active  |  " +
      budget.activeSubagentCount + " subagents  |  " + budget.activeMcpToolCount + " MCP tools",
    "",
    table(["MCP server", "Active", "Tools", "Schema bytes"], heavyMcps.map((server) => [
      server.serverKey, server.active ? "yes" : "no", server.toolCount, count(server.schemaBytes),
    ])),
    "",
    "MCP name and configuration risks",
    table(["Server", "Risk", "Detail"], mcpNameRisks.map((risk) => [
      risk.serverKey, risk.type, risk.fullName ?? risk.prefix ?? "",
    ])),
    "",
    "Duplicate skills",
    table(["Name", "Exact copy", "Sources"], duplicates.map((duplicate) => [
      duplicate.name, duplicate.exactCopy ? "yes" : "no",
      duplicate.instances.map(({ source }) => source).join(", "),
    ])),
    "",
    "Loose skill clusters",
    table(["Family", "Skills"], looseClusters.map((cluster) => [cluster.family, cluster.skills.join(", ")])),
    "",
    "Recommendations",
    ...(recommendations.length
      ? recommendations.map(({ severity, message }) => "- [" + severity + "] " + cellText(message))
      : ["None."]),
  ].join("\n");
}

function canonical(file) {
  const normalized = existsSync(file) ? realpathSync(file) : path.resolve(file);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function writeHandoff(file, markdown) {
  const target = path.resolve(file);
  const directory = realpathSync(path.dirname(target));
  const basename = path.basename(target);
  const destination = path.join(directory, basename);
  const configPaths = [resolvePaths().configDir, path.join(os.homedir(), ".gemini", "config")];
  if ((process.platform === "win32" && /[:. ]$|:/.test(basename)) ||
      configPaths.some((configDir) => canonical(destination) === canonical(path.join(configDir, "config.json")) ||
        canonical(destination) === path.join(canonical(configDir), "config.json"))) {
    throw new UsageError("Choose an output path other than the Antigravity configuration file");
  }
  const temporary = path.join(directory, ".agy-relay-" + randomUUID() + ".tmp");
  writeFileSync(temporary, markdown, { encoding: "utf8", flag: "wx", mode: 0o600 });
  try {
    renameSync(temporary, destination);
  } finally {
    rmSync(temporary, { force: true });
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const { command, json } = options;
  if (command === "help") return console.log(usage);
  if (command === "version") {
    return console.log(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version);
  }
  let result;
  let formatted;
  if (command === "plugin" || command === "preset") {
    result = await managePlugins(options);
    if (result.ok === false) process.exitCode = 1;
    if (!json) formatted = formatChange(result);
  } else if (command === "sessions") {
    result = await listSessions({ limit: options.limit });
    if (!json) formatted = table(["Conversation ID", "Title", "Modified"], result.map((session) => [
      session.conversationId, session.title, session.modifiedAt,
    ]));
  } else if (command === "diet") {
    result = auditStartup();
    if (!json) formatted = formatDiet(result);
  } else {
    const id = options.conversationId ?? (await listSessions({ limit: 1 }))[0]?.conversationId;
    if (!id) throw new Error("No Antigravity session transcripts found");
    if (command === "handoff") {
      result = await generateHandoff(id, options);
      if (options.out) writeHandoff(options.out, result.markdown);
      formatted = result.markdown;
    } else {
      const analysis = await analyzeSession(id);
      result = command === "inspect" ? analysis : analysis[command];
      if (!json) {
        if (command === "cache") formatted = formatCache(analysis.cache);
        else if (command === "latency") formatted = formatLatency(analysis.latency);
        else formatted = cellText(analysis.session.title || id) + "\n\n" +
          formatCache(analysis.cache) + "\n\n" + formatLatency(analysis.latency);
      }
    }
  }
  const output = json ? JSON.stringify(result, null, 2) : formatted;
  process.stdout.write(output + (output.endsWith("\n") ? "" : "\n"));
}

main().catch((error) => {
  const message = redactSecretsText(error.message).text;
  if (["plugin", "preset"].includes(process.argv[2]) && process.argv.includes("--json")) {
    process.stdout.write(JSON.stringify({ ok: false, code: error.code || "INVALID_REQUEST", message }) + "\n");
  } else process.stderr.write(message + "\n");
  process.exitCode = error instanceof UsageError ? 2 : 1;
});
