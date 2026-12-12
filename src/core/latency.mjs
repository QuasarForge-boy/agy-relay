import { redactSecretsText } from "./redaction.mjs";

function secondsBetween(start, end) {
  return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, (end - start) / 1000) : 0;
}

function coveredSeconds(intervals) {
  const sorted = intervals.sort(([left], [right]) => left - right);
  let seconds = 0;
  let lastEnd = -Infinity;
  for (const [start, end] of sorted) {
    seconds += secondsBetween(Math.max(start, lastEnd), end);
    lastEnd = Math.max(lastEnd, end);
  }
  return seconds;
}

function toolInterval(step, next, turnStart, nextUserTime) {
  const start = step.durationSec !== null || !Number.isFinite(step.timestampMs)
    ? step.toolStartMs
    : step.timestampMs;
  if (!Number.isFinite(start)) return null;
  const durationSec = step.durationSec ?? Math.min(600, secondsBetween(start, next?.timestampMs));
  return [
    Number.isFinite(turnStart) ? Math.max(start, turnStart) : start,
    Math.min(start + durationSec * 1000, nextUserTime),
  ];
}

function addToolTime(stats, name, duration) {
  const tool = stats.get(name) ?? { name, count: 0, totalSec: 0, maxSec: 0 };
  tool.count += 1;
  tool.totalSec += duration;
  tool.maxSec = Math.max(tool.maxSec, duration);
  stats.set(name, tool);
}

function measureTurn(steps, first, after, stats) {
  const user = steps[first];
  const start = user.timestampMs;
  const nextUser = steps[after]?.timestampMs;
  const cutoff = Number.isFinite(nextUser) ? nextUser : Infinity;
  let activeEnd = start;
  let pendingTools = [];
  const intervals = [];
  let bgWaitSec = 0;

  for (let index = first + 1; index < after; index += 1) {
    const step = steps[index];
    if (step.type === "SYSTEM_MESSAGE") {
      if (Number.isFinite(step.timestampMs) && Number.isFinite(activeEnd) && step.timestampMs > activeEnd) {
        const capped = Math.min(step.timestampMs, cutoff);
        const gap = secondsBetween(activeEnd, capped);
        if (gap >= 5) {
          bgWaitSec += gap;
          activeEnd = capped;
        }
      }
      continue;
    }
    if (step.type !== "PLANNER_RESPONSE" && step.type !== "GENERIC") continue;
    if (Number.isFinite(step.timestampMs)) {
      activeEnd = Math.max(Number.isFinite(activeEnd) ? activeEnd : -Infinity,
        Math.min(step.timestampMs, cutoff));
    }
    if (step.type === "PLANNER_RESPONSE") {
      if (Number.isFinite(step.completedMs)) {
        activeEnd = Math.max(Number.isFinite(activeEnd) ? activeEnd : -Infinity,
          Math.min(step.completedMs, cutoff));
      }
      pendingTools = step.toolCalls.map((tool) => tool.name);
      continue;
    }

    let name = step.toolName;
    if (name) {
      const pendingIndex = pendingTools.indexOf(name);
      if (pendingIndex >= 0) pendingTools.splice(pendingIndex, 1);
    } else {
      name = pendingTools.shift() || "unknown";
    }
    const interval = toolInterval(step, steps[index + 1], start, cutoff);
    if (interval) {
      intervals.push(interval);
      activeEnd = Math.max(Number.isFinite(activeEnd) ? activeEnd : -Infinity, interval[1]);
    }
    const duration = interval ? secondsBetween(...interval) : 0;
    addToolTime(stats, redactSecretsText(name).text, duration);
  }

  const toolSec = coveredSeconds(intervals);
  const modelSec = Math.max(0, secondsBetween(start, activeEnd) - toolSec - bgWaitSec);
  return {
    stepIndex: user.stepIndex,
    createdAt: Number.isFinite(start) ? user.createdAt : null,
    modelSec,
    toolSec,
    bgWaitSec,
    userIdleSec: secondsBetween(activeEnd, nextUser),
    activeSec: modelSec + toolSec,
  };
}

export function analyzeLatency(steps) {
  const turns = [];
  const stats = new Map();
  const culprits = [];
  let first = -1;
  let previous;

  for (const [index, step] of steps.entries()) {
    if (step.type === "USER_INPUT") {
      if (first >= 0) turns.push(measureTurn(steps, first, index, stats));
      first = index;
    }
    if (step.type !== "PLANNER_RESPONSE" || step.totalContext <= 0) continue;
    if (previous && step.totalContext > previous.totalContext) {
      culprits.push({
        stepIndex: step.stepIndex,
        prevStepIndex: previous.stepIndex,
        deltaContext: step.totalContext - previous.totalContext,
        toolNames: [...new Set(previous.toolCalls.map(({ name }) => redactSecretsText(name).text))],
      });
    }
    previous = step;
  }
  if (first >= 0) turns.push(measureTurn(steps, first, steps.length, stats));

  const totals = { modelSec: 0, toolSec: 0, bgWaitSec: 0, userIdleSec: 0, activeSec: 0 };
  for (const turn of turns) {
    for (const key of Object.keys(totals)) totals[key] += turn[key];
  }
  const slowestTools = [...stats.values()]
    .sort((left, right) => right.totalSec - left.totalSec || right.maxSec - left.maxSec)
    .slice(0, 8)
    .map((tool) => ({ ...tool, avgSec: tool.totalSec / tool.count }));
  const bloatCulprits = culprits.sort((left, right) => right.deltaContext - left.deltaContext).slice(0, 8);

  return { turns, totals, slowestTools, bloatCulprits };
}
