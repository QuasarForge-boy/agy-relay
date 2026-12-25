#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { getCatalogView, installCatalogPreset } from "../core/catalog.mjs";
import { getDemoBundle } from "../core/demo-data.mjs";
import { buildLocalDigest } from "../core/digest.mjs";
import { generateHandoff, redactSecretsText } from "../core/handoff.mjs";
import { evaluateAlert, pollSessionDelta } from "../core/live-watch.mjs";
import { togglePlugin } from "../core/plugin-control.mjs";
import { safeConversationId } from "../core/preset-model.mjs";
import {
  applyPreset, deletePreset, exportPresets, importPresets, loadPresetState, pinEnabledPlugins, savePreset, updateProjectPref,
  setSessionTracking, toggleIgnoredSession, togglePinnedPlugin, undoLastPreset,
} from "../core/presets.mjs";
import { shareableText } from "../core/redaction.mjs";
import { analyzeSession, listSessions, sessionWorkspaceUris } from "../core/sessions.mjs";
import { auditStartup } from "../core/startup-diet.mjs";
import { getWorkspaceHub } from "../core/activity.mjs";
import { parseWorkspacePath, recommendPreset, workspaceBasename } from "../core/workspace-match.mjs";

const rootDir = fileURLToPath(new URL("../../", import.meta.url));
const { version } = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8"));
const protocolVersions = ["2025-06-18", "2025-03-26", "2024-11-05"];
const tabs = ["xray", "latency", "handoff", "diet", "digest"];
const languages = ["en", "zh"];
const rpcMethods = ["list_sessions", "analyze_session", "generate_handoff", "audit_startup", "get_demo_bundle",
  "toggle_plugin", "get_presets", "save_preset", "delete_preset", "toggle_pin", "apply_preset", "undo_preset",
  "set_project_pref", "match_workspace", "get_workspace_hub", "poll_session_delta", "get_digest", "export_presets", "import_presets",
  "get_catalog", "install_catalog_preset", "set_session_tracking", "set_session_ignored", "pin_enabled_plugins"];
const resource = {
  uri: "ui://agy-relay/app.html",
  name: "AGY Relay",
  mimeType: "text/html;profile=mcp-app",
  _meta: { ui: { prefersBorder: false } },
};
const toolDefinitions = [
  {
    name: "open_relay",
    description: "Open the AGY Relay panel to inspect KV-Cache breaks, 3-layer latency waterfall, startup budget diet, or generate a 0-LLM session handoff.",
    inputSchema: {
      type: "object",
      properties: {
        tab: { type: "string", enum: tabs },
        conversationId: { type: "string" },
        lang: { type: "string", enum: languages },
      },
    },
    _meta: {
      ui: { resourceUri: resource.uri },
      "com.google.antigravity/ui": {
        entrypoints: [
          { type: "aux_pane", title: "AGY Relay", hideFloatingComposer: true },
          { type: "global", title: "AGY Relay" },
        ],
      },
    },
  },
  {
    name: "relay_rpc",
    description: "Load Relay data and manage installed plugins and scene presets from the app.",
    inputSchema: {
      type: "object",
      properties: {
        method: { type: "string", enum: rpcMethods },
        params: { type: "object" },
      },
      required: ["method"],
    },
    _meta: { ui: { visibility: ["app"] } },
  },
];

class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function objectValue(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function optionsObject(value) {
  if (!objectValue(value)) throw new RpcError(-32602, "Expected an object");
  return value;
}

function conversationId(value) {
  if (!safeConversationId(value)) {
    throw new RpcError(-32602, "Expected a valid conversationId");
  }
  return value;
}

function only(params, keys) {
  if (Object.keys(params).some((key) => !keys.includes(key))) throw new RpcError(-32602, "Unexpected parameter");
}

function publicSession({ workspaceUris, ...session }) {
  return { ...session, title: shareableText(session.title), workspaceLabel: workspaceBasename(workspaceUris) };
}

function publicAnalysis(analysis, alert = evaluateAlert(analysis.cache)) {
  const session = publicSession(analysis.session);
  return { ...analysis, session, alert, workspaceLabel: session.workspaceLabel };
}

async function presetRequest(action) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof TypeError) throw new RpcError(-32602, error.message);
    throw error;
  }
}

function oneOf(value, allowed, name) {
  if (!allowed.includes(value)) throw new RpcError(-32602, name + " must be one of " + allowed.join(", "));
  return value;
}

function nonnegativeInteger(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RpcError(-32602, name + " must be a nonnegative integer");
  }
  return value;
}

function boolean(value, name) {
  if (typeof value !== "boolean") throw new RpcError(-32602, name + " must be a boolean");
  return value;
}

function textResult(text, structuredContent) {
  return { content: [{ type: "text", text }], structuredContent };
}

const chronological = new Set(["timeline", "breaks", "turns"]);

function compactSnapshot(value, limit, key) {
  if (Array.isArray(value)) {
    const subset = chronological.has(key) ? value.slice(Math.max(0, value.length - limit)) : value.slice(0, limit);
    return subset.map((item) => compactSnapshot(item, limit));
  }
  if (objectValue(value)) {
    return Object.fromEntries(Object.entries(value).map(
      ([name, item]) => [name, compactSnapshot(item, limit, name)],
    ));
  }
  if (typeof value === "string" && value.length > 1024 && key !== "conversationId") {
    return value.slice(0, 1023).replace(/[\uD800-\uDBFF]$/, "") + "…";
  }
  return value;
}

function limitSnapshot(result) {
  if (Buffer.byteLength(JSON.stringify(result)) < 499_000) return result;
  for (let limit = 256; limit >= 1; limit = Math.floor(limit / 2)) {
    const compact = { ...result, structuredContent: compactSnapshot(result.structuredContent, limit) };
    // Never let transcript trimming silently remove plugins from an editable preset.
    compact.structuredContent.presetState = result.structuredContent.presetState;
    compact.structuredContent.startupAudit.plugins = result.structuredContent.startupAudit.plugins;
    if (Buffer.byteLength(JSON.stringify(compact)) < 499_000) return compact;
  }
  return { ...result, structuredContent: { ...compactSnapshot(result.structuredContent, 0), reloadDiet: true } };
}

function errorResponse(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function safeMessage(error) {
  if (error?.path) return "Cannot access local data.";
  return redactSecretsText(error instanceof Error ? error.message : "Request failed").text;
}

export function createRelayMcpRuntime({ paths, appHtml, runner } = {}) {
  async function relayRpc(args) {
    const method = oneOf(args.method, rpcMethods, "method");
    const params = optionsObject(args.params === undefined ? {} : args.params);
    switch (method) {
      case "list_sessions": {
        const limit = nonnegativeInteger(params.limit === undefined ? 30 : params.limit, "limit");
        return { sessions: (await listSessions({ paths, limit })).map(publicSession) };
      }
      case "analyze_session":
        return publicAnalysis(await analyzeSession(conversationId(params.conversationId), { paths }));
      case "get_workspace_hub": {
        only(params, ["limitSessions", "limitFiles", "limitProjects"]);
        for (const [key, value] of Object.entries(params)) {
          if (!Number.isSafeInteger(value) || value < 1 || value > 50) {
            throw new RpcError(-32602, key + " must be an integer from 1 to 50");
          }
        }
        return await getWorkspaceHub({ paths, ...params });
      }
      case "match_workspace": {
        only(params, ["conversationId", "workspacePaths"]);
        let { workspacePaths } = params;
        if (workspacePaths !== undefined) {
          if (params.conversationId !== undefined || !Array.isArray(workspacePaths) ||
              !workspacePaths.every((input) => parseWorkspacePath(input))) {
            throw new RpcError(-32602, "Specify local workspacePaths or a conversationId");
          }
        } else {
          const id = params.conversationId === undefined ? undefined : conversationId(params.conversationId);
          workspacePaths = await sessionWorkspaceUris(id, { paths });
        }
        return recommendPreset({ workspacePaths, presetState: loadPresetState({ paths }), startupAudit: auditStartup({ paths }) });
      }
      case "poll_session_delta": {
        const fields = ["byteOffset", "prevSize", "prevBreakCount"];
        only(params, ["conversationId", "prevMtimeMs", ...fields]);
        if (params.conversationId !== undefined) conversationId(params.conversationId);
        for (const field of fields) if (params[field] !== undefined) nonnegativeInteger(params[field], field);
        if (params.prevMtimeMs !== undefined && (!Number.isFinite(params.prevMtimeMs) || params.prevMtimeMs < 0)) {
          throw new RpcError(-32602, "prevMtimeMs must be a nonnegative number");
        }
        if (params.conversationId === undefined && !loadPresetState({ paths }).trackingEnabled) {
          return { changed: false, trackingPaused: true };
        }
        const delta = await pollSessionDelta({ ...params, paths });
        if (delta.changed) delta.analysis = publicAnalysis(delta.analysis, delta.alert);
        return delta;
      }
      case "get_digest": {
        only(params, ["days", "limit"]);
        const { days = 7, limit = 40 } = params;
        if (!nonnegativeInteger(days, "days") || days > 90 || !nonnegativeInteger(limit, "limit") || limit > 100) {
          throw new RpcError(-32602, "Expected days from 1 to 90 and limit from 1 to 100");
        }
        return buildLocalDigest({ paths, days, limit });
      }
      case "set_session_tracking":
        only(params, ["enabled"]);
        return setSessionTracking({ paths, enabled: boolean(params.enabled, "enabled") });
      case "set_session_ignored":
        only(params, ["conversationId", "ignored"]);
        return presetRequest(() => toggleIgnoredSession({
          paths, conversationId: conversationId(params.conversationId), ignored: boolean(params.ignored, "ignored"),
        }));
      case "pin_enabled_plugins":
        only(params, []);
        return pinEnabledPlugins({ paths });
      case "get_catalog":
        only(params, []);
        return getCatalogView({ paths });
      case "install_catalog_preset":
        only(params, ["templateId", "id", "name", "lang", "apply"]);
        for (const key of ["templateId", "id", "name"]) {
          if (key !== "templateId" && params[key] === undefined) continue;
          if (typeof params[key] !== "string" || !params[key].trim()) {
            throw new RpcError(-32602, key + " must be a nonempty string");
          }
        }
        if (params.lang !== undefined) oneOf(params.lang, languages, "lang");
        if (params.apply !== undefined) boolean(params.apply, "apply");
        return presetRequest(() => installCatalogPreset({ ...params, paths, runner }));
      case "export_presets":
        only(params, []);
        return exportPresets({ paths });
      case "set_project_pref":
        only(params, ["projectKey", "pinned", "note"]);
        return presetRequest(() => updateProjectPref({
          paths, projectKey: params.projectKey, pinned: params.pinned, note: params.note,
        }));
      case "import_presets":
        only(params, ["bundle", "mode"]);
        return presetRequest(() => importPresets({ paths, bundle: optionsObject(params.bundle), mode: params.mode }));
      case "generate_handoff":
        return generateHandoff(conversationId(params.conversationId), {
          paths,
          maxChars: params.maxChars === undefined ? undefined : nonnegativeInteger(params.maxChars, "maxChars"),
          includeGit: params.includeGit === undefined ? undefined : boolean(params.includeGit, "includeGit"),
          redactSecrets: params.redactSecrets === undefined ? undefined : boolean(params.redactSecrets, "redactSecrets"),
          lang: params.lang === undefined ? undefined : oneOf(params.lang, languages, "lang"),
        });
      case "audit_startup":
        return auditStartup({ paths });
      case "toggle_plugin":
        return togglePlugin(params.directory, boolean(params.enabled, "enabled"), { paths, runner });
      case "get_presets":
        return loadPresetState({ paths });
      case "save_preset":
        return presetRequest(() => savePreset({
          paths, id: params.id, name: params.name, icon: params.icon, plugins: params.plugins, matchers: params.matchers,
        }));
      case "delete_preset":
        return deletePreset({ paths, id: params.id });
      case "toggle_pin":
        return togglePinnedPlugin({ paths, directory: params.directory, pinned: boolean(params.pinned, "pinned") });
      case "apply_preset":
        return applyPreset({ paths, id: params.id, runner });
      case "undo_preset":
        return undoLastPreset({ paths, runner });
      case "get_demo_bundle":
        return getDemoBundle();
    }
  }

  async function openRelay(args) {
    const lang = oneOf(args.lang === undefined ? "en" : args.lang, languages, "lang");
    const requestedId = args.conversationId === undefined ? undefined : conversationId(args.conversationId);
    const presetState = loadPresetState({ paths });
    const startupAudit = auditStartup({ paths });
    const paused = presetState.trackingEnabled === false && requestedId === undefined;
    const tab = args.tab === undefined ? (paused ? "diet" : "xray") : oneOf(args.tab, tabs, "tab");
    const sessions = paused ? [] : (await listSessions({ paths })).map(publicSession);
    const activeId = requestedId ?? sessions[0]?.conversationId;
    const activeAnalysis = activeId ? publicAnalysis(await analyzeSession(activeId, { paths })) : null;
    const { budget } = startupAudit;
    const summary = paused
      ? (lang === "zh" ? "AGY Relay 已打开。会话跟踪已暂停。" : "AGY Relay opened. Session tracking is paused.")
      : lang === "zh"
        ? "AGY Relay 已打开。发现 " + sessions.length + " 个会话，自定义预算已使用 " + budget.budgetPct.toFixed(1) + "%。"
        : "AGY Relay opened. " + sessions.length + " recent sessions, " + budget.budgetPct.toFixed(1) + "% of customization budget used.";
    return limitSnapshot(textResult(summary, {
      tab, lang, sessions, activeAnalysis, startupAudit, presetState, trackingPaused: paused,
    }));
  }

  async function callTool(params) {
    optionsObject(params);
    const args = optionsObject(params.arguments === undefined ? {} : params.arguments);
    if (!toolDefinitions.some(({ name }) => name === params.name)) throw new RpcError(-32602, "Unknown tool");
    try {
      if (params.name === "open_relay") return await openRelay(args);
      const data = await relayRpc(args);
      return textResult("AGY Relay data loaded.", data);
    } catch (error) {
      if (error instanceof RpcError) throw error;
      return { content: [{ type: "text", text: safeMessage(error) }], isError: true };
    }
  }

  async function dispatch(method, params) {
    switch (method) {
      case "initialize": {
        const requested = optionsObject(params).protocolVersion;
        return {
          protocolVersion: protocolVersions.includes(requested) ? requested : protocolVersions[0],
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: "agy-relay", version },
        };
      }
      case "ping":
        return {};
      case "tools/list":
        return { tools: structuredClone(toolDefinitions) };
      case "resources/list":
        return { resources: [structuredClone(resource)] };
      case "resources/templates/list":
        return { resourceTemplates: [] };
      case "resources/read": {
        if (optionsObject(params).uri !== resource.uri) throw new RpcError(-32002, "Resource not found");
        const file = appHtml ?? (process.env.AGY_RELAY_APP_HTML || path.join(rootDir, "dist", "app.html"));
        const { uri, mimeType, _meta } = resource;
        return { contents: [{ uri, mimeType, _meta: structuredClone(_meta), text: await readFile(file, "utf8") }] };
      }
      case "tools/call":
        return callTool(params);
      default:
        throw new RpcError(-32601, "Method not found");
    }
  }

  async function handleRequest(message) {
    const id = message?.id;
    const isNotification = objectValue(message) && !Object.hasOwn(message, "id");
    const validId = id === undefined || id === null || typeof id === "string" || Number.isFinite(id);
    if (!objectValue(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string" || !validId) {
      return errorResponse(null, -32600, "Invalid Request");
    }
    if (isNotification && message.method.startsWith("notifications/")) return undefined;
    try {
      const result = await dispatch(message.method, message.params === undefined ? {} : message.params);
      if (!isNotification) return { jsonrpc: "2.0", id, result };
    } catch (error) {
      if (!isNotification) {
        return error instanceof RpcError
          ? errorResponse(id, error.code, error.message)
          : errorResponse(id, -32603, safeMessage(error));
      }
    }
    return undefined;
  }

  return { handleRequest };
}

async function runStdio() {
  const args = process.argv.slice(2);
  const index = args.indexOf("--data-dir");
  const dataDir = index >= 0 ? args[index + 1] : args.find((arg) => arg.startsWith("--data-dir="))?.slice(11);
  const runtime = createRelayMcpRuntime({ paths: { dataDir } });
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    let request;
    try {
      request = JSON.parse(line);
    } catch {
      process.stdout.write(JSON.stringify(errorResponse(null, -32700, "Parse error")) + "\n");
      continue;
    }
    const reply = await runtime.handleRequest(request);
    if (reply !== undefined) process.stdout.write(JSON.stringify(reply) + "\n");
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runStdio().catch((error) => {
    process.stderr.write(safeMessage(error) + "\n");
    process.exitCode = 1;
  });
}
