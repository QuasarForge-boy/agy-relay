const paths = {
  pin: '<path d="M10 2l8 8-3 .4-4 3.2-1 3-7-7 3-1 3.2-4ZM7 13l-5 5"/>',
  edit: '<path d="m3 13 10-10a2 2 0 0 1 3 3L6 16l-4 1Zm8-8 3 3"/>',
  trash: '<path d="M3 5h14M8 3h4M5 5l1 12h8l1-12M9 8v6m3-6v6"/>',
  clock: '<circle cx="10" cy="10" r="7.5"/><path d="M10 5v5l3 2"/>',
  tools: '<path d="m6 5-4 5 4 5m8-10 4 5-4 5M12 3 8 17"/>',
  growth: '<path d="m2 15 6-6 3 3 7-8m-6 0h6v6"/>',
  wait: '<path d="M4 3h12M4 17h12M6 3v3l8 8v3M6 17v-3l8-8V3"/>',
  relay: '<path d="M3 10c0-3 2.4-5.5 5.5-5.5H17m-3-3 3 3-3 3M17 10c0 3-2.4 5.5-5.5 5.5H3m3 3-3-3 3-3"/>',
  xray: '<path d="M2 10h4l2.5-6 3 12 2.5-6H18"/>',
  latency: '<path d="M3 15h14M5 11h3V5H5zm6 0h4V3h-4z"/>',
  handoff: '<path d="M3 10h13m-6-5 6 5-6 5"/>',
  diet: '<path d="m10 2 7 4v8l-7 4-7-4V6zm0 8 7-4m-7 4L3 6m7 4v8"/>',
  sun: '<circle cx="10" cy="10" r="3.5"/><path d="M10 1.5v2m0 13v2M1.5 10h2m13 0h2M4 4l1.5 1.5m9 9L16 16m0-12-1.5 1.5m-9 9L4 16"/>',
  moon: '<path d="M16.9 12.4A7.4 7.4 0 0 1 7.6 3.1a7.4 7.4 0 1 0 9.3 9.3Z"/>',
  refresh: '<path d="M16.4 7.7a6.8 6.8 0 1 0 .1 4.1M16.5 3.5V8H12"/>',
  chevron: '<path d="m6 8 4 4 4-4"/>',
  copy: '<rect x="7" y="6" width="9.5" height="11" rx="1.5"/><path d="M12 3H5a1.5 1.5 0 0 0-1.5 1.5V13"/>',
  spark: '<path d="m10 2 1.7 6.3L18 10l-6.3 1.7L10 18l-1.7-6.3L2 10l6.3-1.7Z"/>',
  alert: '<path d="m10 3 8 14H2Zm0 5v3m0 3h.01"/>',
  check: '<path d="m4 10 4 4 8-8"/>',
  shield: '<path d="m10 2 6 3v5c0 4-6 8-6 8s-6-4-6-8V5zm-2.5 8 1.8 1.8 3.2-3.3"/>',
  digest: '<rect x="3" y="3.5" width="14" height="13" rx="2"/><path d="M6.5 13v-3.5m3.5 3.5V7m3.5 6v-4.5"/>',
  search: '<circle cx="9" cy="9" r="5.5"/><path d="m13.2 13.2 3.8 3.8"/>',
  info: '<circle cx="10" cy="10" r="7.5"/><path d="M10 9v4.5M10 6.5h.01"/>',
  download: '<path d="M10 3v9.5m0 0-3.5-3.5M10 12.5l3.5-3.5M4 15.5h12"/>',
  upload: '<path d="M10 12.5V3m0 0L6.5 6.5M10 3l3.5 3.5M4 15.5h12"/>',
  layers: '<path d="m10 3 7 4-7 4-7-4zm-7 7.5 7 4 7-4M3 14l7 4 7-4"/>',
  close: '<path d="m5.5 5.5 9 9m0-9-9 9"/>',
  eye: '<path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10Z"/><circle cx="10" cy="10" r="2.2"/>',
  eyeOff: '<path d="M3 3l14 14M8.5 5.2A7.8 7.8 0 0 1 10 5c5 0 8 5 8 5a13 13 0 0 1-2.6 3.1M5.4 6.9A13 13 0 0 0 2 10s3 5 8 5c1 0 2-.2 2.9-.5"/>',
  home: '<path d="M3 9.5 10 3l7 6.5M5 8v8.5h10V8"/>',
  folder: '<path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h3.5l1.6 1.8H16A1.5 1.5 0 0 1 17.5 7.3v7.2A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5Z"/>',
  file: '<path d="M5 2.5h6.5L15.5 6.5v11H5z"/><path d="M11.5 2.5v4h4"/>',
  bolt: '<path d="M11 2.5 4.8 11h4.7L9 17.5 15.2 9h-4.7Z"/>',
  film: '<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M7 4v12M13 4v12M3 8h4M3 12h4M13 8h4M13 12h4"/>',
  palette: '<circle cx="10" cy="10" r="7"/><circle cx="7.5" cy="8" r=".8" fill="currentColor"/><circle cx="12" cy="7.5" r=".8" fill="currentColor"/><circle cx="13" cy="11.5" r=".8" fill="currentColor"/><circle cx="8" cy="12.5" r=".8" fill="currentColor"/>',
  phone: '<rect x="6" y="2.5" width="8" height="15" rx="1.8"/><path d="M9 14.8h2"/>',
};

const sceneGlyphMap = { "⚡": "bolt", "🎬": "film", "🎨": "palette", "📱": "phone", "📄": "file", "🔍": "search", "🛠️": "tools", "📚": "layers" };

export function sceneGlyph(rawIcon, id = "") {
  const byEmoji = sceneGlyphMap[rawIcon];
  if (byEmoji) return icon(byEmoji);
  const k = String(id).toLowerCase();
  if (/video|remotion|3d|media/.test(k)) return icon("film");
  if (/design|ui|front|creative/.test(k)) return icon("palette");
  if (/mobile|harmony|android/.test(k)) return icon("phone");
  if (/office|doc|mail/.test(k)) return icon("file");
  if (/debug|web|browser|audit/.test(k)) return icon("search");
  if (/minimal|code|fast/.test(k)) return icon("bolt");
  return icon("layers");
}

export function icon(name) {
  return `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}

const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => entities[char]);
const number = new Intl.NumberFormat("en-US");
const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const milliseconds = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
export const count = (value) => number.format(value);
export const fixed = (value) => value.toFixed(1);
export const compact = (value) => value >= 1000 ? `${decimal.format(value / 1000)}K` : count(value);
export const percent = (ratio) => `${fixed(ratio * 100)}%`;
export const seconds = (value) => `${decimal.format(value)}s`;
export const exactSeconds = (value) => `${milliseconds.format(value)}s`;
export const kb = (value) => `${fixed(value / 1024)} KB`;
export const badge = (label, color = "neutral") => `<span class="badge ${color}">${label}</span>`;
export const button = (id, label, glyph, attrs = "", variant = "") => `<button type="button" id="${id}" class="button ${variant}" ${attrs}>${icon(glyph)}<span>${label}</span></button>`;
