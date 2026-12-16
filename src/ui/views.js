import { scenesView } from "./scenes.js";
import { breakTips } from "./copy.js";
import { badge, button, compact, count, escape, exactSeconds, fixed, icon, kb, percent, seconds } from "./elements.js";

const empty = (message) => `<p class="empty">${message}</p>`;
const heading = (title, subtitle) => `<div class="card-heading"><h2>${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ""}</div>`;
const section = (title, contents, subtitle) => `<section class="card">${heading(title, subtitle)}${contents}</section>`;
const legend = (label, color) => `<span class="legend-item"><i class="legend-mark ${color}"></i>${label}</span>`;
const bounded = (ratio) => Math.max(0, Math.min(100, 100 * ratio));
const meter = (ratio, color) => `<div class="meter" aria-hidden="true"><span class="${color}" data-fill="${bounded(ratio)}"></span></div>`;

export function healthBadge(cache, t) {
  const color = { healthy: "silver", warn: "gold", critical: "red" }[cache.health];
  return `<span class="badge health ${color}" title="${t.health}"><i></i>${t[cache.health]}<span class="score">${cache.healthScore}/100</span></span>`;
}

export function pausedTrackingView(t) {
  return `<section class="card status-card paused-card aurora-edge">
    <span class="paused-icon">${icon("eyeOff")}</span>
    <h2>${t.trackPausedTitle}</h2>
    <p class="paused-copy">${t.trackPausedHelp}</p>
    <div class="actions">
      <button type="button" class="button primary" id="enable-tracking">${icon("eye")}<span>${t.enableTracking}</span></button>
      <button type="button" class="button" id="goto-diet">${icon("diet")}<span>${t.openPresets}</span></button>
    </div>
  </section>`;
}

function sparkline(values) {
  if (!values.length) return "";
  const max = values.reduce((a, b) => Math.max(a, b), 1);
  const points = values.map((v, i) => (100 * i / (values.length - 1 || 1)).toFixed(2) + "," + (25 - 22 * v / max).toFixed(2)).join(" ");
  return `<svg class="sparkline" aria-hidden="true" viewBox="0 0 100 28" preserveAspectRatio="none">
    <polygon points="0,28 ${points} 100,28" fill="currentColor" opacity=".11"/>
    <polyline points="${points}" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/></svg>`;
}

function kpi(title, glyph, color, value, hint, visual, series) {
  return `<article class="card kpi ${color}"><div class="kpi-label">${icon(glyph)}<h2>${title}</h2>${sparkline(series)}</div>
    <div class="kpi-value">${value}</div>${visual}<p>${hint}</p></article>`;
}

export function xrayView({ cache }, t, lang) {
  const w = cache.watermarks;
  const ratio = cache.latestContextTokens / w.maxWindow;
  const waste = new Map(cache.breaks.map((entry) => [entry.stepIndex, entry.wastedTokens]));
  const marks = [w.costTierLine, w.ttftWarnLine, w.compactRiskLine];
  const meterMarkup = `<div class="context-meter" aria-hidden="true">${meter(ratio, "gold")}
    ${marks.map((value, index) => `<i class="meter-tick tick-${index}" data-offset="${bounded(value / w.maxWindow)}"></i>`).join("")}</div>`;
  const wasteTone = cache.coldBreakCount ? "red" : "silver";
  return `<div class="kpis">
    ${kpi(t.context, "xray", "gold", `${compact(cache.latestContextTokens)} <small>/ ${compact(w.maxWindow)}</small>`, `${t.peak} ${compact(cache.peakContextTokens)} ${t.tokens}`, meterMarkup, cache.timeline.map((p) => p.totalContext))}
    ${kpi(t.hitRate, "shield", "silver", percent(cache.overallCacheHitRate), t.weighted, meter(cache.overallCacheHitRate, "silver"), cache.timeline.map((p) => p.cacheHitRate))}
    ${kpi(t.waste, "alert", wasteTone, `${cache.totalWastedTokens ? "−" : ""}${compact(cache.totalWastedTokens)} <small>${t.uncached}</small>`, `${count(cache.coldBreakCount)} ${t.coldBreaks}`, meter(cache.totalWastedTokens / Math.max(1, cache.totalCacheRead + cache.totalUncachedInput), wasteTone), cache.timeline.map((p) => waste.get(p.stepIndex) ?? 0))}
  </div>
  <div class="xray-grid">
    <section class="card chart-card">
      ${heading(t.contextChart, t.chartIntro)}
      <div class="legend">${legend(t.context, "gold")}${legend(t.hitSeries, "silver dashed")}${legend(t.coldBreak, "red dot")}</div>
      ${cache.timeline.length ? `<div id="chart" class="chart"><div class="chart-canvas"></div><div class="ruler" aria-hidden="true"></div><div class="chart-tooltip" hidden></div></div>
        <div class="chart-foot"><span>${t.steps}</span><div class="legend thresholds">${marks.map((value, index) => legend(compact(value), ["silver dashed", "gold dashed", "red dashed"][index])).join("")}</div></div>` : empty(t.noPlanner)}
    </section>
    ${section(t.coldBreaks, cache.breaks.length ? `<ol class="break-list">${[...cache.breaks].reverse().map((entry) => {
      const tip = breakTips[entry.cause]?.[lang === "zh" ? 1 : 0];
      return `<li><div class="break-step"><span>${t.step} ${entry.prevStepIndex} → ${entry.stepIndex}</span><strong>−${compact(entry.wastedTokens)}</strong></div>
        ${badge(escape(entry.cause), "red reason")}<p>${t.gap} <b>${exactSeconds(entry.gapSeconds)}</b> <span class="divider">·</span> ${t.wasted} <b>${count(entry.wastedTokens)}</b></p>
        ${tip ? `<p class="break-tip">${tip}</p>` : ""}</li>`;
    }).join("")}</ol>` : empty(t.noBreaks), t.breaksIntro)}
  </div>`;
}

function stack(data, denominator) {
  const slices = [[data.modelSec, "gold"], [data.toolSec, "silver"], [data.bgWaitSec, "muted"]];
  return `<div class="stack" aria-hidden="true">${slices.map(([value, color]) => `<span class="${color}" data-fill="${bounded(value / (denominator || 1))}"></span>`).join("")}</div>`;
}

function table(headers, rows, fallback) {
  if (!rows.length) return empty(fallback);
  return `<div class="tbl-scroll"><table><thead><tr>${headers.map((header) => `<th scope="col">${header}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((value) => `<td>${value}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

export function latencyView({ latency }, t) {
  const { totals, turns, slowestTools, bloatCulprits } = latency;
  const turnScale = turns.reduce((max, turn) => Math.max(max, turn.activeSec + turn.bgWaitSec), 0);
  const total = totals.activeSec + totals.bgWaitSec;
  const timingLegend = [[t.modelWait, "gold", totals.modelSec], [t.toolExec, "silver", totals.toolSec], [t.bgWait, "muted", totals.bgWaitSec]];
  const tool = slowestTools[0], peak = bloatCulprits[0];
  const metrics = [
    [t.modelWait, "clock", "gold", seconds(totals.modelSec), t.modelCaption],
    [t.toolExec, "tools", "silver", seconds(totals.toolSec), t.toolCaption],
    [t.bgWait, "wait", "muted", seconds(totals.bgWaitSec), t.bgCaption],
    [t.avgTurn, "relay", "silver", turns.length ? seconds(totals.activeSec / turns.length) : "—", t.avgCaption],
    [t.slowest, "latency", tool ? "gold" : "muted", tool ? seconds(tool.totalSec) : "—", escape(tool?.name || t.none)],
    [t.peakGrowth, "growth", peak ? "gold" : "muted", peak ? "+" + compact(peak.deltaContext) : "—", peak ? t.step + " " + peak.stepIndex : t.none],
  ];
  return `<section class="card latency-card">
    <div class="metric-heading">${heading(t.breakdown, t.elapsed)}<div class="metric-value">${seconds(total)}</div></div>
    ${stack(totals, total)}
    <div class="legend latency-legend">${timingLegend.map(([label, color, value]) => legend(`${label} <strong>${seconds(value)}</strong> · ${percent(value / (total || 1))}`, color)).join("")}
      ${badge(`${t.idle} ${seconds(totals.userIdleSec)}`)}</div>
  </section>
  <div class="metrics">${metrics.map(([label, glyph, color, value, caption]) =>
    `<article class="card metric ${color}">${icon(glyph)}<div><h3>${label}</h3><small>${caption}</small></div><code>${value}</code></article>`).join("")}</div>
  <details class="card turn-card" open>
    <summary>${heading(t.perTurn, t.perTurnIntro)}${badge(count(turns.length))}${icon("chevron")}</summary>
    ${table([t.turn, t.step, t.breakdown, t.modelWait, t.toolExec, t.bgWait, t.idleTime], turns.map((turn, i) =>
      [i + 1, turn.stepIndex, stack(turn, turnScale), seconds(turn.modelSec), seconds(turn.toolSec),
        seconds(turn.bgWaitSec), seconds(turn.userIdleSec)]), t.noTurns)}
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
  const { handoff, handoffOptions: opts, draft, handoffLoading, handoffError, relayBanner } = state;
  const hasDraft = Boolean(draft.trim()) && !handoffLoading;
  const fallback = unavailable ? `<p class="action-hint">${unavailable}</p>` : "";
  const banner = relayBanner ? `<div class="rec-banner relay-ready aurora-edge" role="status">
    <div class="rec-copy">${icon("relay")}<span><strong>${escape(relayBanner)}</strong> · ${t.relayDone}</span></div>
    <button type="button" class="button icon-button" id="dismiss-relay" title="${t.dismiss}" aria-label="${t.dismiss}">${icon("close")}</button>
  </div>` : "";
  return `${banner}${handoff ? `<section class="savings aurora-edge">
    <div class="savings-label">${icon("spark")}${t.savings}</div>
    <div class="savings-value">${compact(handoff.beforeTokens)} <span>→</span> <strong>${compact(handoff.afterTokens)}</strong> <small>${t.tokens}</small></div>
    <div class="badges">${badge(`${t.save} ${fixed(handoff.savedPercent)}%`, "gold")}${badge(t.zero)}${badge(`${count(handoff.redactionCount)} ${t.redacted}`)}</div>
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

export function dietView(state, t) {
  const audit = state.startupAudit;
  if (!audit) return `<section class="card">${empty(t.startupEmpty)}</section>`;
  const { budget, mcpNameRisks, duplicates, heavyMcps, looseClusters } = audit;
  const riskColor = { low: "silver", medium: "gold", high: "red", evicting: "red" }[budget.evictionRisk];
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
  ${scenesView(state, t)}
  <div class="split diet-grid">
    ${riskGroup(t.nameRisks, t.nameIntro, mcpNameRisks, t.noNameRisks, (risk) => riskCard(risk, t))}
    ${riskGroup(t.duplicate, t.duplicateIntro, duplicates, t.noDuplicates, (item) => `<article class="risk-item">
      <div class="risk-title"><strong>${escape(item.name)}</strong>${badge(item.exactCopy ? t.exact : t.collision, item.exactCopy ? "silver" : "gold")}</div>
      <div class="badges">${item.instances.map(({ source, directory, active }) => badge(`<span title="${escape(directory)}">${escape(source)}${active ? "" : ` · ${t.disabled}`}</span>`)).join("")}</div>
      <p>${item.exactCopy ? t.consolidate : t.compare}</p></article>`)}
    ${riskGroup(t.heaviest, t.heavyIntro, heavyMcps, t.noServers, (server) => `<article class="risk-item">
      <div class="risk-title"><strong>${escape(server.serverKey)}</strong>${server.active ? "" : badge(t.disabled)}</div>
      <div class="risk-bars"><div><span>${t.schema}</span><b>${kb(server.schemaBytes)}</b>${meter(server.schemaBytes / mostSchema, "gold")}</div>
      <div><span>${t.tool}</span><b>${count(server.toolCount)}</b>${meter(server.toolCount / mostTools, "silver")}</div></div></article>`)}
    ${riskGroup(t.loose, t.looseIntro, looseClusters, t.noClusters, (cluster) => `<article class="risk-item">
      <div class="risk-title"><strong>${escape(cluster.family)}</strong>${badge(count(cluster.count), "silver")}</div>
      <div class="badges">${cluster.skills.map((skill) => badge(escape(skill))).join("")}</div>
      <p>${t.pack} <code>${escape(cluster.family)}-pack</code></p></article>`)}
  </div>`;
}
