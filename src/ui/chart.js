import { compact, count, escape, percent } from "./elements.js";

export function mountChart(container, cache, t) {
  const { timeline, watermarks } = cache;
  const tooltip = container.querySelector(".chart-tooltip");
  const canvas = container.querySelector(".chart-canvas");
  let width = 0;

  function draw() {
    const nextWidth = Math.floor(canvas.clientWidth);
    if (!nextWidth || nextWidth === width) return;
    width = nextWidth;
    const height = width > 500 ? 270 : 224;
    const left = 36;
    const right = width - 38;
    const top = 18;
    const bottom = height - 32;
    const ceiling = Math.max(watermarks.maxWindow, watermarks.compactRiskLine, cache.peakContextTokens);
    const x = (index) => timeline.length === 1 ? (left + right) / 2 : left + index * (right - left) / (timeline.length - 1);
    const y = (ratio) => bottom - ratio * (bottom - top);
    const point = (level, index) => `${x(index)},${y(level)}`;
    const context = timeline.map(({ totalContext }, index) => point(totalContext / ceiling, index)).join(" ");
    const hits = timeline.map(({ cacheHitRate }, index) => point(cacheHitRate, index)).join(" ");
    const grid = (level) => `<line x1="${left}" y1="${level}" x2="${right}" y2="${level}"/>`;
    const threshold = (limit, label, color) => {
      const level = y(limit / ceiling);
      return `<g class="threshold ${color}">${grid(level)}<text x="${left - 6}" y="${level + 3}" text-anchor="end"><title>${label}</title>${compact(limit)}</text>${width >= 520 ? `<text x="${right - 5}" y="${level - 5}" text-anchor="end">${label}</text>` : ""}</g>`;
    };
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => `<g class="chart-grid">${grid(y(ratio))}<text x="${right + 6}" y="${y(ratio) + 3}">${ratio * 100}%</text></g>`).join("");
    const maxLabels = Math.max(2, Math.floor((right - left) / 43));
    // Round evenly spaced positions while keeping the first and last sample labels.
    const labelCount = Math.min(timeline.length, maxLabels);
    const labelIndices = new Set(Array.from({ length: labelCount }, (_, index) =>
      labelCount === 1 ? 0 : Math.round(index * (timeline.length - 1) / (labelCount - 1))));
    const last = timeline.length - 1;
    const markers = timeline.map((entry, index) => {
      const px = x(index);
      const py = y(entry.totalContext / ceiling);
      const hit = y(entry.cacheHitRate);
      const start = index === 0 ? left - 8 : (x(index - 1) + px) / 2;
      const end = index === last ? right + 8 : (px + x(index + 1)) / 2;
      const label = `${t.step} ${entry.stepIndex}, ${entry.model || t.unknown}, ${t.context} ${count(entry.totalContext)}, ${t.hitRate} ${percent(entry.cacheHitRate)}${entry.breakCause ? `, ${entry.breakCause}` : ""}`;
      return `<g class="chart-point${timeline.length === 1 ? " only-point" : ""}">
          <line class="crosshair" x1="${px}" y1="${top}" x2="${px}" y2="${bottom}"/>
          <circle class="hit-marker" cx="${px}" cy="${hit}" r="3.25"/>
          <circle class="context-marker${entry.breakCause ? " break-marker" : ""}" cx="${px}" cy="${py}" r="${entry.breakCause ? 4.4 : 3.25}"/>
          <rect class="chart-target" x="${start}" y="${top - 6}" width="${end - start}" height="${bottom - top + 12}" tabindex="0" aria-label="${escape(label)}" data-point="${index}"/>
        </g>`;
    }).join("");

    canvas.innerHTML = `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="group" aria-label="${t.contextChart}">
      <defs>
        <linearGradient id="context-fill" x2="0" y2="1"><stop class="area-start" offset="0%"/><stop class="area-end" offset="100%"/></linearGradient>
        <linearGradient id="curve" x1="0" y1="0" x2="1" y2="0"><stop stop-color="var(--silver)" offset="0%"/><stop stop-color="var(--glow)" offset="55%"/><stop stop-color="var(--amber)" offset="100%"/></linearGradient>
      </defs>
      ${ticks}
      <text class="step-tick" x="${left - 6}" y="${top + 3}" text-anchor="end">${compact(ceiling)}</text>
      <text class="step-tick" x="${left - 6}" y="${bottom + 3}" text-anchor="end">0</text>
      ${threshold(watermarks.costTierLine, t.threshold200, "silver")}
      ${threshold(watermarks.ttftWarnLine, t.threshold260, "gold")}
      ${threshold(watermarks.compactRiskLine, t.threshold400, "red")}
      <polygon class="context-area" points="${x(0)},${bottom} ${context} ${x(last)},${bottom}"/>
      <polyline class="context-line" points="${context}"/>
      <polyline class="hit-line" points="${hits}"/>
      ${markers}
    </svg>`;
    const ruler = container.querySelector(".ruler");
    ruler.innerHTML = `<svg viewBox="0 0 ${width} 32" width="${width}" height="32">
      ${timeline.map((entry, index) => `<g data-tick="${index}" class="${entry.breakCause ? "cold" : ""}">
        <path d="M${x(index)} 1v${labelIndices.has(index) ? 9 : 4}"/>
        ${labelIndices.has(index) ? `<text x="${x(index)}" y="24" text-anchor="middle">${entry.stepIndex}</text>` : ""}
      </g>`).join("")}</svg>`;
    tooltip.hidden = true;
    for (const target of canvas.querySelectorAll(".chart-target")) {
      const index = Number(target.dataset.point);
      const entry = timeline[index];
      const show = () => {
        canvas.querySelector(".chart-point.active")?.classList.remove("active");
        target.parentElement.classList.add("active");
        ruler.querySelector(".active")?.classList.remove("active");
        ruler.querySelector(`[data-tick="${index}"]`).classList.add("active");
        tooltip.innerHTML = `<strong>${t.step} ${entry.stepIndex} <span>${escape(entry.model || t.unknown)}</span></strong>
          <div>${t.context} <b>${count(entry.totalContext)}</b></div>
          <div>${t.hitRate} <b>${percent(entry.cacheHitRate)}</b></div>
          ${entry.breakCause ? `<code>${escape(entry.breakCause)}</code>` : ""}`;
        tooltip.hidden = false;
        const tooltipWidth = tooltip.offsetWidth;
        const offset = x(index) + 14 + tooltipWidth <= width ? x(index) + 14 : x(index) - tooltipWidth - 14;
        tooltip.style.left = `${Math.max(0, offset)}px`;
      };
      const hide = () => {
        target.parentElement.classList.remove("active");
        ruler.querySelector(".active")?.classList.remove("active");
        tooltip.hidden = true;
      };
      target.addEventListener("pointerenter", show);
      target.addEventListener("pointerleave", () => { if (document.activeElement !== target) hide(); });
      target.addEventListener("click", show);
      target.addEventListener("focus", show);
      target.addEventListener("blur", hide);
      target.addEventListener("keydown", (event) => {
        if (event.key === "Escape") hide();
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
          event.preventDefault();
          canvas.querySelector(`[data-point="${index + (event.key === "ArrowRight" ? 1 : -1)}"]`)?.focus();
        }
      });
    }
  }

  draw();
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  return () => observer.disconnect();
}
