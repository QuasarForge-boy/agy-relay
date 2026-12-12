import { breakTips } from "./copy.js";
import { badge, button, compact, count, escape, exactSeconds, fixed, icon, kb, percent, seconds } from "./elements.js";

const empty = (message) => `<p class="empty">${message}</p>`;
const heading = (title, subtitle) => `<div class="card-heading"><h2>${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ""}</div>`;
const section = (title, contents, subtitle) => `<section class="card">${heading(title, subtitle)}${contents}</section>`;
const legend = (label, color) => `<span class="legend-item"><i class="legend-mark ${color}"></i>${label}</span>`;
const bounded = (ratio) => Math.max(0, Math.min(100, 100 * ratio));
const meter = (ratio, color) => `<div class="meter" aria-hidden="true"><span class="${color}" data-fill="${bounded(ratio)}"></span></div>`;

export function healthBadge(cache, t) {
  const color = { healthy: "green", warn: "gold", critical: "red" }[cache.health];
  return `<span class="badge health ${color}" title="${t.health}"><i></i>${t[cache.health]}<span class="score">${cache.healthScore}/100</span></span>`;
}

function kpi(title, glyph, color, value, hint, visual) {
  return `<article class="card kpi ${color}"><div class="kpi-label">${icon(glyph)}<h2>${title}</h2></div>
    <div class="kpi-value">${value}</div>${visual}<p>${hint}</p></article>`;
}

export function xrayView({ cache }, t, lang) {
  const w = cache.watermarks;
  const ratio = cache.latestContextTokens / w.maxWindow;
  const marks = [w.costTierLine, w.ttftWarnLine, w.compactRiskLine];
  const meterMarkup = `<div class="context-meter" aria-hidden="true">${meter(ratio, "violet")}
    ${marks.map((value, index) => `<i class="meter-tick tick-${index}" data-offset="${bounded(value / w.maxWindow)}"></i>`).join("")}</div>`;
  return `<div class="kpis">
    ${kpi(t.context, "xray", "violet", `${compact(cache.latestContextTokens)} <small>/ ${compact(w.maxWindow)}</small>`, `${t.peak} ${compact(cache.peakContextTokens)} ${t.tokens}`, meterMarkup)}
    ${kpi(t.hitRate, "shield", "green", percent(cache.overallCacheHitRate), t.weighted, meter(cache.overallCacheHitRate, "green"))}
    ${kpi(t.waste, "alert", "red", `${cache.totalWastedTokens ? "−" : ""}${compact(cache.totalWastedTokens)} <small>${t.uncached}</small>`, `${count(cache.coldBreakCount)} ${t.coldBreaks}`, meter(cache.totalWastedTokens / Math.max(1, cache.totalCacheRead + cache.totalUncachedInput), "red"))}
  </div>
  <div class="xray-grid">
    <section class="card chart-card">
      ${heading(t.contextChart, t.chartIntro)}
      <div class="legend">${legend(t.context, "violet")}${legend(t.hitSeries, "green dashed")}${legend(t.coldBreak, "red dot")}</div>
      ${cache.timeline.length ? `<div id="chart" class="chart"><div class="chart-canvas"></div><div class="chart-tooltip" hidden></div></div>
        <div class="chart-foot"><span>${t.steps}</span><div class="legend thresholds">${marks.map((value, index) => legend(compact(value), ["cost dashed", "gold dashed", "red dashed"][index])).join("")}</div></div>` : empty(t.noPlanner)}
    </section>
    ${section(t.coldBreaks, cache.breaks.length ? `<ol class="break-list">${[...cache.breaks].reverse().map((entry) => {
      const tip = breakTips[entry.cause]?.[lang === "zh" ? 1 : 0];
      return `<li><div class="break-step"><span>${t.step} ${entry.prevStepIndex} → ${entry.stepIndex}</span><strong>−${compact(entry.wastedTokens)}</strong></div>
        ${badge(escape(entry.cause), "red reason")}<p>${t.gap} <b>${exactSeconds(entry.gapSeconds)}</b> <span class="divider">·</span> ${t.wasted} <b>${count(entry.wastedTokens)}</b></p>
        ${tip ? `<p class="break-tip">${tip}</p>` : ""}</li>`;
    }).join("")}</ol>` : empty(t.noBreaks), t.breaksIntro)}
  </div>`;
}

function stack(data, denominator, includeBackground) {
  const slices = [[data.modelSec, "violet"], [data.toolSec, "green"]];
  if (includeBackground) slices.push([data.bgWaitSec, "gold"]);
  return `<div class="stack" aria-hidden="true">${slices.map(([value, color]) => `<span class="${color}" data-fill="${bounded(value / (denominator || 1))}"></span>`).join("")}</div>`;
}

function table(headers, rows, fallback) {
  if (!rows.length) return empty(fallback);
  return `<table><thead><tr>${headers.map((header) => `<th scope="col">${header}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((value) => `<td>${value}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

export function latencyView({ latency }, t) {
  const { totals, turns, slowestTools, bloatCulprits } = latency;
  const turnScale = turns.reduce((max, turn) => Math.max(max, turn.activeSec + turn.bgWaitSec), 0);
  const timingLegend = [[t.modelWait, "violet", totals.modelSec], [t.toolExec, "green", totals.toolSec]];
  return `<section class="card latency-card">
    <div class="metric-heading">${heading(t.activeTime)}<div class="metric-value">${seconds(totals.activeSec)}</div></div>
    ${stack(totals, totals.activeSec, false)}
    <div class="legend latency-legend">${timingLegend.map(([label, color, value]) => legend(`${label} <strong>${seconds(value)}</strong>`, color)).join("")}</div>
    <div class="badges">${badge(`${t.bgWait} <b>${seconds(totals.bgWaitSec)}</b>`, "gold")}${badge(`${t.idle} <b>${seconds(totals.userIdleSec)}</b>`)}</div>
  </section>
  <details class="card turn-card" ${turns.length <= 4 ? "open" : ""}>
    <summary>${heading(t.perTurn, t.perTurnIntro)}${badge(count(turns.length))}${icon("chevron")}</summary>
    <div class="turn-list">${turns.length ? turns.map((turn, index) => `<div class="turn-row"><div><strong>${t.turn} ${index + 1}</strong><small> · ${t.step} ${turn.stepIndex}</small></div>
      ${stack(turn, turnScale, true)}<div class="turn-times"><span class="violet" title="${t.modelWait}">${seconds(turn.modelSec)}</span>
      <span class="green" title="${t.toolExec}">${seconds(turn.toolSec)}</span>
      ${turn.bgWaitSec ? `<span class="gold" title="${t.bgWait}">${seconds(turn.bgWaitSec)}</span>` : ""}
      ${turn.userIdleSec ? `<span title="${t.idle}">+${seconds(turn.userIdleSec)}</span>` : ""}</div></div>`).join("") : empty(t.noTurns)}</div>
  </details>
  <div class="split">
    ${section(t.slowTools, table([t.tool, t.calls, t.total, t.average, t.max], slowestTools.map((tool) => [
      `<code>${escape(tool.name)}</code>`, count(tool.count), `<strong>${seconds(tool.totalSec)}</strong>`, seconds(tool.avgSec), seconds(tool.maxSec),
    ]), t.noTools))}
    ${section(t.bloat, table([t.step, t.priorTools, t.growth], bloatCulprits.map((entry) => [
      `${entry.prevStepIndex} → ${entry.stepIndex}`, entry.toolNames.length ? entry.toolNames.map((name) => `<code>${escape(name)}</code>`).join(", ") : t.none,
      `<strong class="gold">+${compact(entry.deltaContext)}</strong>`,
    ]), t.noBloat))}
  </div>`;
}

const select = (name, label, options, value) => `<label class="field"><span>${label}</span><span class="select-wrap"><select name="${name}">${options.map(([key, text]) =>
  `<option value="${key}" ${value === key ? "selected" : ""}>${text}</option>`).join("")}</select>${icon("chevron")}</span></label>`;
const toggle = (name, label, value) => `<label class="toggle"><span>${label}</span><input type="checkbox" name="${name}" ${value ? "checked" : ""}><i aria-hidden="true"></i></label>`;

export function handoffView(state, t, unavailable) {
  const { handoff, handoffOptions: opts, draft, handoffLoading, handoffError } = state;
  const hasDraft = Boolean(draft.trim()) && !handoffLoading;
  const fallback = unavailable ? `<p class="action-hint">${unavailable}</p>` : "";
  return `${handoff ? `<section class="savings">
    <div class="savings-label">${icon("spark")}${t.savings}</div>
    <div class="savings-value">${compact(handoff.beforeTokens)} <span>→</span> <strong>${compact(handoff.afterTokens)}</strong> <small>${t.tokens}</small></div>
    <div class="badges">${badge(`${t.save} ${fixed(handoff.savedPercent)}%`, "green")}${badge(t.zero)}${badge(`${count(handoff.redactionCount)} ${t.redacted}`)}</div>
  </section>` : ""}
  <div class="handoff-grid">
    <section class="card options">
      ${heading(t.options)}
      <div id="handoff-options">
        ${select("maxChars", t.cap, [[8000, "8K"], [14000, "14K"], [20000, "20K"]], opts.maxChars)}
        ${select("lang", t.outputLang, [["en", "EN"], ["zh", "中文"]], opts.lang)}
        ${toggle("includeGit", t.git, opts.includeGit)}${toggle("redactSecrets", t.redact, opts.redactSecrets)}
      </div>
      ${button("regenerate", t.regenerate, "refresh")}
    </section>
    <section class="card editor">
      <div class="editor-heading"><h2><label for="markdown">${t.markdown}</label></h2><span id="char-count" class="editor-meta"></span></div>
      <textarea id="markdown" spellcheck="false" ${handoffLoading ? "readonly" : ""} placeholder="${handoffLoading ? t.generating : ""}"></textarea>
      ${handoffError ? `<p class="error" role="alert">${t.previewFailed} · ${escape(handoffError)}</p>` : ""}
      <div class="actions">
        ${button("launch", t.launch, "handoff", hasDraft ? (unavailable ? 'aria-disabled="true"' : "") : 'disabled', unavailable ? "" : "primary")}
        ${button("copy", t.copy, "copy", hasDraft ? "" : 'disabled', unavailable ? "primary" : "")}
      </div>${fallback}
    </section>
  </div>`;
}

function riskCard(risk, t) {
  let detail;
  if (risk.type === "long_prefix") {
    const left = 64 - risk.prefixLength;
    detail = `${badge(t.prefix, "red")}<code>${escape(risk.prefix)}</code>
      <p><strong>${risk.prefixLength}</strong> ${t.prefixLength} <span class="divider">·</span> <strong>${Math.abs(left)}</strong> ${left < 0 ? t.overLimit : t.remaining}</p>`;
  } else if (risk.type === "tool_name_too_long") {
    detail = `${badge(t.nameRisks, "red")}<code>${escape(risk.fullName)}</code>
      <p><strong>${risk.fullNameLength}</strong> ${t.toolLength} <span class="divider">·</span> <strong>${risk.fullNameLength - 64}</strong> ${t.overLimit}</p>`;
  } else {
    detail = `${badge(t.legacy, "gold")}<p>${t.migrate}</p>`;
  }
  return `<article class="risk-item"><div class="risk-title"><strong>${escape(risk.serverKey)}</strong>${risk.active ? "" : badge(t.disabled)}</div>${detail}</article>`;
}

function riskGroup(title, subtitle, items, fallback, render) {
  return section(title, items.length ? `<div class="risk-list">${items.map(render).join("")}</div>` : empty(fallback), subtitle);
}

export function dietView(audit, t) {
  if (!audit) return `<section class="card">${empty(t.startupEmpty)}</section>`;
  const { budget, mcpNameRisks, duplicates, heavyMcps, looseClusters } = audit;
  const riskColor = { low: "green", medium: "gold", high: "red", evicting: "red" }[budget.evictionRisk];
  const mostSchema = heavyMcps.reduce((max, server) => Math.max(max, server.schemaBytes), 1);
  const mostTools = heavyMcps.reduce((max, server) => Math.max(max, server.toolCount), 1);
  const metrics = [[t.skillCount, `${count(budget.activeSkills)} / ${count(budget.totalSkills)}`],
    [t.mcpTools, count(budget.activeMcpToolCount)], [t.schema, kb(budget.totalSchemaBytes)], [t.subagents, count(budget.activeSubagentCount)]];
  return `<section class="card budget-card">
    <div class="metric-heading">${heading(t.budget)}${badge(`${t.eviction} · ${t[budget.evictionRisk]}`, riskColor)}</div>
    <div class="budget-amount"><strong>${count(budget.estimatedCustomizationTokens)}</strong><span>/ ${count(budget.tokenBudget)} ${t.estimate}</span><b class="${riskColor}">${fixed(budget.budgetPct)}%</b></div>
    <div role="meter" aria-label="${t.budget}" aria-valuemin="0" aria-valuemax="${budget.tokenBudget}" aria-valuenow="${Math.min(budget.estimatedCustomizationTokens, budget.tokenBudget)}" aria-valuetext="${fixed(budget.budgetPct)}%">${meter(budget.budgetPct / 100, riskColor)}</div>
    <div class="budget-metrics">${metrics.map(([label, value]) => `<div><small>${label}</small><strong>${value}</strong></div>`).join("")}</div>
  </section>
  <div class="split diet-grid">
    ${riskGroup(t.nameRisks, t.nameIntro, mcpNameRisks, t.noNameRisks, (risk) => riskCard(risk, t))}
    ${riskGroup(t.duplicate, t.duplicateIntro, duplicates, t.noDuplicates, (item) => `<article class="risk-item">
      <div class="risk-title"><strong>${escape(item.name)}</strong>${badge(item.exactCopy ? t.exact : t.collision, item.exactCopy ? "violet" : "gold")}</div>
      <div class="badges">${item.instances.map(({ source, directory, active }) => badge(`<span title="${escape(directory)}">${escape(source)}${active ? "" : ` · ${t.disabled}`}</span>`)).join("")}</div>
      <p>${item.exactCopy ? t.consolidate : t.compare}</p></article>`)}
    ${riskGroup(t.heaviest, t.heavyIntro, heavyMcps, t.noServers, (server) => `<article class="risk-item">
      <div class="risk-title"><strong>${escape(server.serverKey)}</strong>${server.active ? "" : badge(t.disabled)}</div>
      <div class="risk-bars"><div><span>${t.schema}</span><b>${kb(server.schemaBytes)}</b>${meter(server.schemaBytes / mostSchema, "violet")}</div>
      <div><span>${t.tool}</span><b>${count(server.toolCount)}</b>${meter(server.toolCount / mostTools, "green")}</div></div></article>`)}
    ${riskGroup(t.loose, t.looseIntro, looseClusters, t.noClusters, (cluster) => `<article class="risk-item">
      <div class="risk-title"><strong>${escape(cluster.family)}</strong>${badge(count(cluster.count), "violet")}</div>
      <div class="badges">${cluster.skills.map((skill) => badge(escape(skill))).join("")}</div>
      <p>${t.pack} <code>${escape(cluster.family)}-pack</code></p></article>`)}
  </div>`;
}
