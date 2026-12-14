import { shareableText } from "./redaction.mjs";

const dayMs = 86400000;
const dateKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const ratio = (part, total) => total ? part / total : 0;

export function digestAccumulator(days, limit, nowMs) {
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new RangeError("days must be an integer from 1 to 90.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("limit must be an integer from 1 to 100.");
  const start = (Math.floor(nowMs / dayMs) - days + 1) * dayMs;
  const dailyBuckets = Array.from({ length: days }, (_, i) => ({
    date: dateKey(start + i * dayMs), sessions: 0, peakContextTokens: 0, reads: 0, context: 0,
    coldBreaks: 0, wastedTokens: 0,
  }));
  const causes = new Map(), sessions = [];
  const totals = {
    days, generatedAt: new Date(nowMs).toISOString(), sessionCount: 0, totalSteps: 0,
    totalActiveSec: 0, totalModelSec: 0, totalToolSec: 0, totalBgWaitSec: 0,
    totalColdBreaks: 0, totalWastedTokens: 0, peakContextTokens: 0,
  };
  let reads = 0, context = 0;

  function includes(ms) {
    return ms >= start && ms <= nowMs && totals.sessionCount < limit;
  }

  function add(ms, { session, stepCount, cache, latency }) {
    if (!includes(ms)) return;
    const day = dailyBuckets[Math.floor((ms - start) / dayMs)];
    const { peakContextTokens, totalCacheRead, totalUncachedInput, coldBreakCount, totalWastedTokens } = cache;
    const { activeSec, modelSec, toolSec, bgWaitSec } = latency.totals;
    totals.sessionCount++;
    totals.totalSteps += stepCount;
    totals.totalActiveSec += activeSec;
    totals.totalModelSec += modelSec;
    totals.totalToolSec += toolSec;
    totals.totalBgWaitSec += bgWaitSec;
    totals.totalColdBreaks += coldBreakCount;
    totals.totalWastedTokens += totalWastedTokens;
    totals.peakContextTokens = Math.max(totals.peakContextTokens, peakContextTokens);
    reads += totalCacheRead;
    context += totalCacheRead + totalUncachedInput;
    day.sessions++;
    day.peakContextTokens = Math.max(day.peakContextTokens, peakContextTokens);
    day.coldBreaks += coldBreakCount;
    day.wastedTokens += totalWastedTokens;
    day.reads += totalCacheRead;
    day.context += totalCacheRead + totalUncachedInput;
    for (const { cause, wastedTokens } of cache.breaks) {
      const item = causes.get(cause) ?? { cause, count: 0, wastedTokens: 0 };
      item.count++;
      item.wastedTokens += wastedTokens;
      causes.set(cause, item);
    }
    sessions.push({
      conversationId: session.conversationId, title: shareableText(session.title), peakContextTokens,
      overallCacheHitRate: cache.overallCacheHitRate, coldBreakCount, wastedTokens: totalWastedTokens, activeSec,
    });
  }

  function finish() {
    return {
      ...totals, weightedCacheHitRate: ratio(reads, context),
      causeBreakdown: [...causes.values()]
        .map((item) => ({ ...item, share: ratio(item.wastedTokens, totals.totalWastedTokens) }))
        .sort((a, b) => b.wastedTokens - a.wastedTokens || b.count - a.count),
      dailyBuckets: dailyBuckets.map(({ reads, context, ...day }) => ({ ...day, cacheHitRate: ratio(reads, context) })),
      topSessions: sessions.sort((a, b) => b.peakContextTokens - a.peakContextTokens ||
        b.wastedTokens - a.wastedTokens).slice(0, 3),
    };
  }

  return { includes, add, finish };
}
