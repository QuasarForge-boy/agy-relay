import { redactSecretsText } from "./redaction.mjs";

const messages = {
  en: {
    heading: "Session handoff",
    session: "Session",
    model: "Model",
    date: "Date (UTC)",
    context: "Context tokens",
    redactions: "Redactions",
    goals: "User goals and explicit constraints",
    files: "Files touched",
    commands: "Key commands",
    summaries: "Latest assistant summaries",
    git: "Workspace Git snapshot",
    continue: "Continue in the new conversation",
    instruction: "Resume this session from the goals, constraints, and latest state above. Verify the current workspace and continue the remaining work without repeating completed steps.",
    omitted: "[Large block omitted]",
    empty: "None recorded.",
    unknown: "Unknown",
  },
  zh: {
    heading: "会话交接",
    session: "会话",
    model: "模型",
    date: "日期（UTC）",
    context: "上下文 Token",
    redactions: "脱敏次数",
    goals: "用户目标与明确约束",
    files: "涉及文件",
    commands: "关键命令",
    summaries: "助手最近总结",
    git: "工作区 Git 快照",
    continue: "在新会话中继续",
    instruction: "根据上述目标、约束和最新状态接续工作。先核对当前工作区，再推进剩余事项，避免重复已完成的步骤。",
    omitted: "[已省略大段内容]",
    empty: "暂无记录。",
    unknown: "未知",
  },
};

function slimText(text, omitted) {
  const withoutBlocks = text.replace(
    /^ {0,3}([\x60~]{3,})[^\r\n]*\r?\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|(?![\s\S]))/gm,
    (block) => block.length > 1200 || block.split("\n").length > 20 ? omitted : block,
  );
  const withoutLogs = withoutBlocks.replace(
    /(?:^(?:\s+at\s+\S|(?:\[?\d{4}-\d{2}-\d{2}[ T]|\[?(?:TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\b))[^\r\n]*\r?\n){16,}/gm,
    omitted + "\n",
  );
  return withoutLogs.split(/\r?\n/).map((line) => line.length > 1600 ? omitted : line).join("\n").trim();
}

function toolArgs(value) {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function listItems(items) {
  return items.map((item) => "- " + item).join("\n");
}

function toolDetails(planners) {
  const files = new Map();
  const commands = new Set();
  for (const step of planners) {
    for (const { name, args } of step.toolCalls) {
      const kind = name.split(/[./]/).at(-1).toLowerCase();
      const data = toolArgs(args);
      if (["write_file", "edit_file", "read_file"].includes(kind)) {
        const value = typeof data === "string" ? data : data?.path ?? data?.file_path ??
          data?.filePath ?? data?.file ?? data?.target_file ?? data?.targetFile ?? data?.TargetFile ??
          data?.absolute_path ?? data?.AbsolutePath;
        const file = typeof value === "string" ? value.trim() : "";
        if (!file) continue;
        const key = file.replaceAll("\\", "/").replace(/^\.\//, "");
        const rank = kind === "read_file" ? 0 : 1;
        if (rank > (files.get(key)?.rank ?? -1)) files.set(key, { file, rank });
      }
      if (["run_command", "execute_command", "exec_command", "shell", "bash", "terminal"].includes(kind)) {
        const command = typeof data === "string" ? data : data?.command ?? data?.cmd ?? data?.CommandLine;
        if (typeof command === "string" && command.trim()) commands.add(command.trim());
      }
    }
  }
  return {
    files: [...files.values()].sort((left, right) => right.rank - left.rank).map(({ file }) => file),
    commands: [...commands],
  };
}

function truncate(text, length) {
  if (text.length <= length) return text;
  if (length <= 0) return "";
  return text.slice(0, length - 1).replace(/[\uD800-\uDBFF]$/, " ") + "…";
}

function fitSections(header, entries, footer, maxChars) {
  const headings = entries.map(([heading]) => "\n\n## " + heading + "\n");
  const bodyBudget = maxChars - header.length - footer.length -
    headings.reduce((length, heading) => length + heading.length, 0);
  if (bodyBudget < entries.length) {
    if (footer.length >= maxChars) return truncate(footer.trimStart(), maxChars);
    return truncate(header, maxChars - footer.length) + footer;
  }
  const bodies = entries.map(([, body]) => body);
  const sizes = Array(entries.length).fill(0);
  const shortestFirst = bodies.map((body, index) => ({ index, length: body.length }))
    .sort((left, right) => left.length - right.length);
  let remaining = bodyBudget;
  for (const [position, { index, length }] of shortestFirst.entries()) {
    sizes[index] = Math.min(length, Math.floor(remaining / (bodies.length - position)));
    remaining -= sizes[index];
  }
  return header + headings.map((heading, index) => heading + truncate(bodies[index], sizes[index])).join("") + footer;
}

export function buildHandoff(session, steps, {
  maxChars = 14000,
  redactSecrets = true,
  lang = "en",
  git = null,
  titleRedactionCount = 0,
} = {}) {
  if (!Number.isSafeInteger(maxChars) || maxChars < 0) {
    throw new RangeError("maxChars must be a nonnegative integer");
  }
  if (lang !== "en" && lang !== "zh") throw new RangeError("lang must be en or zh");
  const copy = messages[lang];
  const planners = steps.filter((step) => step.type === "PLANNER_RESPONSE");
  const latest = planners.findLast((step) => step.totalContext > 0);
  const beforeTokens = latest?.totalContext ?? 0;
  const users = steps.filter((step) => step.type === "USER_INPUT");
  const prompts = [...new Set([users[0], ...users.slice(-3)])].filter(Boolean);
  const summaries = planners.map((step) => slimText(step.content, copy.omitted)).filter(Boolean).slice(-2);
  const { files, commands } = toolDetails(planners);
  let redactionCount = titleRedactionCount;
  const protect = (text) => {
    if (!redactSecrets) return text;
    const result = redactSecretsText(text);
    redactionCount += result.redactionCount;
    return result.text;
  };
  const title = protect(session.title || session.conversationId);
  const model = protect(planners.findLast((step) => step.model)?.model || copy.unknown);
  const date = steps.find((step) => Number.isFinite(step.timestampMs))?.createdAt ?? session.modifiedAt;
  const entries = [
    [copy.goals, prompts.map((step) => protect(slimText(step.content, copy.omitted))).filter(Boolean).join("\n\n")],
    [copy.files, listItems(files.map(protect))],
    [copy.commands, listItems(commands.map(protect))],
    [copy.summaries, summaries.map(protect).join("\n\n")],
  ];
  if (git) entries.push([copy.git, protect(git)]);
  const sections = entries.map(([heading, body]) => [heading, body || copy.empty]);
  const footer = "\n\n## " + copy.continue + "\n" + copy.instruction + "\n";
  const render = (afterTokens) => {
    const header = [
      "# " + copy.heading,
      "",
      copy.session + ": " + title,
      copy.model + ": " + model,
      copy.date + ": " + date,
      copy.context + ": " + beforeTokens + " → " + afterTokens,
      copy.redactions + ": " + redactionCount,
    ].join("\n");
    const reserved = String(Math.ceil(maxChars / 3.5)).length - String(afterTokens).length;
    return fitSections(header, sections, footer, maxChars - reserved);
  };
  let markdown = render(0);
  let afterTokens = Math.ceil(markdown.length / 3.5);
  while (true) {
    markdown = render(afterTokens);
    const estimate = Math.ceil(markdown.length / 3.5);
    if (estimate === afterTokens) break;
    afterTokens = estimate;
  }
  const savedTokens = Math.max(0, beforeTokens - afterTokens);
  return {
    conversationId: session.conversationId,
    markdown,
    beforeTokens,
    afterTokens,
    savedTokens,
    savedPercent: beforeTokens > 0 ? 100 * savedTokens / beforeTokens : 0,
    redactionCount,
  };
}
