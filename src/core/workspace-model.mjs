import { safeDirectory, SELF_PLUGIN_ID } from "./preset-model.mjs";
import { shareableText } from "./redaction.mjs";

const hints = {
  harmonyos: [/harmony|ohos|hm-pack|arkui|arkcli|deveco|鸿蒙/, "dev"],
  video: [/video|remotion|视频/, "creative"],
  creative: [/creative|blender|comfy|media|image|创意/, "creative"],
  design: [/design|stitch|figma|tailwind|canva|设计/, "creative"],
  web: [/web|frontend|browser|vite|next|nuxt|astro|前端/, "browser", "dev"],
  python: [/python|pyproject|django|flask/, "dev"],
  node: [/node|javascript|typescript|coding|code|dev|开发/, "dev"],
};

// Treat only '*' as special. Literal segments avoid regex backtracking on user patterns.
function matches(pattern, text) {
  const parts = pattern.toLowerCase().split("*");
  if (parts.length === 1) return text.includes(parts[0]);
  const first = parts.shift(), last = parts.pop();
  if (!text.startsWith(first) || !text.endsWith(last)) return false;
  let cursor = first.length;
  for (const part of parts) {
    const index = text.indexOf(part, cursor);
    if (index < 0) return false;
    cursor = index + part.length;
  }
  return cursor <= text.length - last.length;
}

export function rankPresets({ workspaceLabel, entries, signals }, presetState, startupAudit) {
  const installed = (startupAudit?.plugins ?? []).filter((p) => safeDirectory(p.directory));
  const categories = new Map(installed.map((p) => [p.directory, p.category]));
  const targets = [workspaceLabel, ...entries].filter(Boolean).map((s) => s.toLowerCase());
  const candidates = [];
  for (const preset of presetState?.presets ?? []) {
    const { id, name, plugins, matchers = [] } = preset;
    const explicit = matchers.some((pattern) => targets.some((target) => matches(pattern, target)));
    const text = [id, name, ...plugins].join(" ").toLowerCase();
    const tags = plugins.map((directory) => categories.get(directory));
    const hits = [];
    let score = 0;
    for (const signal of signals) {
      if (!Object.hasOwn(hints, signal)) continue;
      const [keyword, ...related] = hints[signal];
      const points = keyword.test(text) ? 4 : related.some((category) => tags.includes(category)) ? 1 : 0;
      if (points) hits.push(signal);
      score += points;
    }
    if (!explicit && !score) continue;
    candidates.push({
      id: shareableText(id), name: shareableText(name), score, confidence: explicit ? "high" : "medium",
      reason: explicit ? "Matched a workspace pattern." : "Detected " + hits.join(", ") + ".",
    });
  }
  candidates.sort((a, b) => a.confidence === b.confidence ? b.score - a.score : a.confidence === "high" ? -1 : 1);
  const best = candidates[0];
  const selected = best && presetState.presets.find((p) => p.id === best.id);
  const enabled = new Set([SELF_PLUGIN_ID, ...(presetState?.pinnedPlugins ?? []), ...(selected?.plugins ?? [])]);
  return {
    workspaceLabel, signals, recommendedPresetId: best?.id ?? null, recommendedPresetName: best?.name ?? null,
    reason: best?.reason ?? "No matching preset.", confidence: best?.confidence ?? "none",
    alreadyActive: Boolean(selected) && installed.every((p) => p.enabled === enabled.has(p.directory)),
    candidates,
  };
}
