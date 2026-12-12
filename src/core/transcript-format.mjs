function tokenCount(value) {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function timestamp(value) {
  return typeof value === "string" ? Date.parse(value) : NaN;
}

export function parseTranscriptText(text) {
  const steps = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line.trim());
    } catch {
      // A writer may still be appending this line.
      continue;
    }
    if (!record || !Number.isFinite(record.step_index) || typeof record.type !== "string") {
      continue;
    }
    const content = record.content ?? record.user_input?.text ??
      record.user_input?.content ?? record.user_input ?? record.text;
    const uncachedInput = tokenCount(record.input_tokens);
    const cacheRead = tokenCount(record.cache_read_tokens);
    const totalContext = uncachedInput + cacheRead;
    const step = {
      stepIndex: record.step_index,
      type: record.type,
      status: record.status,
      createdAt: record.created_at,
      timestampMs: timestamp(record.created_at),
      completedMs: timestamp(record.completed_at),
      content: typeof content === "string" ? content : "",
      model: typeof record.model === "string" ? record.model : "",
      uncachedInput,
      cacheRead,
      totalContext,
      cacheHitRate: totalContext > 0 ? cacheRead / totalContext : 0,
      outputTokens: tokenCount(record.output_tokens),
      thinking: typeof record.thinking === "string" ? record.thinking : "",
      toolCalls: Array.isArray(record.tool_calls)
        ? record.tool_calls.filter((call) => typeof call?.name === "string")
        : [],
    };
    if (step.type === "GENERIC") {
      const created = timestamp(/^Created At:[ \t]*(.+)$/im.exec(step.content)?.[1]);
      const completed = timestamp(/^Completed At:[ \t]*(.+)$/im.exec(step.content)?.[1]);
      step.toolStartMs = Number.isFinite(created) ? created : step.timestampMs;
      step.toolEndMs = completed;
      step.durationSec = Number.isFinite(created) && completed >= created
        ? (completed - created) / 1000
        : null;
      step.toolName = typeof record.tool_name === "string" ? record.tool_name : "";
    }
    steps.push(step);
  }
  return steps.sort((left, right) => left.stepIndex - right.stepIndex);
}
