#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { getDemoBundle } from "../core/demo-data.mjs";
import { generateHandoff, redactSecretsText } from "../core/handoff.mjs";
import { analyzeSession, listSessions } from "../core/sessions.mjs";
import { auditStartup } from "../core/startup-diet.mjs";

const rootDir = fileURLToPath(new URL("../../", import.meta.url));
const { version } = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8"));
const protocolVersions = ["2025-06-18", "2025-03-26", "2024-11-05"];
const tabs = ["xray", "latency", "handoff", "diet"];
const languages = ["en", "zh"];
const rpcMethods = ["list_sessions", "analyze_session", "generate_handoff", "audit_startup", "get_demo_bundle"];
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
    description: "Load AGY Relay session, handoff, startup audit, and demo data.",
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
  if (typeof value !== "string" || !value.trim()) {
    throw new RpcError(-32602, "conversationId must be a nonempty string");
  }
  return value;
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
    if (Buffer.byteLength(JSON.stringify(compact)) < 499_000) return compact;
  }
  return { ...result, structuredContent: compactSnapshot(result.structuredContent, 0) };
}

function errorResponse(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function safeMessage(error) {
  return redactSecretsText(error instanceof Error ? error.message : "Request failed").text;
}

export function createRelayMcpRuntime({ paths, appHtml } = {}) {
  async function relayRpc(args) {
    const method = oneOf(args.method, rpcMethods, "method");
    const params = optionsObject(args.params === undefined ? {} : args.params);
    switch (method) {
      case "list_sessions": {
        const limit = nonnegativeInteger(params.limit === undefined ? 30 : params.limit, "limit");
        return { sessions: await listSessions({ paths, limit }) };
      }
      case "analyze_session":
        return analyzeSession(conversationId(params.conversationId), { paths });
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
      case "get_demo_bundle":
        return getDemoBundle();
    }
  }

  async function openRelay(args) {
    const tab = oneOf(args.tab === undefined ? "xray" : args.tab, tabs, "tab");
    const lang = oneOf(args.lang === undefined ? "en" : args.lang, languages, "lang");
    const requestedId = args.conversationId === undefined ? undefined : conversationId(args.conversationId);
    const sessions = await listSessions({ paths });
    const activeId = requestedId ?? sessions[0]?.conversationId;
    const activeAnalysis = activeId ? await analyzeSession(activeId, { paths }) : null;
    const startupAudit = auditStartup({ paths });
    const { budget } = startupAudit;
    const summary = lang === "zh"
      ? "AGY Relay 已打开。发现 " + sessions.length + " 个会话，自定义预算已使用 " + budget.budgetPct.toFixed(1) + "%。"
      : "AGY Relay opened. " + sessions.length + " recent sessions, " + budget.budgetPct.toFixed(1) + "% of customization budget used.";
    return limitSnapshot(textResult(summary, { tab, lang, sessions, activeAnalysis, startupAudit }));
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
  const runtime = createRelayMcpRuntime();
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
