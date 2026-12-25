import "./csp.js";
import { App, applyDocumentTheme, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";
import { digestMarkdown, digestView, exportShareCardPng } from "./digest.js";
import { presetDraft, recBanner } from "./scenes.js";
import { emptyState } from "../core/preset-model.mjs";
import { getDemoBundle, demoRpc } from "../core/demo-data.mjs";
import { mountChart } from "./chart.js";
import { copy } from "./copy.js";
import { button, compact, count, escape, icon, percent, seconds } from "./elements.js";
import { dietView, handoffView, healthBadge, homeView, latencyView, pausedTrackingView, xrayView } from "./views.js";

const query = new URLSearchParams(window.location.search);
const demo = window.__AGY_RELAY_DEFAULT_DEMO__ === true || query.get("demo") === "1" || window.parent === window;
const knownLang = (lang) => Object.hasOwn(copy, lang);
const tabs = ["home", "diet", "xray", "latency", "handoff", "digest"];
const sessionTabs = new Set(["xray", "latency", "handoff"]);
const root = document.documentElement;
const byId = (id) => document.getElementById(id);
const queryLang = query.get("lang");
const queryTab = query.get("tab");
const lang = knownLang(queryLang) ? queryLang : /^zh(?:-|$)/i.test(navigator.language) ? "zh" : "en";
const state = {
  presetState: null, draftPreset: null, pending: "", confirmDelete: null, feedback: null,
  catalog: null, catalogOpen: null, relayBanner: "",
  workspaceRec: null, workspaceHub: null, dismissedRec: "", importOpen: false, importDraft: "",
  hubQuery: "", skillFilter: "all", skillQuery: "", skillsExpanded: false, expandedSkills: new Set(),
  editingProjectNote: null,
  pluginFilter: "all", pluginQuery: "", pluginGrouped: true, pluginShowDesc: false, expandedPlugins: new Set(),
  live: false, liveCursor: null, dismissedAlert: "",
  digest: null, digestDays: 7, digestLoading: false,
  lang, tab: tabs.includes(queryTab) ? queryTab : "home", sessions: [], sessionId: "", analysis: null, startupAudit: null,
  loading: !demo, error: "", handoff: null, draft: "", handoffLoading: false, handoffError: "", launching: false,
  handoffOptions: { maxChars: 14000, includeGit: true, redactSecrets: true, lang },
};

let app;
let connected = false;
let snapshotReceived = false;
let reloadDiet = false;
let toolInput;
let userLang = false;
let userTab = false;
let outputLang = false;
let loadRevision = 0;
let handoffRevision = 0;
let digestRevision = 0;
let chartCleanup;
let toastTimer;
let liveTimer;
let polling = false;

const tr = () => copy[state.lang];
const isTracking = () => state.presetState?.trackingEnabled !== false;
const isIgnored = (id) => Boolean(id && state.presetState?.ignoredSessions?.includes(id));
const canLaunch = () => !demo && Boolean(app?.getHostCapabilities()?.message);
const launchHint = () => demo ? tr().launchDemo : canLaunch() ? "" : tr().launchGlobal;

function notify(message) {
  const toast = byId("toast");
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("visible");
  toastTimer = setTimeout(() => {
    toast.classList.remove("visible");
    toast.textContent = "";
  }, 4400);
}

function setLanguage(next) {
  if (!knownLang(next) || state.lang === next) return;
  state.lang = next;
  if (!outputLang && (!state.handoff || state.draft === state.handoff.markdown)) state.handoffOptions.lang = next;
}

function topBrand() {
  return `<button type="button" class="brand-btn" data-tab="home" title="AGY Relay"><span class="brand-mark">${icon("relay")}</span><span class="brand-name">AGY Relay</span></button>`;
}

function topActions(t) {
  const tracking = isTracking();
  return `<button type="button" class="top-ico-btn${tracking ? " on" : ""}" id="tracking-toggle" aria-pressed="${tracking}" title="${tracking ? t.trackOn : t.trackOff}" aria-label="${t.track}" ${state.pending ? "disabled" : ""}>${icon(tracking ? "eye" : "eyeOff")}</button>
    <button type="button" class="top-ico-btn" id="refresh" title="${t.refresh}" aria-label="${t.refresh}" ${state.loading || state.pending ? "disabled" : ""}>${icon("refresh")}</button>
    <div class="languages" role="group" aria-label="${t.language}">
      <button type="button" id="lang-en" data-lang="en" lang="en" aria-pressed="${state.lang === "en"}">EN</button>
      <button type="button" id="lang-zh" data-lang="zh" lang="zh-CN" aria-pressed="${state.lang === "zh"}">中文</button>
    </div>
    ${demo ? `<button type="button" id="theme" class="top-ico-btn" aria-label="${t.theme}" title="${t.theme}">${icon(root.dataset.theme === "dark" ? "sun" : "moon")}</button>` : ""}`;
}

function sessionSubbar(t) {
  const tracking = isTracking();
  const sessions = !tracking ? [] : state.sessions.some(({ conversationId }) => conversationId === state.sessionId) || !state.analysis
    ? state.sessions : [state.analysis.session, ...state.sessions];
  const index = sessions.findIndex((s) => s.conversationId === state.sessionId);
  const id = state.sessionId;
  const shortId = id.length > 16 ? id.slice(0, 8) + "…" + id.slice(-5) : id;
  const ignored = isIgnored(id);
  const { cache } = state.analysis ?? {};
  return `<div class="sub-left">
      <div class="cmd-bar aurora-focus">
        <label class="session-field" for="session"><span>${t.session}</span>
          <span class="select-wrap"><select id="session" ${tracking && sessions.length ? "" : "disabled"}>
            ${!tracking ? `<option>${t.trackPausedTitle}</option>` : sessions.length ? sessions.map((session) => {
              const sid = session.conversationId;
              const label = demo ? (sid === "demo-heavy" ? t.heavy : t.lean) : session.title || sid;
              return `<option value="${escape(sid)}" ${state.sessionId === sid ? "selected" : ""}>${escape(label)}</option>`;
            }).join("") : `<option>${state.loading ? t.loading : t.noSessions}</option>`}
          </select>${icon("chevron")}</span></label>
        <button type="button" class="button icon-button" id="prev-session" title="${t.previous}" aria-label="${t.previous}" ${!tracking || index <= 0 ? "disabled" : ""}>↑</button>
        <button type="button" class="button icon-button" id="next-session" title="${t.next}" aria-label="${t.next}" ${!tracking || index < 0 || index >= sessions.length - 1 ? "disabled" : ""}>↓</button>
        <button type="button" class="button live-btn" id="live-toggle" aria-pressed="${state.live}" title="${state.live ? t.liveOn : t.liveOff}" ${tracking && id ? "" : "disabled"}><i></i><span>${t.live}</span></button>
      </div>
    </div>
    <div class="sub-right">
      ${id ? `<button type="button" id="copy-id" title="${escape(id)}" aria-label="${t.copyId}"><code>${escape(shortId)}</code>${icon("copy")}</button>
        <button type="button" id="toggle-ignore-session" class="bc-action${ignored ? " is-ignored" : ""}" aria-pressed="${ignored}" title="${ignored ? t.unignoreSession : t.ignoreSession}">${icon(ignored ? "eye" : "eyeOff")}<span>${ignored ? t.unignoreSession : t.ignoreSession}</span></button>` : ""}
      ${cache ? healthBadge(cache, t) : ""}
    </div>`;
}

function statusBar(t) {
  const b = state.startupAudit?.budget;
  const budgetTxt = b ? `${t.budgetShort} ${b.budgetPct.toFixed(1)}% (${b.activeSkills}/${b.totalSkills})` : "";
  const cls = b && b.budgetPct >= 70 ? "sb-warn" : "";
  const calm = root.dataset.fx === "calm";
  return `<div class="sb-seg">
      <span class="sb-item">${icon("shield")}<span>${demo ? t.offline : t.localFooter}</span></span>
      ${budgetTxt ? `<span class="sb-item ${cls}">${budgetTxt}</span>` : ""}
    </div>
    <div class="sb-seg">
      <button type="button" id="fx-toggle" class="sb-btn" aria-pressed="${!calm}">${icon("spark")}<span>${calm ? t.glowOff : t.glowOn}</span></button>
      <span class="sb-item sb-hide">${!isTracking() ? "PLUGIN ONLY" : state.live ? "LIVE · 5s" : "READY"}</span>
      <span class="sb-item">AGY Relay v1.7.0</span>
    </div>`;
}

function alertBanner(t) {
  if (!isTracking()) return "";
  const alert = state.analysis?.alert;
  if (!alert || alert.level === "none" || state.tab === "handoff") return "";
  const key = `${state.sessionId}:${alert.code}:${alert.latestBreak?.stepIndex ?? ""}`;
  if (state.dismissedAlert === key) return "";
  const critical = alert.level === "critical";
  const label = alert.code === "near_compaction_400k" ? `${t.alertCritical} (${compact(alert.latestContextTokens)})`
    : alert.code === "soft_260k" ? `${t.alertSoft} (${compact(alert.latestContextTokens)})`
    : `${t.alertBreak} (${alert.latestBreak?.cause || ""} · −${compact(alert.latestBreak?.wastedTokens || 0)})`;
  return `<div class="alert-banner aurora-edge ${critical ? "red" : "gold"}" role="status">
    <div class="rec-copy">${icon("alert")}<span><strong>${escape(label)}</strong></span></div>
    <div class="rec-actions">
      <button type="button" class="button primary" id="alert-handoff">${icon("handoff")}<span>${t.alertAction}</span></button>
      <button type="button" class="button icon-button" id="dismiss-alert" data-alert-key="${escape(key)}" title="${t.dismiss}" aria-label="${t.dismiss}">${icon("close")}</button>
    </div>
  </div>`;
}

function updateDraftControls() {
  const t = tr();
  const edited = state.handoff && state.draft !== state.handoff.markdown;
  byId("char-count").textContent = `${edited ? `${t.edited} · ` : ""}${count(state.draft.length)} ${t.chars}`;
  const disabled = !state.draft.trim() || state.handoffLoading;
  byId("launch").disabled = disabled || state.launching;
  byId("copy").disabled = disabled;
  if (!canLaunch() && !disabled) byId("launch").setAttribute("aria-disabled", "true");
}

function render() {
  const t = tr();
  const active = document.activeElement;
  const activeId = active?.id;
  const selStart = active?.tagName === "INPUT" && active.type === "search" ? active.selectionStart : null;
  const activeOption = active?.closest("#handoff-options") ? active.name : null;
  chartCleanup?.();
  chartCleanup = null;
  root.lang = state.lang === "zh" ? "zh-CN" : "en";
  byId("brand-slot").innerHTML = topBrand();
  byId("tabs").setAttribute("aria-label", t.views);
  const breaks = isTracking() ? (state.analysis?.cache?.coldBreakCount || 0) : 0;
  byId("tabs").innerHTML = tabs.map((tab) => {
    const dot = tab === "xray" && breaks ? `<em class="tab-dot err">${breaks}</em>` : "";
    return `<button type="button" role="tab" id="tab-${tab}" data-tab="${tab}" aria-controls="panel" aria-selected="${state.tab === tab}" tabindex="${state.tab === tab ? 0 : -1}">${icon(tab)}<span>${t[tab]}</span>${dot}</button>`;
  }).join("");
  byId("top-actions").innerHTML = topActions(t);
  const sub = byId("session-header");
  const showSub = sessionTabs.has(state.tab) && isTracking();
  sub.hidden = !showSub;
  sub.innerHTML = showSub ? sessionSubbar(t) : "";
  const panel = byId("panel");
  panel.setAttribute("aria-labelledby", `tab-${state.tab}`);
  panel.setAttribute("aria-busy", String(state.loading));

  let content;
  const topBanner = (state.tab === "home" ? "" : alertBanner(t)) + (state.tab === "xray" && isTracking() ? recBanner(state, t) : "");
  if (state.error) {
    content = `<section class="card status-card" role="alert">${icon("alert")}<h2>${t.failed}</h2><p>${escape(state.error)}</p></section>`;
  } else if (state.tab === "home") {
    content = state.loading && !state.startupAudit
      ? `<section class="card status-card" role="status"><span class="loading-dot"></span><p>${t.loading}</p></section>`
      : homeView(state, t);
  } else if (state.tab === "diet") {
    content = state.loading && !state.startupAudit
      ? `<section class="card status-card" role="status"><span class="loading-dot"></span><p>${t.loading}</p></section>`
      : dietView(state, t);
  } else if (!isTracking()) {
    content = pausedTrackingView(t);
  } else if (state.tab === "digest") {
    content = digestView(state, t);
  } else if (state.loading && !state.analysis) {
    content = `<section class="card status-card" role="status"><span class="loading-dot"></span><p>${t.loading}</p></section>`;
  } else if (!state.analysis) {
    content = `<section class="card status-card">${icon("xray")}<h2>${t.noSessions}</h2><p>${t.noSessionsHelp}</p></section>`;
  } else if (state.tab === "xray") {
    content = xrayView(state.analysis, t, state.lang);
  } else if (state.tab === "latency") {
    content = latencyView(state.analysis, t);
  } else {
    content = handoffView(state, t, launchHint());
  }
  panel.innerHTML = `<div class="wb-inner">${topBanner}${content}</div>`;
  byId("footer").innerHTML = statusBar(t);

  for (const mark of panel.querySelectorAll("[data-fill]")) mark.style.width = `${mark.dataset.fill}%`;
  for (const mark of panel.querySelectorAll("[data-offset]")) mark.style.left = `${mark.dataset.offset}%`;
  if (byId("chart")) chartCleanup = mountChart(byId("chart"), state.analysis.cache, t);
  if (byId("markdown")) {
    byId("markdown").value = state.draft;
    updateDraftControls();
  }
  if (activeOption) panel.querySelector(`[name="${activeOption}"]`)?.focus({ preventScroll: true });
  else if (activeId && activeId !== "markdown" && activeId !== "import-text" && activeId !== "proj-note-input") {
    const el = byId(activeId);
    el?.focus({ preventScroll: true });
    if (selStart !== null && el?.setSelectionRange) el.setSelectionRange(selStart, selStart);
  }
}

function setHandoff(handoff) {
  state.handoff = handoff;
  state.draft = handoff?.markdown ?? "";
  state.handoffError = "";
}

async function rpc(method, params = {}) {
  const result = await app.callServerTool({ name: "relay_rpc", arguments: { method, params } });
  if (result.isError || !result.structuredContent) throw new Error(result.content?.find(({ type }) => type === "text")?.text || method);
  return result.structuredContent;
}

async function refreshRecommendation() {
  try {
    state.workspaceRec = demo
      ? demoRpc(state, "match_workspace", { conversationId: state.sessionId })
      : connected && state.sessionId ? await rpc("match_workspace", { conversationId: state.sessionId }) : null;
  } catch {
    state.workspaceRec = null;
  }
}

async function refreshCatalog() {
  try {
    state.catalog = demo
      ? demoRpc(state, "get_catalog")
      : connected ? await rpc("get_catalog") : null;
  } catch {
    state.catalog = null;
  }
}

async function refreshHub() {
  try {
    state.workspaceHub = demo
      ? demoRpc(state, "get_workspace_hub")
      : connected ? await rpc("get_workspace_hub") : null;
  } catch {
    state.workspaceHub = null;
  }
}

async function loadDigest(days = state.digestDays) {
  state.digestDays = days;
  if (demo) {
    state.digest = demoRpc(state, "get_digest", { days });
    render();
    return;
  }
  if (!connected) return;
  const rev = ++digestRevision;
  state.digestLoading = true;
  render();
  try {
    const result = await rpc("get_digest", { days });
    if (rev === digestRevision) state.digest = result;
  } catch (error) {
    if (rev === digestRevision) notify(error.message);
  } finally {
    if (rev === digestRevision) {
      state.digestLoading = false;
      render();
    }
  }
}

async function pollLiveOnce() {
  if (!state.live || polling || document.hidden || state.loading || state.pending || !state.sessionId) return;
  polling = true;
  try {
    const cursor = state.liveCursor ?? {};
    const params = {
      conversationId: state.sessionId,
      byteOffset: cursor.byteOffset ?? 0,
      prevSize: cursor.size ?? 0,
      prevMtimeMs: cursor.mtimeMs ?? 0,
      prevBreakCount: state.analysis?.cache?.coldBreakCount ?? 0,
    };
    const res = demo ? demoRpc(state, "poll_session_delta", params) : await rpc("poll_session_delta", params);
    state.liveCursor = { byteOffset: res.byteOffset, size: res.size, mtimeMs: res.mtimeMs };
    if (res.changed && res.analysis) {
      const hadCursor = cursor.byteOffset > 0;
      state.analysis = res.analysis;
      if (hadCursor && res.alert?.level && res.alert.level !== "none") state.dismissedAlert = "";
      render();
      if (hadCursor && res.deltaSteps > 0) notify(`${tr().liveUpdated} (+${res.deltaSteps})`);
    }
  } catch {
    // Keep live mode resilient to transient transcript locks.
  } finally {
    polling = false;
  }
}

function setLive(next) {
  state.live = next;
  clearInterval(liveTimer);
  liveTimer = null;
  if (next) {
    void pollLiveOnce();
    liveTimer = setInterval(() => void pollLiveOnce(), 5000);
  }
  render();
}

async function generateHandoff() {
  if (!state.analysis || (!demo && !connected)) return;
  const revision = ++handoffRevision;
  const conversationId = state.sessionId;
  const handoffOptions = { ...state.handoffOptions };
  state.handoffLoading = true;
  state.handoffError = "";
  render();
  try {
    const handoff = demo ? getDemoBundle({ conversationId, handoffOptions }).handoffPreview
      : await rpc("generate_handoff", { conversationId, ...handoffOptions });
    if (revision === handoffRevision) setHandoff(handoff);
  } catch (error) {
    if (revision === handoffRevision) state.handoffError = error.message;
  } finally {
    if (revision === handoffRevision) {
      state.handoffLoading = false;
      render();
    }
  }
}

function clearHandoff() {
  handoffRevision += 1;
  setHandoff(null);
  state.handoffLoading = false;
}

function loadDemo(conversationId = state.sessionId || "demo-heavy") {
  const bundle = getDemoBundle({ conversationId, handoffOptions: state.handoffOptions });
  state.startupAudit ??= bundle.startupAudit;
  state.presetState ??= bundle.presetState;
  state.liveCursor = null;
  state.dismissedAlert = "";
  state.catalog = demoRpc(state, "get_catalog");
  state.workspaceHub = demoRpc(state, "get_workspace_hub");
  if (isTracking()) {
    state.sessions = bundle.sessions;
    state.analysis = bundle.activeAnalysis;
    state.sessionId = state.analysis.session.conversationId;
    state.workspaceRec = demoRpc(state, "match_workspace", { conversationId: state.sessionId });
    state.digest = demoRpc(state, "get_digest", { days: state.digestDays });
    setHandoff(bundle.handoffPreview);
  } else {
    state.sessions = [];
    state.analysis = null;
    state.sessionId = "";
    state.workspaceRec = null;
    state.digest = demoRpc(state, "get_digest", { days: state.digestDays });
    clearHandoff();
  }
  render();
}

async function loadHost({ sessionId, onlySession = false } = {}) {
  if (!connected) return connectHost();
  const revision = ++loadRevision;
  const previousId = state.sessionId;
  clearHandoff();
  state.loading = true;
  state.error = "";
  state.liveCursor = null;
  if (sessionId && sessionId !== previousId) {
    state.sessionId = sessionId;
    state.analysis = null;
    state.dismissedAlert = "";
  }
  render();
  try {
    if (!onlySession) {
      const [startupAudit, presetState] = await Promise.all([rpc("audit_startup"), rpc("get_presets")]);
      if (revision !== loadRevision) return;
      state.startupAudit = startupAudit;
      state.presetState = presetState;
      state.feedback = null;
    }
    if (!isTracking() && !sessionId) {
      state.sessions = [];
      state.sessionId = "";
      state.analysis = null;
      state.workspaceRec = null;
      state.digest = null;
      state.workspaceHub = { trackingPaused: true, recentFiles: [], recentProjects: [] };
      await refreshCatalog();
      return;
    }
    const { sessions } = onlySession ? { sessions: state.sessions } : await rpc("list_sessions");
    if (revision !== loadRevision) return;
    const conversationId = sessionId ?? (sessions.some((item) => item.conversationId === previousId) ? previousId : sessions[0]?.conversationId);
    state.sessions = sessions;
    const analysis = conversationId ? await rpc("analyze_session", { conversationId }) : null;
    if (revision !== loadRevision) return;
    state.sessionId = conversationId ?? "";
    state.analysis = analysis;
    await Promise.all([refreshRecommendation(), refreshCatalog(), refreshHub()]);
  } catch (error) {
    if (revision === loadRevision) state.error = error.message;
  } finally {
    if (revision === loadRevision) {
      state.loading = false;
      render();
      if (isTracking() && state.tab === "handoff" && !state.error) void generateHandoff();
      if (isTracking() && state.tab === "digest" && !state.error) void loadDigest();
    }
  }
}

function applyContext(context) {
  if (context?.theme) applyDocumentTheme(context.theme);
  if (context?.styles?.variables) applyHostStyleVariables(context.styles.variables);
}

async function connectHost() {
  state.loading = true;
  state.error = "";
  render();
  app = new App({ name: "AGY Relay", version: "1.6.0" });
  app.ontoolinput = ({ arguments: args = {} }) => {
    toolInput = args;
    if (!userLang) setLanguage(args.lang);
    if (!userTab && tabs.includes(args.tab)) state.tab = args.tab;
    render();
    const newSession = args.conversationId && args.conversationId !== state.sessionId;
    if (connected && !snapshotReceived && (!state.loading || newSession)) void loadHost({ sessionId: args.conversationId });
  };
  app.ontoolresult = ({ isError, structuredContent, content }) => {
    if (!Array.isArray(structuredContent?.sessions)) {
      if (isError) notify(content?.find(({ type }) => type === "text")?.text || tr().failed);
      return;
    }
    snapshotReceived = true;
    reloadDiet = structuredContent.reloadDiet === true;
    loadRevision += 1;
    clearHandoff();
    state.sessions = structuredContent.sessions;
    state.analysis = structuredContent.activeAnalysis;
    state.startupAudit = structuredContent.startupAudit;
    state.presetState = structuredContent.presetState ?? emptyState();
    state.feedback = null;
    state.liveCursor = null;
    state.sessionId = state.analysis?.session.conversationId ?? "";
    if (!userTab && tabs.includes(toolInput?.tab)) state.tab = toolInput.tab;
    if (!userLang) setLanguage(toolInput?.lang ?? (structuredContent.lang === "zh" ? "zh" : state.lang));
    state.loading = false;
    state.error = "";
    if (reloadDiet && connected) return void loadHost({ sessionId: state.sessionId || undefined });
    render();
    void Promise.all([refreshRecommendation(), refreshCatalog(), refreshHub()]).then(() => render());
    if (state.tab === "handoff") void generateHandoff();
    if (state.tab === "digest") void loadDigest();
  };
  app.onhostcontextchanged = applyContext;
  try {
    await app.connect();
    connected = true;
    applyContext(app.getHostContext());
    if (!snapshotReceived || reloadDiet) await loadHost({ sessionId: toolInput?.conversationId });
    else {
      await Promise.all([refreshRecommendation(), refreshCatalog(), refreshHub()]);
      render();
      if (state.tab === "handoff" && !state.handoff) void generateHandoff();
      if (state.tab === "digest" && !state.digest) void loadDigest();
    }
  } catch (error) {
    state.loading = false;
    state.error = error.message;
    render();
  }
}

function chooseTab(tab) {
  if (state.tab === tab) return;
  userTab = true;
  state.tab = tab;
  render();
  if (tab === "handoff" && !state.handoff && !state.handoffLoading) void generateHandoff();
  if (tab === "digest" && !state.digest && !state.digestLoading) void loadDigest();
}

async function copyText(text, successMsg) {
  try {
    await navigator.clipboard.writeText(text);
    notify(successMsg);
    return true;
  } catch {
    return false;
  }
}

async function copyDraft() {
  if (!state.draft.trim() || state.handoffLoading) return;
  if (await copyText(state.draft, tr().copied)) return;
  const preview = byId("markdown");
  if (!preview) return;
  preview.focus();
  preview.select();
  let copied = false;
  try { copied = document.execCommand("copy"); } catch { /* Preserve selection */ }
  notify(copied ? tr().copied : tr().copyManual);
}

async function launchChat() {
  if (!state.draft.trim() || state.handoffLoading || state.launching) return;
  if (!canLaunch()) return notify(launchHint());
  state.launching = true;
  updateDraftControls();
  try {
    const result = await app.sendMessage({
      role: "user",
      content: [{ type: "text", text: state.draft }],
      _meta: { "com.google.antigravity/message": { target: "new" } },
    });
    notify(result.isError ? tr().launchFailed : tr().launched);
  } catch {
    notify(tr().launchFailed);
  } finally {
    state.launching = false;
    if (byId("markdown")) updateDraftControls();
  }
}

async function handleExportPresets() {
  try {
    const bundle = demo ? demoRpc(state, "export_presets") : await rpc("export_presets");
    const json = JSON.stringify(bundle, null, 2);
    const a = document.createElement("a");
    a.href = "data:application/json;charset=utf-8," + encodeURIComponent(json);
    a.download = "agy-relay-presets.json";
    document.body.append(a);
    a.click();
    a.remove();
    try { await navigator.clipboard.writeText(json); } catch { /* Optional */ }
    notify(tr().exported);
  } catch (error) {
    notify(error.message);
  }
}

async function handleImportPresets() {
  let bundle;
  try {
    bundle = JSON.parse(state.importDraft || "");
  } catch {
    return notify(tr().importInvalid);
  }
  const result = await mutate("import_presets", { bundle, mode: "merge" });
  if (result?.presetState) {
    state.importOpen = false;
    state.importDraft = "";
    notify(`${tr().importDone} (+${result.importedCount} / ↻${result.updatedCount})`);
    render();
  }
}

byId("header").addEventListener("click", (event) => {
  const target = event.target.closest("button");
  if (!target) return;
  if (target.dataset.tab) {
    chooseTab(target.dataset.tab);
  } else if (target.id === "tracking-toggle") {
    void toggleTracking(!isTracking());
  } else if (target.id === "refresh") {
    demo ? loadDemo() : void loadHost();
  } else if (target.dataset.lang) {
    const previous = state.handoffOptions.lang;
    userLang = true;
    setLanguage(target.dataset.lang);
    if (previous !== state.handoffOptions.lang) {
      clearHandoff();
      if (state.tab === "handoff" && state.analysis) {
        void generateHandoff();
        return;
      }
    }
    render();
  } else if (target.id === "theme") {
    applyDocumentTheme(root.dataset.theme === "dark" ? "light" : "dark");
    render();
  }
});

byId("tabs").addEventListener("keydown", (event) => {
  const index = tabs.indexOf(state.tab);
  const keys = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 };
  if (!Object.hasOwn(keys, event.key)) return;
  event.preventDefault();
  const tab = tabs[keys[event.key]];
  chooseTab(tab);
  byId(`tab-${tab}`).focus();
});

function switchSession(id) {
  if (demo) loadDemo(id);
  else void loadHost({ sessionId: id, onlySession: true });
}

byId("session-header").addEventListener("change", ({ target }) => {
  if (target.id === "session") switchSession(target.value);
});
byId("session-header").addEventListener("click", async (event) => {
  const target = event.target.closest("button");
  const picker = byId("session");
  if (target?.id === "prev-session" || target?.id === "next-session") {
    switchSession(picker.options[picker.selectedIndex + (target.id === "next-session" ? 1 : -1)].value);
    return;
  }
  if (target?.id === "live-toggle") {
    setLive(!state.live);
    return;
  }
  if (target?.id === "toggle-ignore-session" && state.sessionId) {
    void toggleIgnoreSession(state.sessionId, !isIgnored(state.sessionId));
    return;
  }
  if (target?.id === "copy-id") {
    if (await copyText(state.sessionId, tr().idCopied)) return;
    const field = document.createElement("textarea");
    field.value = state.sessionId;
    target.after(field);
    field.select();
    let copied = false;
    try { copied = document.execCommand("copy"); } catch { /* Show ID */ }
    field.remove();
    notify(copied ? tr().idCopied : state.sessionId);
  }
});

byId("footer").addEventListener("click", (event) => {
  const target = event.target.closest("button");
  if (target?.id === "fx-toggle") {
    root.dataset.fx = root.dataset.fx === "calm" ? "aurora" : "calm";
    render();
  }
});

async function toggleTracking(enabled) {
  if (!enabled && state.live) setLive(false);
  const res = await mutate("set_session_tracking", { enabled });
  if (!res) return;
  if (!enabled) {
    state.sessions = [];
    state.analysis = null;
    state.sessionId = "";
    state.workspaceRec = null;
    state.workspaceHub = { trackingPaused: true, recentFiles: [], recentProjects: [] };
    state.digest = null;
    clearHandoff();
    notify(tr().trackingOffToast);
    render();
  } else {
    notify(tr().trackingOnToast);
    if (demo) loadDemo("demo-heavy");
    else await loadHost();
  }
}

async function toggleIgnoreSession(id, ignored) {
  const res = await mutate("set_session_ignored", { conversationId: id, ignored });
  if (!res) return;
  notify(ignored ? tr().sessionIgnored : tr().sessionRestored);
  void refreshHub().then(() => render());
  if (state.tab === "digest" || demo) void loadDigest();
}

async function restoreAllIgnored() {
  const list = [...(state.presetState?.ignoredSessions ?? [])];
  if (!list.length) return;
  for (const id of list) await mutate("set_session_ignored", { conversationId: id, ignored: false });
  notify(tr().sessionRestored);
  void refreshHub();
  void loadDigest();
}

async function changePlugins(method, params) {
  const result = demo ? demoRpc(state, method, params) : await rpc(method, params);
  if (result.startupAudit) state.startupAudit = result.startupAudit;
  if (result.presetState) state.presetState = result.presetState;
  if (result.catalog) state.catalog = result.catalog;
  if (result.ok === false) {
    state.feedback = null;
    throw new Error([result.message, result.fallbackCommand].filter(Boolean).join(" · "));
  }
  return result;
}

async function mutate(method, params = {}) {
  if (state.pending || state.loading) return null;
  state.pending = params.directory || method;
  state.confirmDelete = null;
  render();
  try {
    if (method === "toggle_pin" && params.pinned &&
        state.startupAudit.plugins.some((p) => p.directory === params.directory && !p.enabled)) {
      await changePlugins("toggle_plugin", { directory: params.directory, enabled: true });
    }
    const result = await changePlugins(method, params);
    if (method === "save_preset" || (method === "delete_preset" && state.draftPreset?.id === params.id)) state.draftPreset = null;
    if (method === "apply_preset" || (method === "install_catalog_preset" && params.apply)) {
      const { enabled, disabled, beforeBudgetPct, afterBudgetPct } = result;
      if (enabled && disabled) state.feedback = { enabled, disabled, beforeBudgetPct, afterBudgetPct };
    }
    if (method === "install_catalog_preset" && !params.apply) notify(tr().catalogInstalled);
    if (method === "undo_preset") {
      state.feedback = null;
      notify(tr().undone);
    }
    await Promise.all([refreshRecommendation(), result.catalog ? Promise.resolve() : refreshCatalog(), refreshHub()]);
    return result;
  } catch (error) {
    notify(error.message);
    return null;
  } finally {
    state.pending = "";
    render();
  }
}

byId("panel").addEventListener("submit", (event) => {
  event.preventDefault();
  if (event.target.id === "preset-form") {
    const raw = state.draftPreset.matchers;
    const matchers = Array.isArray(raw) ? raw : String(raw || "").split(",").map((s) => s.trim()).filter(Boolean);
    void mutate("save_preset", { ...state.draftPreset, matchers });
  } else if (event.target.id === "proj-note-form" && state.editingProjectNote) {
    const { projectKey, note } = state.editingProjectNote;
    void mutate("set_project_pref", { projectKey, note: String(note || "").trim() }).then((res) => {
      if (res) {
        state.editingProjectNote = null;
        notify(tr().projectUpdated);
        render();
      }
    });
  }
});

byId("panel").addEventListener("click", async (event) => {
  const expand = event.target.closest("[data-expand]");
  const target = event.target.closest("button");
  if (expand && (!target || target === expand)) {
    const dir = expand.dataset.expand;
    if (state.pluginShowDesc) {
      state.pluginShowDesc = false;
      state.expandedPlugins = new Set(state.startupAudit.plugins.map((p) => p.directory).filter((d) => d !== dir));
    } else if (state.expandedPlugins.has(dir)) state.expandedPlugins.delete(dir);
    else state.expandedPlugins.add(dir);
    render();
    return;
  }
  if (!target) return;
  const data = target.dataset;
  if (target.id === "clear-hub-search") {
    state.hubQuery = "";
    render();
    byId("hub-search")?.focus();
  } else if (data.tab) {
    chooseTab(data.tab);
  } else if (data.gotoSkills) {
    state.skillQuery = data.gotoSkills === "1" ? "" : data.gotoSkills;
    state.skillFilter = "all";
    userTab = true;
    state.tab = "diet";
    render();
    byId("skills-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
  } else if (data.openPlugin) {
    state.pluginQuery = data.openPlugin;
    state.pluginFilter = "all";
    userTab = true;
    state.tab = "diet";
    render();
  } else if (data.copyPath) {
    if (!(await copyText(data.copyPath, tr().hubPathCopied))) notify(data.copyPath);
  } else if (data.sfilter) {
    state.skillFilter = data.sfilter;
    render();
  } else if (data.expandSkill) {
    if (state.expandedSkills.has(data.expandSkill)) state.expandedSkills.delete(data.expandSkill);
    else state.expandedSkills.add(data.expandSkill);
    render();
  } else if (data.pinProject) {
    const proj = state.workspaceHub?.recentProjects?.find((p) => p.projectKey === data.pinProject);
    void mutate("set_project_pref", { projectKey: data.pinProject, pinned: !proj?.pinned }).then((res) => {
      if (res) notify(tr().projectUpdated);
    });
  } else if (data.noteProject) {
    const proj = state.workspaceHub?.recentProjects?.find((p) => p.projectKey === data.noteProject);
    state.editingProjectNote = state.editingProjectNote?.projectKey === data.noteProject
      ? null : { projectKey: data.noteProject, note: proj?.note || "" };
    render();
    byId("proj-note-input")?.focus();
  } else if (target.id === "proj-note-cancel") {
    state.editingProjectNote = null;
    render();
  } else if (target.id === "proj-note-clear" && state.editingProjectNote) {
    const { projectKey } = state.editingProjectNote;
    void mutate("set_project_pref", { projectKey, note: "" }).then((res) => {
      if (res) {
        state.editingProjectNote = null;
        notify(tr().projectUpdated);
        render();
      }
    });
  } else if (target.id === "toggle-skills-more") {
    state.skillsExpanded = !state.skillsExpanded;
    render();
  } else if (target.id === "enable-tracking") {
    void toggleTracking(true);
  } else if (target.id === "goto-diet") {
    chooseTab("diet");
  } else if (target.id === "restore-ignored") {
    void restoreAllIgnored();
  } else if (data.ignoreSession) {
    void toggleIgnoreSession(data.ignoreSession, true);
  } else if (target.id === "pin-enabled") {
    const res = await mutate("pin_enabled_plugins");
    if (res) notify(res.added?.length ? `${tr().pinEnabledDone} (+${res.added.length})` : tr().pinEnabledNone);
  } else if (target.id === "alert-handoff") {
    chooseTab("handoff");
    if (!state.handoffLoading) void generateHandoff();
  } else if (target.id === "dismiss-alert") {
    state.dismissedAlert = data.alertKey || "1";
    render();
  } else if (target.id === "dismiss-rec") {
    state.dismissedRec = state.workspaceRec?.recommendedPresetId || "1";
    render();
  } else if (target.id === "dismiss-relay") {
    state.relayBanner = "";
    render();
  } else if (target.id === "toggle-catalog" || target.id === "close-catalog") {
    const currentlyOpen = state.catalogOpen ?? (!state.presetState?.presets?.length && Boolean(state.catalog?.templates?.length));
    state.catalogOpen = target.id === "close-catalog" ? false : !currentlyOpen;
    if (state.catalogOpen) {
      state.draftPreset = null;
      state.importOpen = false;
    }
    render();
  } else if (data.catalogAdd || data.catalogApply) {
    const templateId = data.catalogAdd || data.catalogApply;
    void mutate("install_catalog_preset", { templateId, lang: state.lang, apply: Boolean(data.catalogApply) });
  } else if (data.relayApply) {
    const preset = state.presetState?.presets?.find((p) => p.id === data.relayApply);
    const title = preset ? (state.lang === "zh" && preset.nameZh ? preset.nameZh : preset.name) : data.relayApply;
    const res = await mutate("apply_preset", { id: data.relayApply });
    if (res?.ok !== false) {
      state.relayBanner = title;
      userTab = true;
      state.tab = "handoff";
      clearHandoff();
      render();
      void generateHandoff();
      notify(tr().relayDone);
    }
  } else if (data.pfilter) {
    state.pluginFilter = data.pfilter;
    render();
  } else if (target.id === "toggle-group") {
    state.pluginGrouped = !state.pluginGrouped;
    render();
  } else if (target.id === "toggle-desc") {
    state.pluginShowDesc = !state.pluginShowDesc;
    state.expandedPlugins.clear();
    render();
  } else if (target.id === "export-presets") {
    await handleExportPresets();
  } else if (target.id === "import-presets") {
    state.importOpen = !state.importOpen;
    state.draftPreset = null;
    render();
  } else if (target.id === "cancel-import") {
    state.importOpen = false;
    state.importDraft = "";
    render();
  } else if (target.id === "run-import") {
    await handleImportPresets();
  } else if (data.days) {
    void loadDigest(Number(data.days));
  } else if (target.id === "copy-digest" && state.digest) {
    const md = digestMarkdown(state.digest, { lang: state.lang, startupAudit: state.startupAudit });
    if (!(await copyText(md, tr().digestCopied))) notify(tr().copyManual);
  } else if (target.id === "export-card" && state.digest) {
    const kind = await exportShareCardPng(state.digest, {
      lang: state.lang, theme: root.dataset.theme === "light" ? "light" : "dark", startupAudit: state.startupAudit,
    });
    notify(kind === "png" ? tr().cardSaved : tr().cardFailed);
  } else if (data.openSession) {
    userTab = true;
    state.tab = "xray";
    switchSession(data.openSession);
  } else if (target.id === "new-preset" || data.edit) {
    state.draftPreset = presetDraft(state, data.edit);
    state.importOpen = false;
    state.confirmDelete = null;
    render();
    byId("preset-name").focus();
    byId("preset-name").select();
  } else if (target.id === "cancel-preset") {
    state.draftPreset = null;
    render();
  } else if (data.emoji) {
    state.draftPreset.icon = data.emoji;
    render();
  } else if (data.remove || target.id === "cancel-delete") {
    state.confirmDelete = data.remove || null;
    render();
  } else if (data.delete) void mutate("delete_preset", { id: data.delete });
  else if (data.apply) void mutate("apply_preset", { id: data.apply });
  else if (target.id === "undo-preset") void mutate("undo_preset");
  else if (data.pin) void mutate("toggle_pin", { directory: data.pin, pinned: !state.presetState.pinnedPlugins.includes(data.pin) });
  else if (data.toggle) void mutate("toggle_plugin", { directory: data.toggle, enabled: target.getAttribute("aria-checked") !== "true" });
  if (target?.id === "regenerate") void generateHandoff();
  if (target?.id === "copy") void copyDraft();
  if (target?.id === "launch") void launchChat();
});

byId("panel").addEventListener("change", ({ target }) => {
  if (target.closest("#handoff-options")) {
    if (target.name === "lang") outputLang = true;
    state.handoffOptions[target.name] = target.type === "checkbox" ? target.checked
      : target.name === "maxChars" ? Number(target.value) : target.value;
    void generateHandoff();
  }
  if (target.id === "import-file" && target.files?.[0]) {
    const reader = new FileReader();
    reader.onload = () => {
      state.importDraft = String(reader.result || "");
      render();
    };
    reader.readAsText(target.files[0]);
  }
});

byId("panel").addEventListener("input", ({ target }) => {
  if (target.id === "hub-search") {
    state.hubQuery = target.value;
    render();
  } else if (target.id === "skill-search") {
    state.skillQuery = target.value;
    render();
  } else if (target.id === "plugin-search") {
    state.pluginQuery = target.value;
    render();
  } else if (target.id === "import-text") {
    state.importDraft = target.value;
  } else if (target.id === "proj-note-input" && state.editingProjectNote) {
    state.editingProjectNote.note = target.value;
  } else if (target.closest("#preset-form")) {
    const draft = state.draftPreset;
    if (target.name === "plugin") {
      draft.plugins = draft.plugins.filter((dir) => dir !== target.value);
      if (target.checked) draft.plugins.push(target.value);
    } else draft[target.name] = target.value;
  } else if (target.id === "markdown") {
    state.draft = target.value;
    updateDraftControls();
  }
});

if (demo) loadDemo();
else void connectHost();
