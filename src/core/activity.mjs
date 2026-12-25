import { buildRecentProjects, extractRecentFilesFromSteps, mergeRecentFiles } from "./activity-model.mjs";
import { loadPresetState } from "./presets.mjs";
import { listSessions, resolveTranscript } from "./sessions.mjs";
import { auditStartup } from "./startup-diet.mjs";
import { parseTranscriptFile } from "./transcript.mjs";
import { detectWorkspaceSignals, parseWorkspacePath } from "./workspace-match.mjs";

export async function getWorkspaceHub({ paths, limitSessions = 12, limitFiles = 20, limitProjects = 8 } = {}) {
  const presetState = loadPresetState({ paths });
  if (presetState.trackingEnabled === false) return { trackingPaused: true, recentFiles: [], recentProjects: [] };
  const startupAudit = auditStartup({ paths });
  const sessions = await listSessions({ paths, limit: limitSessions, ignoredSessions: presetState.ignoredSessions });
  const contexts = [], perSessionFiles = [];
  for (const { conversationId, title, modifiedAt, workspaceUris } of sessions) {
    const workspacePaths = workspaceUris.map(parseWorkspacePath).filter(Boolean);
    const metadata = detectWorkspaceSignals(workspaceUris);
    const workspaceKey = workspacePaths[0];
    if (workspacePaths.some((root) => /^(?:[a-z]:)?[\\/](?:users|home)[\\/][^\\/]+[\\/]?$/i.test(root))) {
      metadata.workspaceLabel = "[REDACTED]";
    }
    contexts.push({ conversationId, title, modifiedAt, workspaceKey, ...metadata });
    let steps;
    try {
      steps = parseTranscriptFile(resolveTranscript(conversationId, { paths }).file);
    } catch {
      // A transcript can disappear between listing and parsing.
      continue;
    }
    perSessionFiles.push(extractRecentFilesFromSteps(steps, {
      conversationId, sessionTitle: title, workspaceLabel: metadata.workspaceLabel, workspacePaths, limit: Infinity,
    }));
  }
  return {
    trackingPaused: false,
    recentFiles: mergeRecentFiles(perSessionFiles, { limit: limitFiles }),
    recentProjects: buildRecentProjects(contexts, { presetState, startupAudit, limit: limitProjects }),
  };
}
