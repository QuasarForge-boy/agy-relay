import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import path from "node:path";
import { visitJsonMembers } from "./json-fields.mjs";
import { resolvePaths } from "./paths.mjs";
import { safeDirectory } from "./preset-model.mjs";
import { buildStartupReport } from "./startup-report.mjs";

function directoryEntries(directory) {
  try {
    return readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
  } catch {
    return [];
  }
}

function readText(file) {
  try {
    return lstatSync(file).isFile() ? readFileSync(file, "utf8") : "";
  } catch {
    return "";
  }
}

function readJson(file) {
  try {
    return JSON.parse(readText(file));
  } catch {
    return null;
  }
}

function pluginOverrides(file) {
  const overrides = new Map();
  try {
    visitJsonMembers(readText(file), (key, _value, readMembers) => {
      if (key !== "plugins") return false;
      readMembers((directory, _entry, readPlugin) => {
        readPlugin((field, value) => {
          if (field === "enabled" && (value === "true" || value === "false")) {
            overrides.set(directory, value === "true");
          }
        });
        return true;
      });
      return true;
    });
  } catch {
    overrides.clear();
  }
  return overrides;
}

function mcpDescriptors(file) {
  const descriptors = [];
  try {
    visitJsonMembers(readText(file), (key, _value, readMembers) => {
      if (key !== "mcpServers") return false;
      readMembers((serverKey, value, readServer) => {
        if (value !== "{") return false;
        const descriptor = { serverKey, enabled: true, disabled: false, legacyServerUrl: false };
        readServer((field, token) => {
          if (field === "serverUrl") descriptor.legacyServerUrl = true;
          if (field === "enabled" && token === "false") descriptor.enabled = false;
          if (field === "disabled" && token === "true") descriptor.disabled = true;
        });
        descriptors.push(descriptor);
        return true;
      });
      return true;
    });
  } catch {
    return [];
  }
  return descriptors;
}

function yamlValue(source, name) {
  const field = new RegExp("^" + name + ":[ \\t]*(.*)(?:\\n((?:[ \\t]+[^\\n]*\\n?)*))?", "m").exec(source);
  if (!field) return "";
  const value = field[1].trim();
  const continuation = field[2]?.trimEnd() ?? "";
  if (/^[>|][+-]?(?:\s*#.*)?$/.test(value)) {
    const lines = continuation.split("\n").map((line) => line.trim());
    return value.startsWith(">") ? lines.join(" ").trim() : lines.join("\n").trim();
  }
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replaceAll("''", "'");
  return [value, continuation.trim()].filter(Boolean).join(" ").replace(/\s+#.*$/, "").trim();
}

function scanSkills(root, { source, active = true, loose = false }) {
  const skills = [];
  for (const entry of directoryEntries(root)) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const folder = path.join(root, entry.name);
    const file = path.join(folder, "SKILL.md");
    let isFile;
    try {
      isFile = lstatSync(file).isFile();
    } catch {
      continue;
    }
    if (!isFile) continue;
    const text = readText(file).replaceAll("\r\n", "\n");
    const frontmatter = /^\uFEFF?---[ \t]*\n((?:[^\n]*\n)*?)---[ \t]*(?:\n|$)/.exec(text)?.[1] ?? "";
    const description = yamlValue(frontmatter, "description");
    skills.push({
      name: yamlValue(frontmatter, "name") || entry.name,
      directory: entry.name,
      folder,
      source,
      active,
      loose,
      description, descriptionChars: description.length,
    });
  }
  return skills;
}

function folderHash(root) {
  const digest = createHash("sha256");
  const walk = (folder, prefix) => {
    const entries = readdirSync(folder, { withFileTypes: true })
      .sort((left, right) => left.name < right.name ? -1 : Number(left.name > right.name));
    for (const entry of entries) {
      const file = path.join(folder, entry.name);
      const relative = prefix + entry.name;
      if (entry.isDirectory()) {
        digest.update(JSON.stringify(["directory", relative]) + "\n");
        walk(file, relative + "/");
      } else if (entry.isFile()) {
        const contentHash = createHash("sha256").update(readFileSync(file)).digest("hex");
        digest.update(JSON.stringify(["file", relative, contentHash]) + "\n");
      } else if (entry.isSymbolicLink()) {
        digest.update(JSON.stringify(["link", relative, readlinkSync(file)]) + "\n");
      }
    }
  };
  try {
    walk(root, "");
    return digest.digest("hex");
  } catch {
    return null;
  }
}

function hashDuplicateCandidates(skills) {
  const byName = new Map();
  for (const skill of skills) {
    const group = byName.get(skill.name) ?? [];
    group.push(skill);
    byName.set(skill.name, group);
  }
  for (const group of byName.values()) {
    if (new Set(group.map(({ source }) => source)).size > 1) {
      for (const skill of group) skill.hash = folderHash(skill.folder);
    }
  }
}

function markdownCount(directory) {
  return directoryEntries(directory).filter((entry) => entry.isFile() && /\.md$/i.test(entry.name)).length;
}

function hookCount(file) {
  const parsed = readJson(file);
  const hooks = parsed?.hooks ?? parsed;
  if (Array.isArray(hooks)) return hooks.length;
  if (!hooks || typeof hooks !== "object") return 0;
  return Object.values(hooks).reduce((sum, value) => sum + (Array.isArray(value) ? value.length : 1), 0);
}

function mcpServers(file, source, plugin = null) {
  return mcpDescriptors(file).map(({ serverKey, enabled, disabled, legacyServerUrl }) => ({
    source, serverKey, legacyServerUrl,
    pluginName: plugin?.name ?? null,
    active: (plugin?.enabled ?? true) && enabled && !disabled,
    tools: new Set(),
    schemaBytes: 0,
  }));
}

function pluginManifest(folder) {
  for (const subdir of ["", ".agent-plugin", ".claude-plugin"]) {
    const manifest = readJson(path.join(folder, subdir, "plugin.json"));
    if (manifest && typeof manifest === "object" && !Array.isArray(manifest)) return manifest;
  }
  return {};
}

function scanPlugins(configDir, skills, servers) {
  const overrides = pluginOverrides(path.join(configDir, "config.json"));
  const root = path.join(configDir, "plugins");
  const plugins = [];
  for (const entry of directoryEntries(root)) {
    if (!entry.isDirectory() || !safeDirectory(entry.name)) continue;
    const folder = path.join(root, entry.name);
    const manifest = pluginManifest(folder);
    const plugin = {
      directory: entry.name,
      name: typeof manifest?.name === "string" && manifest.name ? manifest.name : entry.name,
      displayName: typeof manifest?.displayName === "string" ? manifest.displayName.trim() : "",
      description: typeof manifest?.description === "string" ? manifest.description.trim() : "",
      enabled: overrides.get(entry.name) ?? !manifest?.disabled,
      subagentCount: markdownCount(path.join(folder, "agents")),
      ruleCount: markdownCount(path.join(folder, "rules")),
      hookCount: hookCount(path.join(folder, "hooks.json")) + hookCount(path.join(folder, "hooks", "hooks.json")),
    };
    const source = "plugin:" + entry.name;
    const pluginSkills = scanSkills(path.join(folder, "skills"), { source, active: plugin.enabled });
    plugin.skillCount = pluginSkills.length;
    skills.push(...pluginSkills);
    const seen = new Set();
    for (const file of ["mcp_config.json", ".mcp.json"]) {
      for (const server of mcpServers(path.join(folder, file), source, plugin)) {
        if (seen.has(server.serverKey)) continue;
        seen.add(server.serverKey);
        servers.push(server);
      }
    }
    plugins.push(plugin);
  }
  return plugins;
}

function schemaNames(schema, stem) {
  if (Array.isArray(schema)) return schema.flatMap((tool) => schemaNames(tool));
  if (!schema || typeof schema !== "object") return [];
  const tools = schema.tools ?? schema.result?.tools ?? schema.toolSchemas;
  if (Array.isArray(tools)) return schemaNames(tools);
  if (tools && typeof tools === "object") return Object.keys(tools);
  const name = schema.name ?? schema.toolName ?? schema.function?.name ?? schema.tool?.name;
  if (typeof name === "string" && name) return [name];
  return stem && (schema.inputSchema || schema.input_schema || schema.parameters || schema.type === "object")
    ? [stem]
    : [];
}

function prefixFor(server) {
  return server.pluginName ? "mcp_" + server.pluginName + "_" + server.serverKey + "_" : "";
}

function attributeSchemas(agyDir, servers) {
  const root = path.join(agyDir, "mcp");
  const qualified = servers.filter(({ pluginName }) => pluginName)
    .map((server) => ({ server, prefix: prefixFor(server) }))
    .sort((left, right) => right.prefix.length - left.prefix.length);
  for (const folder of directoryEntries(root)) {
    if (!folder.isDirectory()) continue;
    const directory = path.join(root, folder.name);
    const scoped = qualified.filter(({ prefix, server }) => [
      prefix.slice(0, -1),
      server.pluginName + "_" + server.serverKey,
      server.pluginName + "-" + server.serverKey,
    ].includes(folder.name));
    const byKey = servers.filter(({ serverKey }) => serverKey === folder.name || "mcp_" + serverKey === folder.name);
    const global = byKey.filter(({ pluginName }) => !pluginName);
    let fallback = scoped[0]?.server ?? global[0] ?? (byKey.length === 1 ? byKey[0] : null);
    for (const entry of directoryEntries(directory)) {
      if (!entry.isFile() || !/\.json$/i.test(entry.name)) continue;
      const text = readText(path.join(directory, entry.name));
      let names;
      try {
        names = schemaNames(JSON.parse(text), entry.name.slice(0, -5));
      } catch {
        continue;
      }
      if (!names.length) continue;
      const size = Buffer.byteLength(text);
      const matches = new Map();
      for (const name of names) {
        let server = qualified.find(({ prefix }) => name.startsWith(prefix))?.server ?? fallback;
        if (!server) {
          fallback = {
            source: "cached-schema", pluginName: null, serverKey: folder.name, active: false,
            legacyServerUrl: false, tools: new Set(), schemaBytes: 0,
          };
          servers.push(fallback);
          server = fallback;
        }
        const prefix = prefixFor(server);
        server.tools.add(prefix && !name.startsWith(prefix) ? prefix + name : name);
        matches.set(server, (matches.get(server) ?? 0) + 1);
      }
      let remaining = size;
      for (const [server, count] of matches) {
        const share = Math.min(remaining, Math.ceil(size * count / names.length));
        server.schemaBytes += share;
        remaining -= share;
      }
    }
  }
}

export function auditStartup({ paths } = {}) {
  const { configDir, agentsDir, agyDir } = resolvePaths(paths);
  const skills = [];
  const servers = mcpServers(path.join(configDir, "mcp_config.json"), "global");
  const plugins = scanPlugins(configDir, skills, servers);
  const roots = [
    [path.join(configDir, "skills"), "config", true],
    [path.join(agentsDir, "skills"), "agents", true],
    [path.join(agyDir, "skills"), "antigravity", true],
    [path.join(agyDir, "builtin", "skills"), "builtin", false],
  ];
  for (const [root, source, loose] of roots) skills.push(...scanSkills(root, { source, loose }));
  hashDuplicateCandidates(skills);
  attributeSchemas(agyDir, servers);
  return buildStartupReport({ plugins, skills, servers });
}
