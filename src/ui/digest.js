import { badge, button, compact, count, escape, fixed, icon, percent, seconds } from "./elements.js";

const causeLabels = {
  COMPACTION_RESET: ["Compaction reset", "上下文压缩"],
  MODEL_SWITCH: ["Model switch", "模型切换"],
  TTL_IDLE_EXPIRE: ["Idle timeout", "空闲超时"],
  SYSTEM_WAKEUP_SHIFT: ["System wake-up", "系统唤醒"],
  PREFIX_DRIFT_OTHER: ["Prefix drift", "前缀变化"],
};
const causeName = (cause, lang) => causeLabels[cause]?.[lang === "zh" ? 1 : 0] ?? cause;
const pct = (r) => Math.max(0, Math.min(100, 100 * r));

export function digestMarkdown(d, { lang = "en", startupAudit = null } = {}) {
  const zh = lang === "zh";
  const lines = [
    zh ? `# AGY Relay · 近 ${d.days} 天会话周报` : `# AGY Relay · ${d.days}-day session digest`,
    "", `${d.dailyBuckets[0]?.date ?? ""} – ${d.dailyBuckets.at(-1)?.date ?? ""} (UTC)`, "",
    `- ${d.sessionCount} ${zh ? "会话" : "sessions"} · ${d.totalSteps} ${zh ? "步" : "steps"}`,
    `- ${zh ? "活跃" : "Active"} ${seconds(d.totalActiveSec)} · ${zh ? "模型" : "Model"} ${seconds(d.totalModelSec)} · ${zh ? "工具" : "Tools"} ${seconds(d.totalToolSec)}`,
    `- ${zh ? "加权缓存命中" : "KV-Cache hit"} ${percent(d.weightedCacheHitRate)} · ${zh ? "峰值" : "Peak"} ${count(d.peakContextTokens)} · ${zh ? "破冰" : "Breaks"} ${d.totalColdBreaks} (−${count(d.totalWastedTokens)})`,
  ];
  const b = startupAudit?.budget?.budgetPct;
  if (Number.isFinite(b)) lines.push(`- ${zh ? "启动预算" : "Startup budget"} ${fixed(b)}%`);
  if (d.causeBreakdown.length) {
    lines.push("", zh ? "## 破冰归因" : "## Cold-break causes", "");
    for (const c of d.causeBreakdown) lines.push(`- ${causeName(c.cause, lang)} × ${c.count} · −${count(c.wastedTokens)} (${percent(c.share)})`);
  }
  return lines.join("\n") + "\n";
}

function trendSvg(buckets) {
  const n = buckets.length || 1;
  const maxPeak = buckets.reduce((m, b) => Math.max(m, b.peakContextTokens), 1e4);
  const w = 540, h = 154, plotH = 120, step = w / n, bw = Math.max(5, Math.min(24, step * 0.54));
  const bars = [], pts = [], labels = [];
  const stride = n > 14 ? 5 : 1;
  buckets.forEach((b, i) => {
    const cx = i * step + step / 2;
    const bh = b.sessions ? Math.max(4, (b.peakContextTokens / maxPeak) * plotH) : 2;
    const cls = b.sessions ? (b.coldBreaks ? "d-bar warn" : "d-bar") : "d-bar empty";
    bars.push(`<rect class="${cls}" x="${(cx - bw / 2).toFixed(1)}" y="${(132 - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="3"><title>${b.date} · ${compact(b.peakContextTokens)} · ${percent(b.cacheHitRate)}</title></rect>`);
    if (b.sessions) pts.push([cx.toFixed(1), (132 - b.cacheHitRate * plotH).toFixed(1)]);
    if (i % stride === 0 || i === n - 1) labels.push(`<text x="${cx.toFixed(1)}" y="150" text-anchor="middle">${b.date.slice(5)}</text>`);
  });
  return `<svg class="digest-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Daily trend">${bars.join("")}${pts.length > 1 ? `<polyline class="d-hit" points="${pts.map((p) => p.join(",")).join(" ")}" fill="none"/>` : ""}${pts.map(([x, y]) => `<circle class="d-dot" cx="${x}" cy="${y}" r="2.8"/>`).join("")}${labels.join("")}</svg>`;
}

export function digestView(state, t) {
  const { digest: d, digestDays, digestLoading, lang } = state;
  const head = `<div class="digest-head"><div class="seg" role="group">
    <button type="button" data-days="7" aria-pressed="${digestDays === 7}">${t.days7}</button>
    <button type="button" data-days="30" aria-pressed="${digestDays === 30}">${t.days30}</button></div>
    <div class="actions">${button("export-card", t.exportPng, "download", d ? "" : "disabled", "primary")}${button("copy-digest", t.copyDigest, "copy", d ? "" : "disabled")}</div></div>`;
  if (digestLoading && !d) return `${head}<section class="card status-card" role="status"><span class="loading-dot"></span><p>${t.loading}</p></section>`;
  if (!d || !d.sessionCount) return `${head}<section class="card status-card">${icon("digest")}<h2>${t.digestEmpty}</h2></section>`;
  const tot = d.totalActiveSec + d.totalBgWaitSec || 1;
  const stack = `<div class="stack" aria-hidden="true"><span class="violet" data-fill="${pct(d.totalModelSec / tot)}"></span><span class="green" data-fill="${pct(d.totalToolSec / tot)}"></span><span class="gold" data-fill="${pct(d.totalBgWaitSec / tot)}"></span></div>`;
  const causes = d.causeBreakdown.length ? `<div class="cause-bars">${d.causeBreakdown.map((c) => `<div><div class="cause-meta"><strong>${escape(causeName(c.cause, lang))}</strong><span>×${c.count} · −${compact(c.wastedTokens)} (${percent(c.share)})</span></div><div class="meter"><span class="red" data-fill="${pct(c.share)}"></span></div></div>`).join("")}</div>` : `<p class="empty">${t.noBreaks}</p>`;
  const tops = d.topSessions.length ? `<div class="top-list">${d.topSessions.map((s) => `<button type="button" class="top-row" data-open-session="${escape(s.conversationId)}"><span class="top-title">${escape(s.title || s.conversationId)}</span><span class="top-stats">${badge(`${compact(s.peakContextTokens)} ${t.tokens}`, "violet")}${badge(percent(s.overallCacheHitRate), "green")}${s.coldBreakCount ? badge(`−${compact(s.wastedTokens)}`, "red") : ""}<small>${t.digestInspect} →</small></span></button>`).join("")}</div>` : `<p class="empty">${t.noSessions}</p>`;
  return `${head}<div class="kpis">
    <article class="card kpi green"><div class="kpi-label">${icon("shield")}<h2>${t.hitRate}</h2></div><div class="kpi-value">${percent(d.weightedCacheHitRate)}</div><div class="meter"><span class="green" data-fill="${pct(d.weightedCacheHitRate)}"></span></div><p>${count(d.sessionCount)} ${t.digestSessions} · ${count(d.totalSteps)} ${t.digestSteps}</p></article>
    <article class="card kpi red"><div class="kpi-label">${icon("alert")}<h2>${t.waste}</h2></div><div class="kpi-value">${d.totalWastedTokens ? "−" : ""}${compact(d.totalWastedTokens)} <small>${t.tokens}</small></div><div class="meter"><span class="red" data-fill="${pct(d.totalColdBreaks / Math.max(1, d.totalSteps))}"></span></div><p>${count(d.totalColdBreaks)} ${t.coldBreaks} · ${t.peak} ${compact(d.peakContextTokens)}</p></article>
    <article class="card kpi violet"><div class="kpi-label">${icon("clock")}<h2>${t.activeTime}</h2></div><div class="kpi-value">${seconds(d.totalActiveSec)}</div>${stack}<p>${t.modelWait} ${seconds(d.totalModelSec)} · ${t.toolExec} ${seconds(d.totalToolSec)}</p></article>
  </div>
  <div class="xray-grid">
    <section class="card"><div class="card-heading"><h2>${t.digestTrend}</h2><p>${t.digestTrendIntro}</p></div>${trendSvg(d.dailyBuckets)}</section>
    <section class="card"><div class="card-heading"><h2>${t.digestCauses}</h2></div>${causes}</section>
  </div>
  <section class="card top-card"><div class="card-heading"><h2>${t.digestTop}</h2></div>${tops}</section>`;
}

export function buildShareCardSvg(d, { lang = "en", theme = "dark", startupAudit = null } = {}) {
  const zh = lang === "zh";
  const c = theme === "light"
    ? { bg: "#f8f5ef", card: "#fff", line: "#ded5c7", fg: "#1c1714", sub: "#5a4f45", acc: "#b86f10", lil: "#7055a5", sag: "#3f722b", ros: "#a6375b", well: "#efe8dd" }
    : { bg: "#0f0b07", card: "#181310", line: "#302922", fg: "#f4ede6", sub: "#b7a99d", acc: "#e2a044", lil: "#9b8bc4", sag: "#7fb069", ros: "#c9738f", well: "#241e19" };
  const R = (x, y, w, h, r, f, s = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}"${s ? ` stroke="${s}"` : ""}/>`;
  const T = (x, y, txt, f, sz, w = 600, a = "") => `<text x="${x}" y="${y}" fill="${f}" font-size="${sz}" font-weight="${w}"${a ? ` text-anchor="${a}"` : ""}>${txt}</text>`;
  const buckets = d.dailyBuckets;
  const maxP = buckets.reduce((m, b) => Math.max(m, b.peakContextTokens), 1e4);
  const step = 620 / Math.max(1, buckets.length), bw = Math.max(6, Math.min(28, step * 0.62));
  const bars = buckets.map((b, i) => {
    const bh = b.sessions ? Math.max(6, Math.round((b.peakContextTokens / maxP) * 140)) : 4;
    return R(Math.round(78 + i * step + (step - bw) / 2), 472 - bh, bw.toFixed(1), bh, 4, !b.sessions ? c.well : b.coldBreaks ? c.ros : c.lil);
  }).join("");
  const causes = d.causeBreakdown.slice(0, 3).map((item, idx) => {
    const y = 362 + idx * 48;
    return T(760, y, escape(causeName(item.cause, lang)), c.fg, 16) +
      T(1110, y, `×${item.count} · −${compact(item.wastedTokens)}`, c.sub, 14, 500, "end") +
      R(760, y + 10, 350, 8, 4, c.well) + R(760, y + 10, Math.max(8, Math.round(350 * item.share)), 8, 4, c.ros);
  }).join("");
  const bp = startupAudit?.budget?.budgetPct;
  const kpis = [
    [zh ? "加权缓存命中率" : "KV-CACHE HIT", percent(d.weightedCacheHitRate), c.sag],
    [zh ? "缓存中断浪费" : "BREAK WASTE", `${d.totalWastedTokens ? "−" : ""}${compact(d.totalWastedTokens)}`, c.ros],
    [zh ? "活跃工程耗时" : "ACTIVE TIME", seconds(d.totalActiveSec), c.lil],
    [zh ? "启动定制预算" : "STARTUP BUDGET", Number.isFinite(bp) ? `${fixed(bp)}%` : "—", c.acc],
  ].map(([l, v, t], i) => R(56 + i * 276, 142, 260, 122, 14, c.card, c.line) + T(78 + i * 276, 176, l, c.sub, 13) + T(78 + i * 276, 232, escape(v), t, 40, 700)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="0"><stop offset="0%" stop-color="${c.lil}"/><stop offset="45%" stop-color="${c.acc}"/><stop offset="100%" stop-color="${c.sag}"/></linearGradient></defs>${R(0, 0, 1200, 630, 0, c.bg)}${R(0, 0, 1200, 6, 0, "url(#g)")}<g font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif">${T(56, 72, `AGY RELAY · ${d.days}D DIGEST`, c.acc, 16, 700)}${T(56, 114, zh ? "Antigravity 会话性能与缓存战报" : "Antigravity Cache &amp; Latency Digest", c.fg, 34, 700)}${T(1144, 72, escape(`${buckets[0]?.date ?? ""} – ${buckets.at(-1)?.date ?? ""} UTC`), c.sub, 15, 500, "end")}${T(1144, 106, `${count(d.sessionCount)} ${zh ? "会话" : "sessions"} · ${count(d.totalSteps)} ${zh ? "步" : "steps"} · ${zh ? "峰值" : "Peak"} ${compact(d.peakContextTokens)}`, c.sub, 15, 500, "end")}${kpis}${R(56, 286, 664, 236, 14, c.card, c.line)}${T(78, 320, zh ? "每日上下文峰值分布" : "Daily Peak Context", c.fg, 18, 650)}${bars}${T(78, 502, escape(buckets[0]?.date ?? ""), c.sub, 13, 500)}${T(698, 502, escape(buckets.at(-1)?.date ?? ""), c.sub, 13, 500, "end")}${R(738, 286, 406, 236, 14, c.card, c.line)}${T(760, 320, zh ? "主要破冰归因" : "Top Cold-Break Causes", c.fg, 18, 650)}${causes || T(760, 390, zh ? "0 次缓存中断 · 全程高命中" : "Zero cold breaks recorded", c.sag, 18)}<line x1="56" y1="556" x2="1144" y2="556" stroke="${c.line}"/>${T(56, 592, "Standard Sandboxed · 0 .asar · 0 CDP · 0 Telemetry", c.sub, 15, 500)}${T(1144, 592, "github.com/QuasarForge-boy/agy-relay", c.acc, 15, 650, "end")}</g></svg>`;
}

export async function exportShareCardPng(d, opts) {
  const svgUrl = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(buildShareCardSvg(d, opts));
  const dl = (href, name) => {
    const a = document.createElement("a");
    a.href = href;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
  };
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = svgUrl; });
    const cv = document.createElement("canvas");
    cv.width = 1200;
    cv.height = 630;
    cv.getContext("2d").drawImage(img, 0, 0, 1200, 630);
    dl(cv.toDataURL("image/png"), `agy-relay-digest-${d.days}d.png`);
    return "png";
  } catch {
    dl(svgUrl, `agy-relay-digest-${d.days}d.svg`);
    return "svg";
  }
}
