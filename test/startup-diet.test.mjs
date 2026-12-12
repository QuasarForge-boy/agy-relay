import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { auditStartup } from "../src/core/startup-diet.mjs";
import { put, putJson, tempWorkspace } from "./fixtures.mjs";

function skill(root, name, description, body = "Skill body.") {
  return put(path.join(root, name, "SKILL.md"), [
    "---", "name: " + name, "description: " + description, "---", "", body,
  ].join("\n"));
}

test("audits the 20K budget, plugin precedence, duplicates, and loose clusters", (t) => {
  const { paths } = tempWorkspace(t);
  const { agyDir, configDir, agentsDir } = paths;
  const pluginsDir = path.join(configDir, "plugins");
  const config = putJson(path.join(configDir, "config.json"), {
    authentication: { token: "fixture-value-for-private-config" },
    plugins: {
      "forced-on": { enabled: true, env: { SECRET: "fixture-plugin-secret" } },
      "forced-off": { enabled: false },
      "manifest-off": { enabled: "true" },
    },
  });
  const original = readFileSync(config, "utf8");
  for (const [directory, manifest, description] of [
    ["forced-on", { name: "workspace-inspection-suite", disabled: true }, "x".repeat(80000)],
    ["forced-off", { disabled: false }, "ignored"],
    ["manifest-off", { disabled: true }, "off"],
    ["defaults-on", {}, "base"],
  ]) {
    const plugin = path.join(pluginsDir, directory);
    putJson(path.join(plugin, "plugin.json"), manifest);
    skill(path.join(plugin, "skills"), directory + "-skill", description);
    put(path.join(plugin, "agents", "helper.md"), "An agent.");
    put(path.join(plugin, "rules", "style.md"), "A rule.");
    putJson(path.join(plugin, "hooks.json"), { hooks: { sessionStart: [{ command: "example" }] } });
  }
  skill(path.join(configDir, "skills"), "arkcli-build", "Build flags.");
  skill(path.join(agentsDir, "skills"), "arkcli-build", "Build flags.");
  skill(path.join(agentsDir, "skills"), "arkcli-test", "Tests");
  skill(path.join(agyDir, "skills"), "arkcli-test", "Tests on device");
  skill(path.join(agyDir, "builtin", "skills"), "markdown", "Built-in");

  const audit = auditStartup({ paths });
  assert.equal(audit.budget.totalSkills, 9);
  assert.equal(audit.budget.activeSkills, 7);
  assert.equal(audit.budget.activeDescriptionChars, 80056);
  assert.equal(audit.budget.estimatedCustomizationTokens, 20014);
  assert.equal(audit.budget.tokenBudget, 20000);
  assert.equal(audit.budget.budgetPct, 100 * 20014 / 20000);
  assert.equal(audit.budget.evictionRisk, "evicting");
  assert.equal(audit.budget.activeSubagentCount, 2);
  assert.deepEqual(Object.fromEntries(audit.plugins.map(({ directory, enabled }) => [directory, enabled])), {
    "defaults-on": true, "forced-off": false, "forced-on": true, "manifest-off": false,
  });
  assert.equal(audit.plugins.find(({ directory }) => directory === "forced-on").ruleCount, 1);
  assert.equal(audit.plugins.find(({ directory }) => directory === "forced-on").hookCount, 1);
  const [exact, divergent] = audit.duplicates;
  assert.equal(exact.name, "arkcli-build");
  assert.equal(exact.exactCopy, true);
  assert.match(exact.instances[0].hash, /^[a-f0-9]{64}$/);
  assert.equal(exact.instances[0].hash, exact.instances[1].hash);
  assert.equal(divergent.name, "arkcli-test");
  assert.equal(divergent.exactCopy, false);
  assert.notEqual(divergent.instances[0].hash, divergent.instances[1].hash);
  assert.deepEqual(audit.looseClusters[0], {
    family: "arkcli", count: 2, skills: ["arkcli-build", "arkcli-test"],
    suggestion: "Package related skills in the arkcli-pack plugin.",
  });
  assert.equal(audit.recommendations[0].severity, "high");
  assert.equal(readFileSync(config, "utf8"), original);
  assert.doesNotMatch(JSON.stringify(audit), /fixture-value-for-private-config|fixture-plugin-secret/);
});

test("flags long MCP prefixes, >64-char actual names, and legacy URL keys", (t) => {
  const { paths } = tempWorkspace(t);
  const { agyDir, configDir } = paths;
  const pluginName = "workspace-inspection-suite";
  const serverKey = "generated-schema-server";
  const plugin = path.join(configDir, "plugins", "workspace-tools");
  const prefix = "mcp_" + pluginName + "_" + serverKey + "_";
  putJson(path.join(plugin, "plugin.json"), { name: pluginName });
  putJson(path.join(plugin, "mcp_config.json"), {
    mcpServers: {
      [serverKey]: { serverUrl: "http://localhost/fixture", headers: { Authorization: "fixture-authorization" } },
      inactive: { disabled: true },
    },
  });
  putJson(path.join(configDir, "mcp_config.json"), { mcpServers: { docs: { command: "example" } } });
  const exactName = "x".repeat(64 - prefix.length);
  const longName = exactName + "x";
  const schemaDir = path.join(agyDir, "mcp", prefix.slice(0, -1));
  const schema = { tools: [
    { name: exactName, inputSchema: { type: "object" } },
    { name: prefix + longName, inputSchema: { type: "object" } },
  ] };
  const globalTool = { name: "read_page", inputSchema: { type: "object" } };
  putJson(path.join(schemaDir, "tools.json"), schema);
  putJson(path.join(agyDir, "mcp", "docs", "read_page.json"), globalTool);
  putJson(path.join(agyDir, "mcp", "inactive", "hidden.json"), { name: "hidden" });
  const audit = auditStartup({ paths });
  assert.equal(audit.budget.activeMcpToolCount, 3);
  assert.equal(audit.budget.totalSchemaBytes, Buffer.byteLength(JSON.stringify(schema)) +
    Buffer.byteLength(JSON.stringify(globalTool)));
  assert.deepEqual(audit.heavyMcps.map(({ serverKey }) => serverKey), [serverKey, "docs", "inactive"]);
  assert.equal(audit.heavyMcps[2].active, false);
  const risks = Object.fromEntries(audit.mcpNameRisks.filter((risk) => risk.serverKey === serverKey)
    .map((risk) => [risk.type, risk]));
  assert.equal(risks.long_prefix.severity, "high");
  assert.equal(risks.long_prefix.prefixLength, prefix.length);
  assert.equal(risks.tool_name_too_long.fullNameLength, 65);
  assert.equal(risks.tool_name_too_long.fullName, prefix + longName);
  assert.equal(audit.mcpNameRisks.filter(({ type }) => type === "tool_name_too_long").length, 1);
  assert.equal(risks.legacy_serverUrl.severity, "medium");
  assert.doesNotMatch(JSON.stringify(audit), /fixture-authorization|localhost/);
});
