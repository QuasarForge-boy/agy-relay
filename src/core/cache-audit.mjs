import { redactSecretsText } from "./redaction.mjs";

export const DEFAULT_WATERMARKS = Object.freeze({
  maxWindow: 512000,
  costTierLine: 200000,
  ttftWarnLine: 260000,
  compactRiskLine: 400000,
});

export function evaluateAlert(cache, { prevBreakCount = 0 } = {}) {
  const { latestContextTokens, coldBreakCount, breaks } = cache;
  if (latestContextTokens >= 360000) {
    return { level: "critical", code: "near_compaction_400k", latestContextTokens, threshold: 400000 };
  }
  if (latestContextTokens >= 260000) {
    return { level: "warning", code: "soft_260k", latestContextTokens, threshold: 260000 };
  }
  const latestBreak = breaks?.at(-1);
  if (coldBreakCount > prevBreakCount && latestBreak?.wastedTokens >= 30000) {
    return { level: "warning", code: "new_cold_break", latestContextTokens, latestBreak };
  }
  return { level: "none", code: "ok", latestContextTokens };
}

function breakCause(previous, current, gapSeconds, systemMessageBetween) {
  if (current.totalContext < previous.totalContext * 0.72) return "COMPACTION_RESET";
  if (previous.model && current.model && previous.model !== current.model) return "MODEL_SWITCH";
  if (gapSeconds >= 300) return "TTL_IDLE_EXPIRE";
  if (systemMessageBetween) return "SYSTEM_WAKEUP_SHIFT";
  return "PREFIX_DRIFT_OTHER";
}

export function auditCache(steps, watermarks = {}) {
  const thresholds = { ...DEFAULT_WATERMARKS, ...watermarks };
  const breaks = [];
  const timeline = [];
  let totalUncachedInput = 0;
  let totalCacheRead = 0;
  let totalOutput = 0;
  let peakContextTokens = 0;
  let totalWastedTokens = 0;
  let previous;
  let latestSystemStep = -Infinity;

  for (const step of steps) {
    if (step.type === "SYSTEM_MESSAGE") latestSystemStep = step.stepIndex;
    if (step.type !== "PLANNER_RESPONSE" || step.totalContext <= 0) continue;
    const { stepIndex, createdAt, uncachedInput, cacheRead, totalContext, cacheHitRate, outputTokens } = step;
    let cacheBreak = null;
    const lostContext = (previous?.totalContext ?? 0) - cacheRead;
    if (previous?.totalContext >= 4000 && cacheRead < previous.totalContext * 0.82 && lostContext >= 3000) {
      const deltaSeconds = (step.timestampMs - previous.timestampMs) / 1000;
      const gapSeconds = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
      const wastedTokens = Math.max(0, Math.min(uncachedInput, lostContext));
      const systemMessageBetween = latestSystemStep > previous.stepIndex && latestSystemStep < stepIndex;
      cacheBreak = {
        prevStepIndex: previous.stepIndex,
        stepIndex,
        cause: breakCause(previous, step, gapSeconds, systemMessageBetween),
        gapSeconds,
        wastedTokens,
        previousContextTokens: previous.totalContext,
        contextTokens: totalContext,
        cacheRead,
      };
      breaks.push(cacheBreak);
      totalWastedTokens += wastedTokens;
    }
    timeline.push({
      stepIndex,
      createdAt: Number.isFinite(step.timestampMs) ? createdAt : null,
      model: redactSecretsText(step.model).text,
      uncachedInput,
      cacheRead,
      totalContext,
      cacheHitRate,
      outputTokens,
      breakCause: cacheBreak?.cause ?? null,
    });
    totalUncachedInput += uncachedInput;
    totalCacheRead += cacheRead;
    totalOutput += outputTokens;
    peakContextTokens = Math.max(peakContextTokens, totalContext);
    previous = step;
  }

  const totalContext = totalUncachedInput + totalCacheRead;
  const overallCacheHitRate = totalContext > 0 ? totalCacheRead / totalContext : 0;
  const latestContextTokens = previous?.totalContext ?? 0;
  const underPressure = latestContextTokens >= Math.min(thresholds.ttftWarnLine, thresholds.maxWindow);
  const criticalPressure = latestContextTokens >= Math.min(thresholds.compactRiskLine, thresholds.maxWindow);
  const wastePenalty = totalContext > 0 ? 100 * totalWastedTokens / totalContext : 0;
  const breakPenalty = Math.min(30, 10 * breaks.length);
  const pressurePenalty = criticalPressure ? 60 : underPressure ? 25 : 0;
  const healthScore = Math.max(0, Math.round(100 - wastePenalty - breakPenalty - pressurePenalty));
  const health = criticalPressure || healthScore < 60 ? "critical" : healthScore < 85 ? "warn" : "healthy";

  return {
    watermarks: thresholds,
    overallCacheHitRate,
    totalUncachedInput,
    totalCacheRead,
    totalOutput,
    latestContextTokens,
    peakContextTokens,
    totalWastedTokens,
    coldBreakCount: breaks.length,
    breaks,
    timeline,
    health,
    healthScore,
  };
}
