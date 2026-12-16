import { digestAccumulator } from "./digest-model.mjs";
import { loadPresetState } from "./preset-store.mjs";
import { shareableText } from "./redaction.mjs";
import { analyzeSession, listSessions } from "./sessions.mjs";

export async function buildDigest({ days = 7, limit = 40, paths, nowMs = Date.now(), ignoredSessions } = {}) {
  const digest = digestAccumulator(days, limit, nowMs);
  for (const session of await listSessions({ limit, paths, ignoredSessions })) {
    const ms = Date.parse(session.modifiedAt);
    if (digest.includes(ms)) digest.add(ms, await analyzeSession(session.conversationId, { paths }));
  }
  return digest.finish();
}

export async function buildLocalDigest({ paths, days = 7, limit = 40 } = {}) {
  const { trackingEnabled, ignoredSessions } = loadPresetState({ paths });
  if (!trackingEnabled) return { ...digestAccumulator(days, limit, Date.now()).finish(), trackingPaused: true };
  return buildDigest({ paths, days, limit, ignoredSessions });
}

const causes = {
  COMPACTION_RESET: ["Compaction reset", "上下文压缩"],
  MODEL_SWITCH: ["Model switch", "模型切换"],
  TTL_IDLE_EXPIRE: ["Idle timeout", "空闲超时"],
  SYSTEM_WAKEUP_SHIFT: ["System wake-up", "系统唤醒"],
  PREFIX_DRIFT_OTHER: ["Prefix drift", "前缀变化"],
};
const percent = (n) => (100 * n).toFixed(1) + "%";
const seconds = (n) => n.toFixed(1) + "s";
const count = (n) => n.toLocaleString("en-US");

export function formatDigestMarkdown(digest, { lang = "en", startupAudit = null } = {}) {
  const zh = lang === "zh";
  const d = digest;
  const lines = [
    zh ? "# AGY Relay · 近 " + d.days + " 天会话摘要" : "# AGY Relay · " + d.days + "-day session digest",
    "", d.dailyBuckets[0].date + " – " + d.dailyBuckets.at(-1).date + " (UTC)", "",
    zh ? "- 会话 " + d.sessionCount + " 个，共 " + d.totalSteps + " 步"
      : "- " + d.sessionCount + " sessions · " + d.totalSteps + " steps",
    zh ? "- 活跃 " + seconds(d.totalActiveSec) + " · 模型 " + seconds(d.totalModelSec) +
      " · 工具 " + seconds(d.totalToolSec) + " · 后台等待 " + seconds(d.totalBgWaitSec)
      : "- Active " + seconds(d.totalActiveSec) + " · Model " + seconds(d.totalModelSec) +
      " · Tools " + seconds(d.totalToolSec) + " · Background wait " + seconds(d.totalBgWaitSec),
    "- " + (zh ? "加权缓存命中率 " : "Weighted cache hit rate ") + percent(d.weightedCacheHitRate) +
      (zh ? " · 上下文峰值 " : " · Peak context ") + count(d.peakContextTokens) + " tokens",
    "- " + (zh ? "缓存中断 " : "Cold breaks ") + d.totalColdBreaks +
      (zh ? " · 浪费 " : " · Wasted ") + count(d.totalWastedTokens) + " tokens",
  ];
  const budget = startupAudit?.budget?.budgetPct;
  if (Number.isFinite(budget)) lines.push((zh ? "- 启动预算使用率 " : "- Startup budget used ") + budget.toFixed(1) + "%");
  if (d.causeBreakdown.length) {
    lines.push("", zh ? "## 缓存中断原因" : "## Cold break causes", "");
    for (const item of d.causeBreakdown) {
      const label = causes[item.cause]?.[zh ? 1 : 0] ?? shareableText(item.cause);
      lines.push("- " + label + " × " + item.count + " · " + count(item.wastedTokens) + " tokens (" + percent(item.share) + ")");
    }
  }
  if (d.topSessions.length) {
    lines.push("", zh ? "## 上下文峰值最高的会话" : "## Top sessions by peak context", "");
    for (const item of d.topSessions) {
      const title = shareableText(item.title || item.conversationId).replace(/[\\*_[\]<>]/g, "\\$&");
      lines.push("- " + title + " · " + count(item.peakContextTokens) + " tokens · " +
        percent(item.overallCacheHitRate) + (zh ? " 命中率" : " cache hit rate"));
    }
  }
  return lines.join("\n") + "\n";
}
