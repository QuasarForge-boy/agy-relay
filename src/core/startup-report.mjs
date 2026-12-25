import { redactSecretsText, shareableText } from "./redaction.mjs";

const tokenBudget = 20000;
const severityOrder = { high: 0, medium: 1, low: 2 };
const categories = [
  ["core", /\b(agent|subagent|relay|hub|migrated|goldfish|settings|mcp-doctor)\b/],
  ["office", /\b(gdocs|gdrive|gmail|gslides|gsheets|gcalendar|office|word|excel|docs|drive|slides|sheets|calendar|notion|linear|mail)\b/],
  ["browser", /\b(chrome|cdp|devtools|browser|playwright|puppeteer|web-audit)\b/],
  ["creative", /\b(blender|comfy|comfyui|remotion|video|creative|design|stitch|ui-learn|figma|canva|image|media|3d)\b/],
  ["dev", /\b(hm-pack|harmony|arkui|arkcli|deveco|ohos|cloud|sdk|cli|docker|supabase|vercel|cloudflare|github|git|code|dev)\b/],
];

function categoryFor(directory, name, displayName, description) {
  const text = [directory, name, displayName, description].join(" ").toLowerCase();
  return categories.find(([, pattern]) => pattern.test(text))?.[0] ?? "other";
}

function safe(text) {
  return redactSecretsText(text).text;
}

function skillSummary(description) {
  const chars = Array.from(safe(shareableText(description || "")).replace(/\s+/g, " ").trim());
  return chars.length > 240 ? chars.slice(0, 239).join("") + "\u2026" : chars.join("");
}

function duplicateSkills(skills) {
  const byName = new Map();
  for (const skill of skills) {
    const group = byName.get(skill.name) ?? [];
    group.push(skill);
    byName.set(skill.name, group);
  }
  return [...byName.entries()]
    .filter(([, group]) => new Set(group.map((skill) => skill.source)).size > 1)
    .map(([name, group]) => ({
      name: shareableText(name),
      exactCopy: Boolean(group[0].hash) && group.every((skill) => skill.hash === group[0].hash),
      instances: group.map(({ source, directory, hash, active }) => ({
        source: shareableText(source), directory: shareableText(directory ?? ""), hash, active,
      })),
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

function looseSkillClusters(skills) {
  const families = new Map();
  for (const skill of skills) {
    if (!skill.loose) continue;
    const family = /^([a-z0-9]+)-/i.exec(skill.name)?.[1].toLowerCase();
    if (!family) continue;
    const names = families.get(family) ?? new Set();
    names.add(skill.name);
    families.set(family, names);
  }
  return [...families.entries()]
    .filter(([, names]) => names.size > 1)
    .map(([family, names]) => ({
      family,
      count: names.size,
      skills: [...names].sort().map(shareableText),
      suggestion: "Package related skills in the " + family + "-pack plugin.",
    }))
    .sort((left, right) => right.count - left.count || left.family.localeCompare(right.family));
}

function mcpRisks(servers) {
  const risks = [];
  for (const server of servers) {
    const details = {
      pluginName: server.pluginName ? safe(server.pluginName) : null,
      serverKey: safe(server.serverKey),
      active: server.active,
    };
    const prefix = server.pluginName ? "mcp_" + server.pluginName + "_" + server.serverKey + "_" : "";
    if (prefix.length >= 32) {
      risks.push({
        ...details, type: "long_prefix", severity: "high", prefix: safe(prefix), prefixLength: prefix.length,
      });
    }
    for (const name of server.tools) {
      const fullName = name.startsWith("mcp_") ? name : prefix + name;
      if (fullName.length > 64) {
        risks.push({
          ...details,
          type: "tool_name_too_long",
          severity: "high",
          fullName: safe(fullName),
          fullNameLength: fullName.length,
        });
      }
    }
    if (server.legacyServerUrl) {
      risks.push({ ...details, type: "legacy_serverUrl", severity: "medium" });
    }
  }
  return risks.sort((left, right) => severityOrder[left.severity] - severityOrder[right.severity]);
}

function recommendationsFor(budget, duplicates, risks, heavyMcps, looseClusters) {
  const recommendations = [];
  const add = (severity, code, message) => recommendations.push({ severity, code, message });
  if (budget.evictionRisk !== "low") {
    const severity = budget.evictionRisk === "medium" ? "medium" : "high";
    add(severity, "trim_descriptions", "Disable unused skills or shorten active descriptions to free customization budget.");
  }
  if (risks.some(({ severity }) => severity === "high")) {
    add("high", "shorten_mcp_names", "Shorten flagged plugin, server, or tool names to fit Antigravity's 64-character limit.");
  }
  if (risks.some(({ type }) => type === "legacy_serverUrl")) {
    add("medium", "update_mcp_url", "Migrate flagged servers from the legacy serverUrl key to url.");
  }
  if (duplicates.length) {
    add("medium", "deduplicate_skills", "Consolidate exact skill copies and review divergent skills that share a name.");
  }
  const heaviest = heavyMcps.find(({ active, schemaBytes }) => active && schemaBytes > 0);
  if (heaviest) {
    add("low", "review_mcp_schemas", "Review " + heaviest.serverKey + ", the largest active MCP schema by bytes.");
  }
  if (looseClusters.length) {
    add("low", "pack_loose_skills", "Group related loose skills into packs that can be enabled together.");
  }
  return recommendations.sort((left, right) => severityOrder[left.severity] - severityOrder[right.severity]);
}

export function buildStartupReport({ plugins, skills, servers }) {
  const activeSkills = skills.filter(({ active }) => active);
  const chars = new Map();
  const mcps = new Map();
  for (const { source, descriptionChars } of activeSkills) chars.set(source, (chars.get(source) ?? 0) + descriptionChars);
  for (const { source } of servers) mcps.set(source, (mcps.get(source) ?? 0) + 1);
  const activeDescriptionChars = activeSkills.reduce((sum, skill) => sum + skill.descriptionChars, 0);
  const estimatedCustomizationTokens = Math.ceil(activeDescriptionChars / 4);
  const budgetPct = 100 * estimatedCustomizationTokens / tokenBudget;
  let evictionRisk = "low";
  if (budgetPct > 100) evictionRisk = "evicting";
  else if (budgetPct >= 90) evictionRisk = "high";
  else if (budgetPct >= 70) evictionRisk = "medium";

  const heavyMcps = servers.map((server) => ({
    pluginName: server.pluginName ? safe(server.pluginName) : null,
    serverKey: safe(server.serverKey),
    source: safe(server.source),
    active: server.active,
    toolCount: server.tools.size,
    schemaBytes: server.schemaBytes,
  })).sort((left, right) => right.schemaBytes - left.schemaBytes ||
    right.toolCount - left.toolCount || left.serverKey.localeCompare(right.serverKey));
  const activePlugins = plugins.filter(({ enabled }) => enabled);
  const activeMcps = heavyMcps.filter(({ active }) => active);
  const budget = {
    totalSkills: skills.length,
    activeSkills: activeSkills.length,
    activeDescriptionChars,
    estimatedCustomizationTokens,
    tokenBudget,
    budgetPct,
    evictionRisk,
    activeSubagentCount: activePlugins.reduce((sum, plugin) => sum + plugin.subagentCount, 0),
    activeMcpToolCount: activeMcps.reduce((sum, server) => sum + server.toolCount, 0),
    totalSchemaBytes: activeMcps.reduce((sum, server) => sum + server.schemaBytes, 0),
  };
  const duplicates = duplicateSkills(skills);
  const duplicateSources = new Map(duplicates.map(({ name, instances, exactCopy }) =>
    [name, instances.map(({ source, active }) => ({ source: shareableText(source), active, exactCopy }))]));
  const mcpNameRisks = mcpRisks(servers);
  const looseClusters = looseSkillClusters(skills);
  return {
    budget,
    skills: skills.map((skill) => ({
      name: shareableText(skill.name), source: shareableText(skill.source),
      active: Boolean(skill.active), loose: Boolean(skill.loose),
      estimatedTokens: Math.ceil((skill.descriptionChars || 0) / 4),
      description: skillSummary(skill.description),
      duplicate: duplicateSources.has(shareableText(skill.name)),
      duplicateSources: duplicateSources.get(shareableText(skill.name)) ?? [],
    })).sort((a, b) => b.active - a.active || b.estimatedTokens - a.estimatedTokens || a.name.localeCompare(b.name)),
    plugins: plugins.map(({ directory, name, displayName, description, enabled, skillCount, subagentCount, ruleCount, hookCount }) => ({
      directory: safe(directory), name: safe(name), enabled, skillCount, subagentCount, ruleCount, hookCount,
      displayName: safe(displayName || name), description: safe(description || ""),
      category: categoryFor(directory, name, displayName, description),
      mcpCount: mcps.get("plugin:" + directory) ?? 0,
      estimatedTokens: Math.ceil((chars.get("plugin:" + directory) ?? 0) / 4),
    })),
    duplicates,
    mcpNameRisks,
    heavyMcps,
    looseClusters,
    recommendations: recommendationsFor(budget, duplicates, mcpNameRisks, heavyMcps, looseClusters),
  };
}
