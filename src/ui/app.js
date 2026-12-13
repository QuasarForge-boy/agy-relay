import "./csp.js";
import { App, applyDocumentTheme, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";
import { presetDraft } from "./scenes.js";
import { emptyState } from "../core/preset-model.mjs";
import { getDemoBundle, demoRpc } from "../core/demo-data.mjs";
import { mountChart } from "./chart.js";
import { copy } from "./copy.js";
import { button, compact, count, escape, icon, percent, seconds } from "./elements.js";
import { dietView, handoffView, healthBadge, latencyView, xrayView } from "./views.js";

const query = new URLSearchParams(window.location.search);
const demo = window.__AGY_RELAY_DEFAULT_DEMO__ === true || query.get("demo") === "1" || window.parent === window;
const knownLang = (lang) => Object.hasOwn(copy, lang);
const tabs = ["xray", "latency", "handoff", "diet"];
const root = document.documentElement;
const byId = (id) => document.getElementById(id);
const queryLang = query.get("lang");
const lang = knownLang(queryLang) ? queryLang : /^zh(?:-|$)/i.test(navigator.language) ? "zh" : "en";
const state = {
  presetState: null, draftPreset: null, pending: "", confirmDelete: null, feedback: null,
  lang, tab: "xray", sessions: [], sessionId: "", analysis: null, startupAudit: null,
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
let chartCleanup;
let toastTimer;

const tr = () => copy[state.lang];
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

function header(t) {
  return `<div class="brand"><span class="brand-mark">${icon("relay")}</span><span>AGY <strong>Relay</strong></span></div>
    <div class="header-controls">
      <span class="mode"><i></i>${demo ? t.demo : t.local}</span>
      <div class="languages" role="group" aria-label="${t.language}">
        <button type="button" id="lang-en" data-lang="en" lang="en" aria-pressed="${state.lang === "en"}">EN</button>
        <button type="button" id="lang-zh" data-lang="zh" lang="zh-CN" aria-pressed="${state.lang === "zh"}">简体中文</button>
      </div>
      ${demo ? `<button type="button" id="theme" class="button icon-button" aria-label="${t.theme}" title="${t.theme}">${icon(root.dataset.theme === "dark" ? "sun" : "moon")}</button>` : ""}
    </div>`;
}

function sessionPicker(t) {
  const sessions = state.sessions.some(({ conversationId }) => conversationId === state.sessionId) || !state.analysis
    ? state.sessions : [state.analysis.session, ...state.sessions];
  const index = sessions.findIndex((s) => s.conversationId === state.sessionId);
  const { session, cache, latency } = state.analysis ?? {};
  const title = demo && session && state.lang === "zh" ? (index === 0 ? t.heavy : t.lean) : session?.title;
  const id = state.sessionId;
  return `<div class="session-info">${session ? `<div class="session-name"><strong title="${escape(title)}">${escape(title || id)}</strong>${healthBadge(cache, t)}</div>
    <div class="session-meta">
      <button id="copy-id" title="${escape(id)}" aria-label="${t.copyId}"><code>${escape(id.length > 16 ? id.slice(0, 8) + "…" + id.slice(-5) : id)}</code>${icon("copy")}</button>
      <span>${t.model} <b>${escape(cache.timeline.at(-1)?.model || t.unknown)}</b></span>
      <span>${t.context} <b>${compact(cache.latestContextTokens)}</b></span>
      <span>${t.cacheHit} <b>${percent(cache.overallCacheHitRate)}</b></span>
      <span>${t.activeTime} <b>${seconds(latency.totals.activeSec)}</b></span>
    </div>` : state.loading ? t.loading : t.noSessions}</div>
    <div class="session-tools"><label class="field session-field" for="session"><span>${t.session}</span>
    <span class="select-wrap"><select id="session" ${sessions.length ? "" : "disabled"}>
      ${sessions.length ? sessions.map((session) => {
        const id = session.conversationId;
        const label = demo ? (id === "demo-heavy" ? t.heavy : t.lean) : session.title || id;
        return `<option value="${escape(id)}" ${state.sessionId === id ? "selected" : ""}>${escape(label)}</option>`;
      }).join("") : `<option>${state.loading ? t.loading : t.noSessions}</option>`}
    </select>${icon("chevron")}</span></label>
    <button class="button icon-button" id="prev-session" title="${t.previous}" aria-label="${t.previous}" ${index <= 0 ? "disabled" : ""}>↑</button>
    <button class="button icon-button" id="next-session" title="${t.next}" aria-label="${t.next}" ${index < 0 || index >= sessions.length - 1 ? "disabled" : ""}>↓</button>
    ${button("refresh", t.refresh, "refresh", state.loading || state.pending ? "disabled" : "")}</div>`;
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
  const activeOption = active?.closest("#handoff-options") ? active.name : null;
  chartCleanup?.();
  chartCleanup = null;
  root.lang = state.lang === "zh" ? "zh-CN" : "en";
  byId("header").innerHTML = header(t);
  byId("session-header").innerHTML = sessionPicker(t);
  byId("tabs").setAttribute("aria-label", t.views);
  byId("tabs").innerHTML = tabs.map((tab) => `<button type="button" role="tab" id="tab-${tab}" data-tab="${tab}" aria-controls="panel" aria-selected="${state.tab === tab}" tabindex="${state.tab === tab ? 0 : -1}">${icon(tab)}<span>${t[tab]}</span></button>`).join("");
  const panel = byId("panel");
  panel.setAttribute("aria-labelledby", `tab-${state.tab}`);
  panel.setAttribute("aria-busy", String(state.loading));
  const hero = `<div class="hero"><div class="hero-copy">
      <div class="hero-title"><span class="kicker">§ 0${tabs.indexOf(state.tab) + 1}</span><h1>${t[`${state.tab}Title`]}</h1></div>
      <p>${t[`${state.tab}Intro`]}</p></div></div>`;

  let content;
  if (state.error) {
    content = `<section class="card status-card" role="alert">${icon("alert")}<h2>${t.failed}</h2><p>${escape(state.error)}</p></section>`;
  } else if (state.loading && (state.tab === "diet" ? !state.startupAudit : !state.analysis)) {
    content = `<section class="card status-card" role="status"><span class="loading-dot"></span><p>${t.loading}</p></section>`;
  } else if (state.tab === "diet") {
    content = dietView(state, t);
  } else if (!state.analysis) {
    content = `<section class="card status-card">${icon("xray")}<h2>${t.noSessions}</h2><p>${t.noSessionsHelp}</p></section>`;
  } else if (state.tab === "xray") {
    content = xrayView(state.analysis, t, state.lang);
  } else if (state.tab === "latency") {
    content = latencyView(state.analysis, t);
  } else {
    content = handoffView(state, t, launchHint());
  }
  panel.innerHTML = hero + content;
  byId("footer").innerHTML = `<span>${icon("shield")}${demo ? t.offline : t.localFooter}</span><span>AGY Relay</span>`;

  for (const mark of panel.querySelectorAll("[data-fill]")) mark.style.width = `${mark.dataset.fill}%`;
  for (const mark of panel.querySelectorAll("[data-offset]")) mark.style.left = `${mark.dataset.offset}%`;
  if (byId("chart")) chartCleanup = mountChart(byId("chart"), state.analysis.cache, t);
  if (byId("markdown")) {
    byId("markdown").value = state.draft;
    updateDraftControls();
  }
  if (activeOption) panel.querySelector(`[name="${activeOption}"]`)?.focus({ preventScroll: true });
  else if (activeId && activeId !== "markdown") byId(activeId)?.focus({ preventScroll: true });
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
  state.sessions = bundle.sessions;
  state.startupAudit ??= bundle.startupAudit;
  state.presetState ??= bundle.presetState;
  state.analysis = bundle.activeAnalysis;
  state.sessionId = state.analysis.session.conversationId;
  setHandoff(bundle.handoffPreview);
  render();
}

async function loadHost({ sessionId, onlySession = false } = {}) {
  if (!connected) return connectHost();
  const revision = ++loadRevision;
  const previousId = state.sessionId;
  clearHandoff();
  state.loading = true;
  state.error = "";
  if (sessionId && sessionId !== previousId) {
    state.sessionId = sessionId;
    state.analysis = null;
  }
  render();
  try {
    const [{ sessions }, startupAudit, presetState] = onlySession
      ? [{ sessions: state.sessions }]
      : await Promise.all([rpc("list_sessions"), rpc("audit_startup"), rpc("get_presets")]);
    if (revision !== loadRevision) return;
    const conversationId = sessionId ?? (sessions.some((item) => item.conversationId === previousId) ? previousId : sessions[0]?.conversationId);
    state.sessions = sessions;
    if (!onlySession) {
      state.startupAudit = startupAudit;
      state.presetState = presetState;
      state.feedback = null;
    }
    const analysis = conversationId ? await rpc("analyze_session", { conversationId }) : null;
    if (revision !== loadRevision) return;
    state.sessionId = conversationId ?? "";
    state.analysis = analysis;
  } catch (error) {
    if (revision === loadRevision) state.error = error.message;
  } finally {
    if (revision === loadRevision) {
      state.loading = false;
      render();
      if (state.tab === "handoff" && !state.error) void generateHandoff();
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
  app = new App({ name: "AGY Relay", version: "1.1.0" });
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
    state.sessionId = state.analysis?.session.conversationId ?? "";
    if (!userTab && tabs.includes(structuredContent.tab)) state.tab = structuredContent.tab;
    // The server defaults its result language to English when the tool input omits it.
    if (!userLang) setLanguage(toolInput?.lang ?? (structuredContent.lang === "zh" ? "zh" : state.lang));
    state.loading = false;
    state.error = "";
    if (reloadDiet && connected) return void loadHost({ sessionId: state.sessionId || undefined });
    render();
    if (state.tab === "handoff") void generateHandoff();
  };
  app.onhostcontextchanged = applyContext;
  try {
    await app.connect();
    connected = true;
    applyContext(app.getHostContext());
    if (!snapshotReceived || reloadDiet) await loadHost({ sessionId: toolInput?.conversationId });
    else {
      render();
      if (state.tab === "handoff" && !state.handoff) void generateHandoff();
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
}

async function copyDraft() {
  if (!state.draft.trim() || state.handoffLoading) return;
  try {
    await navigator.clipboard.writeText(state.draft);
  } catch {
    const preview = byId("markdown");
    if (!preview) return;
    preview.focus();
    preview.select();
    let copied = false;
    try { copied = document.execCommand("copy"); } catch { /* Preserve the selection for keyboard copy. */ }
    if (!copied) return notify(tr().copyManual);
  }
  notify(tr().copied);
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

byId("header").addEventListener("click", (event) => {
  const target = event.target.closest("button");
  if (target?.dataset.lang) {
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
  }
  if (target?.id === "theme") {
    applyDocumentTheme(root.dataset.theme === "dark" ? "light" : "dark");
    render();
  }
});

byId("tabs").addEventListener("click", (event) => {
  const target = event.target.closest("[data-tab]");
  if (target) chooseTab(target.dataset.tab);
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

byId("session-header").addEventListener("change", ({ target }) => switchSession(target.value));
byId("session-header").addEventListener("click", async (event) => {
  const target = event.target.closest("button");
  const picker = byId("session");
  if (target?.id === "prev-session" || target?.id === "next-session") {
    switchSession(picker.options[picker.selectedIndex + (target.id === "next-session" ? 1 : -1)].value);
  }
  if (target?.id === "copy-id") {
    try {
      await navigator.clipboard.writeText(state.sessionId);
      notify(tr().idCopied);
    } catch {
      const field = document.createElement("textarea");
      field.value = state.sessionId;
      target.after(field);
      field.select();
      let copied = false;
      try { copied = document.execCommand("copy"); } catch { /* Show full ID below. */ }
      field.remove();
      notify(copied ? tr().idCopied : state.sessionId);
    }
  }
  if (target?.id === "refresh") demo ? loadDemo() : void loadHost();
});

async function changePlugins(method, params) {
  const result = demo ? demoRpc(state, method, params) : await rpc(method, params);
  if (result.startupAudit) state.startupAudit = result.startupAudit;
  if (result.presetState) state.presetState = result.presetState;
  if (result.ok === false) {
    state.feedback = null;
    throw new Error([result.message, result.fallbackCommand].filter(Boolean).join(" · "));
  }
  return result;
}

async function mutate(method, params = {}) {
  if (state.pending || state.loading) return;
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
    if (method === "apply_preset") {
      const { enabled, disabled, beforeBudgetPct, afterBudgetPct } = result;
      state.feedback = { enabled, disabled, beforeBudgetPct, afterBudgetPct };
    }
    if (method === "undo_preset") {
      state.feedback = null;
      notify(tr().undone);
    }
  } catch (error) {
    notify(error.message);
  } finally {
    state.pending = "";
    render();
  }
}

byId("panel").addEventListener("submit", (event) => {
  event.preventDefault();
  if (event.target.id === "preset-form") void mutate("save_preset", state.draftPreset);
});

byId("panel").addEventListener("click", (event) => {
  const target = event.target.closest("button");
  if (!target) return;
  const data = target.dataset;
  if (target.id === "new-preset" || data.edit) {
    state.draftPreset = presetDraft(state, data.edit);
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
});
byId("panel").addEventListener("input", ({ target }) => {
  if (target.closest("#preset-form")) {
    const draft = state.draftPreset;
    if (target.name === "plugin") {
      draft.plugins = draft.plugins.filter((dir) => dir !== target.value);
      if (target.checked) draft.plugins.push(target.value);
    } else draft[target.name] = target.value;
  }
  if (target.id === "markdown") {
    state.draft = target.value;
    updateDraftControls();
  }
});

if (demo) loadDemo();
else void connectHost();
