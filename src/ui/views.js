import { scenesView } from "./scenes.js";
import { breakTips } from "./copy.js";
import { badge, button, compact, count, escape, exactSeconds, fixed, icon, kb, percent, sceneGlyph, seconds } from "./elements.js";

const empty = (message) => `<p class="empty">${message}</p>`;
const heading = (title, subtitle) => `<div class="card-heading"><h2>${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ""}</div>`;
const section = (title, contents, subtitle) => `<section class="card">${heading(title, subtitle)}${contents}</section>`;
const legend = (label, color) => `<span class="legend-item"><i class="legend-mark ${color}"></i>${label}</span>`;
const bounded = (ratio) => Math.max(0, Math.min(100, 100 * ratio));
const meter = (ratio, color) => `<div class="meter" aria-hidden="true"><span class="${color}" data-fill="${bounded(ratio)}"></span></div>`;
const sceneTitle = (p, lang) => lang === "zh" && p.nameZh ? p.nameZh : p.name;

function fileActionBadge(action, t) {
  if (action === "edited") return badge(t.fileEdited, "gold");
  if (action === "created") return badge(t.fileCreated, "silver");
  return badge(t.fileRead);
}

function hubSearchResults(state, t, query) {
  const q = query.toLowerCase();
  const presets = (state.presetState?.presets ?? []).filter((p) =>
    `${p.name} ${p.nameZh || ""} ${p.id} ${(p.matchers || []).join(" ")}`.toLowerCase().includes(q)).slice(0, 4);
  const plugins = (state.startupAudit?.plugins ?? []).filter((p) =>
    `${p.displayName} ${p.directory} ${p.description || ""}`.toLowerCase().includes(q)).slice(0, 6);
  const skills = (state.startupAudit?.skills ?? []).filter((s) =>
    `${s.name} ${s.source} ${s.description || ""}`.toLowerCase().includes(q)).slice(0, 6);
  const projects = (state.workspaceHub?.recentProjects ?? []).filter((p) =>
    `${p.label} ${p.note || ""} ${(p.signals || []).join(" ")} ${p.latestSessionTitle || ""}`.toLowerCase().includes(q)).slice(0, 4);
  const files = (state.workspaceHub?.recentFiles ?? []).filter((f) =>
    `${f.name} ${f.displayPath} ${f.workspaceLabel || ""}`.toLowerCase().includes(q)).slice(0, 8);
  const rows = [
    ...presets.map((p) => `<div class="hub-res-row"><div class="hub-row-ico">${sceneGlyph(p.icon, p.id)}</div><div class="hub-row-txt"><strong>${escape(sceneTitle(p, state.lang))}</strong><span>${p.plugins.length} ${t.plugins}</span></div><button type="button" class="pill-btn primary" data-apply="${escape(p.id)}">${t.apply}</button></div>`),
    ...projects.map((p) => `<div class="hub-res-row"><div class="hub-row-ico">${icon("folder")}</div><div class="hub-row-txt"><strong>${escape(p.label)}</strong><span>${p.signals.slice(0, 3).map(escape).join(" · ") || t.hubProjectsSection}</span></div><button type="button" class="pill-btn" data-open-session="${escape(p.latestSessionId)}">${t.hubOpenBtn}</button></div>`),
    ...files.map((f) => `<div class="hub-res-row"><div class="hub-row-ico">${icon("file")}</div><div class="hub-row-txt"><strong>${escape(f.name)}</strong><span>${escape(f.displayPath)}</span></div>${fileActionBadge(f.action, t)}<button type="button" class="pill-btn" data-copy-path="${escape(f.displayPath)}">${t.hubCopyPath}</button></div>`),
    ...plugins.map((p) => `<div class="hub-res-row"><div class="hub-row-ico">${icon("diet")}</div><div class="hub-row-txt"><strong>${escape(p.displayName)}</strong><span>${p.enabled ? t.enabled : t.off} · ≈${count(p.estimatedTokens)} ${t.tokens}</span></div><button type="button" class="pill-btn" data-open-plugin="${escape(p.directory)}">${t.hubOpenBtn}</button></div>`),
    ...skills.map((s) => `<div class="hub-res-row"><div class="hub-row-ico">${icon("spark")}</div><div class="hub-row-txt"><strong>${escape(s.name)}</strong><span>${escape(s.source)} · ≈${count(s.estimatedTokens)} ${t.tokens}</span></div><button type="button" class="pill-btn" data-goto-skills="${escape(s.name)}">${t.hubOpenBtn}</button></div>`),
  ];
  return `<section class="hub-section"><div class="hub-sec-head"><h2>${t.hubSearchResults}</h2><button type="button" class="pill-btn sm" id="clear-hub-search">${t.hubClear}</button></div>
    ${rows.length ? `<div class="hub-list">${rows.join("")}</div>` : `<p class="hub-empty">${t.hubNoMatch}</p>`}</section>`;
}

export function homeView(state, t) {
  const tracking = state.presetState?.trackingEnabled !== false;
  const audit = state.startupAudit;
  const budget = audit?.budget;
  const plugins = audit?.plugins ?? [];
  const enabledPlugins = plugins.filter((p) => p.enabled).length;
  const presets = state.presetState?.presets ?? [];
  const pins = state.presetState?.pinnedPlugins ?? [];
  const activePresetId = state.presetState?.activePresetId;
  const skills = audit?.skills ?? [];
  const dupCount = audit?.duplicates?.length ?? 0;
  const cache = state.analysis?.cache;
  const latency = state.analysis?.latency;
  const hub = state.workspaceHub ?? { trackingPaused: !tracking, recentFiles: [], recentProjects: [] };
  const q = (state.hubQuery ?? "").trim();

  const searchBar = `<div class="hub-search-wrap"><label class="hub-search aurora-focus">${icon("search")}
    <input type="search" id="hub-search" placeholder="${t.hubSearch}" value="${escape(state.hubQuery || "")}" aria-label="${t.hubSearch}">
    ${q ? `<button type="button" class="hub-clear-ico" id="clear-hub-search" aria-label="${t.hubClear}">${icon("close")}</button>` : ""}</label></div>`;

  if (q) return `<div class="hub-page">${searchBar}${hubSearchResults(state, t, q)}</div>`;

  const rec = state.workspaceRec;
  const recPreset = rec?.recommendedPresetId && !rec.alreadyActive
    ? presets.find((p) => p.id === rec.recommendedPresetId) : null;
  const dietSub = budget
    ? `${t.budgetShort} ${fixed(budget.budgetPct)}% · ${enabledPlugins}/${plugins.length} ${t.enabled} · ${presets.length} ${t.scenes}${recPreset ? ` · ${t.recSuggest} ${sceneTitle(recPreset, state.lang)}` : ""}`
    : t.dietIntro;
  const skillsSub = budget
    ? `${count(budget.activeSkills)} / ${count(budget.totalSkills)} ${t.skills} · ${dupCount ? `${dupCount} ${t.duplicate}` : t.noDuplicates}`
    : t.skillsIntro;
  const xraySub = !tracking ? t.trackPausedTitle
    : cache ? `${compact(cache.latestContextTokens)} / ${compact(cache.watermarks.maxWindow)} · ${t.cacheHit} ${percent(cache.overallCacheHitRate)} · ${count(cache.coldBreakCount)} ${t.coldBreaks}`
    : t.noSessions;
  const handoffSub = !tracking ? t.trackPausedTitle
    : latency ? `${t.activeTime} ${seconds(latency.totals.activeSec)} · ${t.zero} · 1200×630 PNG`
    : t.handoffIntro;

  const openList = `<section class="hub-section"><div class="hub-sec-head"><h2>${t.hubOpenSection}</h2></div>
    <div class="hub-list">
      <div class="hub-row"><div class="hub-row-ico">${icon("diet")}</div><div class="hub-row-txt"><strong>${t.hubEntryDiet}</strong><span>${escape(dietSub)}</span></div><button type="button" class="pill-btn" data-tab="diet">${t.hubOpenBtn}</button></div>
      <div class="hub-row"><div class="hub-row-ico">${icon("spark")}</div><div class="hub-row-txt"><strong>${t.hubEntrySkills}</strong><span>${escape(skillsSub)}</span></div><button type="button" class="pill-btn" data-goto-skills="1">${t.hubOpenBtn}</button></div>
      <div class="hub-row"><div class="hub-row-ico">${icon("xray")}</div><div class="hub-row-txt"><strong>${t.hubEntryXray}</strong><span>${escape(xraySub)}</span></div><button type="button" class="pill-btn" data-tab="xray">${t.hubOpenBtn}</button></div>
      <div class="hub-row"><div class="hub-row-ico">${icon("handoff")}</div><div class="hub-row-txt"><strong>${t.hubEntryHandoff}</strong><span>${escape(handoffSub)}</span></div><button type="button" class="pill-btn" data-tab="handoff">${t.hubOpenBtn}</button></div>
    </div></section>`;

  const quickScenes = presets.length ? `<section class="hub-section"><div class="hub-sec-head"><h2>${t.hubScenesSection}</h2>
      <button type="button" class="pill-btn sm" data-tab="diet">${t.templates} →</button></div>
    <div class="hub-scene-grid">${presets.slice(0, 4).map((p) => {
      const id = escape(p.id);
      const active = p.id === activePresetId && plugins.every((pl) => pl.enabled === (pins.includes(pl.directory) || p.plugins.includes(pl.directory)));
      const targetSet = new Set([...p.plugins, ...pins, "agy-relay"]);
      const willOn = plugins.filter((pl) => !pl.enabled && targetSet.has(pl.directory)).length;
      const willOff = plugins.filter((pl) => pl.enabled && !targetSet.has(pl.directory)).length;
      return `<article class="hub-scene-card${active ? " is-active aurora-edge" : ""}">
        <div class="hub-sc-top"><span class="hub-sc-ico">${sceneGlyph(p.icon, p.id)}</span>${active ? badge(t.active, "gold") : ""}</div>
        <div class="hub-sc-name">${escape(sceneTitle(p, state.lang))}</div>
        <div class="hub-sc-meta">${p.plugins.length} ${t.plugins}</div>
        <button type="button" class="pill-btn${active ? " primary" : ""}" data-apply="${id}" title="${escape(`+${willOn} / −${willOff} · ${t.applyTip}`)}">${active ? t.active : t.apply}</button>
      </article>`;
    }).join("")}</div>
    ${state.presetState?.lastSnapshot ? `<div class="hub-undo-bar"><span>${escape(state.presetState.lastSnapshot.presetName || "")}</span><button type="button" class="pill-btn sm" id="undo-preset">↶ ${t.undo}</button></div>` : ""}
  </section>` : "";

  const projectsBlock = !tracking
    ? `<section class="hub-section"><div class="hub-sec-head"><h2>${t.hubProjectsSection}</h2></div>
        <div class="hub-paused-strip"><span>${icon("eyeOff")} ${t.trackPausedHelp}</span><button type="button" class="pill-btn primary sm" id="enable-tracking">${t.enableTracking}</button></div></section>`
    : `<section class="hub-section"><div class="hub-sec-head"><h2>${t.hubProjectsSection}</h2></div>
      ${hub.recentProjects?.length ? `<div class="hub-card-grid">${hub.recentProjects.slice(0, 6).map((proj) => {
        const recP = proj.recommendedPresetId ? presets.find((p) => p.id === proj.recommendedPresetId) : null;
        const pKey = escape(proj.projectKey || proj.id);
        const editing = state.editingProjectNote?.projectKey === proj.projectKey;
        const meta = [...(proj.signals || []).slice(0, 3), `${proj.sessionCount} ${t.hubSessionsCount}`].join(" · ");
        return `<article class="hub-proj-card${proj.pinned ? " is-pinned" : ""}">
          <div class="hub-proj-tools">
            <button type="button" class="hub-proj-act" data-pin-project="${pKey}" aria-pressed="${Boolean(proj.pinned)}" title="${proj.pinned ? t.unpinProject : t.pinProject}" aria-label="${proj.pinned ? t.unpinProject : t.pinProject}">${icon("pin")}</button>
            <button type="button" class="hub-proj-act" data-note-project="${pKey}" aria-pressed="${editing}" title="${t.editNote}" aria-label="${t.editNote}">${icon("edit")}</button>
          </div>
          <button type="button" class="hub-proj-hit" data-open-session="${escape(proj.latestSessionId)}">
            <div class="hub-proj-visual">${icon("folder")}</div>
            <div class="hub-proj-title">${escape(proj.label)}</div>
            <div class="hub-proj-sub">${escape(meta)}</div>
            ${proj.note && !editing ? `<div class="hub-proj-note" title="${escape(proj.note)}">${escape(proj.note)}</div>` : ""}
          </button>
          ${recP && !proj.alreadyActive ? `<button type="button" class="hub-proj-preset" data-apply="${escape(recP.id)}" title="${t.recSwitch}">${sceneGlyph(recP.icon, recP.id)}<span>${escape(sceneTitle(recP, state.lang))}</span></button>` : ""}
          ${editing ? `<form class="hub-note-form" id="proj-note-form">
            <input type="text" id="proj-note-input" maxlength="120" value="${escape(state.editingProjectNote.note || "")}" placeholder="${t.notePlaceholder}" aria-label="${t.editNote}">
            <div class="hub-note-acts">
              <button type="submit" class="pill-btn primary sm">${t.saveNote}</button>
              ${proj.note ? `<button type="button" class="pill-btn sm" id="proj-note-clear">${t.clearNote}</button>` : ""}
              <button type="button" class="pill-btn sm" id="proj-note-cancel">${t.cancel}</button>
            </div>
          </form>` : ""}
        </article>`;
      }).join("")}</div>` : `<p class="hub-empty">${t.hubNoProjects}</p>`}</section>`;

  const rankedFiles = [...(hub.recentFiles ?? [])].sort((a, b) =>
    ((b.action === "edited" ? 2 : b.action === "created" ? 1 : 0) - (a.action === "edited" ? 2 : a.action === "created" ? 1 : 0)));
  const filesBlock = !tracking ? "" : `<section class="hub-section"><div class="hub-sec-head"><h2>${t.hubFilesSection}</h2>
      ${rankedFiles.length ? `<span class="hub-sec-count">${rankedFiles.length}</span>` : ""}</div>
    ${rankedFiles.length ? `<div class="hub-file-list">${rankedFiles.slice(0, 10).map((f) => `<div class="hub-file-row">
      <div class="hub-file-ico">${icon("file")}</div>
      <button type="button" class="hub-file-main" data-copy-path="${escape(f.displayPath)}" title="${t.hubCopyPath}">
        <strong>${escape(f.name)}</strong><span>${escape(f.displayPath)}${f.workspaceLabel ? ` · ${escape(f.workspaceLabel)}` : ""}</span>
      </button>
      <div class="hub-file-meta">${fileActionBadge(f.action, t)}<span class="hub-touches">×${f.touches}</span>
        <button type="button" class="hub-ico-act" data-copy-path="${escape(f.displayPath)}" title="${t.hubCopyPath}" aria-label="${t.hubCopyPath}">${icon("copy")}</button>
        ${f.conversationId ? `<button type="button" class="hub-ico-act" data-open-session="${escape(f.conversationId)}" title="${t.digestInspect}" aria-label="${t.digestInspect}">${icon("xray")}</button>` : ""}
      </div></div>`).join("")}</div>` : `<p class="hub-empty">${t.hubNoFiles}</p>`}</section>`;

  return `<div class="hub-page">${searchBar}${openList}${quickScenes}${projectsBlock}${filesBlock}</div>`;
}

function skillsInventoryView(state, t) {
  const all = state.startupAudit?.skills ?? [];
  if (!all.length) return "";
  const filter = state.skillFilter ?? "all";
  const query = (state.skillQuery ?? "").trim().toLowerCase();
  const activeCount = all.filter((s) => s.active).length;
  const looseCount = all.filter((s) => s.loose).length;
  const dupCount = all.filter((s) => s.duplicate).length;
  const filtered = all.filter((s) => {
    if (filter === "active" && !s.active) return false;
    if (filter === "loose" && !s.loose) return false;
    if (filter === "dup" && !s.duplicate) return false;
    if (query && !`${s.name} ${s.source} ${s.description || ""}`.toLowerCase().includes(query)) return false;
    return true;
  });
  const showAll = state.skillsExpanded === true || Boolean(query);
  const visible = showAll ? filtered : filtered.slice(0, 24);
  const chip = (key, label, num) => `<button type="button" class="chip" data-sfilter="${key}" aria-pressed="${filter === key}">${label}<em>${num}</em></button>`;
  return `<section id="skills-panel" class="skills-panel">
    <div class="block-title"><h2>${t.skillsTitle}</h2>${badge(`${activeCount} / ${all.length} ${t.skillFilterActive}`, "silver")}</div>
    <div class="plugin-toolbar">
      <div class="plugin-search-row">
        <label class="search-wrap">${icon("search")}<input type="search" id="skill-search" placeholder="${t.skillSearch}" value="${escape(state.skillQuery || "")}" aria-label="${t.skillSearch}"></label>
      </div>
      <div class="chip-bar" role="group">
        ${chip("all", t.skillFilterAll, all.length)}
        ${chip("active", t.skillFilterActive, activeCount)}
        ${looseCount ? chip("loose", t.skillFilterLoose, looseCount) : ""}
        ${dupCount ? chip("dup", t.skillFilterDup, dupCount) : ""}
      </div>
    </div>
    ${visible.length ? `<div class="skill-grid">${visible.map((s) => {
      const sKey = `${s.source}::${s.name}`;
      const open = Boolean(state.expandedSkills?.has(sKey));
      const dups = s.duplicateSources ?? [];
      return `<article class="skill-row${s.active ? " is-on" : ""}${open ? " is-open" : ""}">
        <button type="button" class="skill-trigger" data-expand-skill="${escape(sKey)}" aria-expanded="${open}">
          <div class="skill-main"><i class="cat-dot${s.active ? " on" : ""}"></i><strong title="${escape(s.name)}">${escape(s.name)}</strong><code>${escape(s.source)}</code></div>
          <div class="skill-meta">${s.duplicate ? badge(t.skillFilterDup, "red") : ""}${s.loose ? badge(t.skillFilterLoose) : ""}${badge(`≈${count(s.estimatedTokens)} ${t.tokens}`, s.active ? "gold" : "neutral")}<span class="skill-chev">${icon("chevron")}</span></div>
        </button>
        ${open ? `<div class="skill-detail">
          <p class="skill-desc">${escape(s.description || t.skillNoDesc)}</p>
          ${dups.length > 1 ? `<div class="skill-dups"><span class="skill-dup-lbl">${t.skillDupSources}:</span>${dups.map((d) =>
            badge(`${escape(d.source)} · ${d.active ? t.skillFilterActive : t.off} · ${d.exactCopy ? t.skillExactCopy : t.skillDivergent}`, d.exactCopy ? "silver" : "red")).join("")}</div>` : ""}
        </div>` : ""}
      </article>`;
    }).join("")}</div>` : empty(t.noMatchSkills)}
    ${!query && filtered.length > 24 ? `<div class="skill-more-bar"><button type="button" class="pill-btn sm" id="toggle-skills-more">${showAll ? t.skillLess : `${t.skillMore} (${filtered.length})`}</button></div>` : ""}
  </section>`;
}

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
  ${skillsInventoryView(state, t)}
  <div class="block-title"><h2>${t.diagnostics}</h2></div>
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
