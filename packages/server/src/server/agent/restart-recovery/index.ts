import type { AgentStorage, StoredAgentRecord } from "../agent-storage.js";
interface Dependencies {
  storage: AgentStorage;
  settings(): { enabled: boolean; prompt: string };
  eligible(record: StoredAgentRecord): Promise<boolean>;
  dispatch(agentId: string, prompt: string): Promise<unknown>;
  report(agentId: string, error: unknown): void;
  /**
   * FSH fork: what dies with the agent's provider process (running subagents, background shells,
   * monitors), one label each. An idle agent waiting on it counts as interrupted too.
   */
  liveWork?(agentId: string): string[];
}

/**
 * FSH fork: how long a finished piece of live work stays in the saved list. A stop that signals the
 * provider before the daemon (systemd's default KillMode, a crash) makes the work look finished a
 * moment before the daemon dies; within this window that removal is never saved.
 */
export const LIVE_WORK_REMOVAL_GRACE_MS = 10_000;

function union(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])];
}

/** FSH fork: tells a resumed agent which background work the restart stopped. */
export function describeInterruptedWork(prompt: string, work: readonly string[]): string {
  if (work.length === 0) return prompt;
  return [
    prompt,
    "",
    "The Paseo daemon restarted and stopped this background work before it finished:",
    ...work.map((label) => `- ${label}`),
    "Check what each one left behind and restart whatever is unfinished.",
  ].join("\n");
}
export function createRestartRecovery(deps: Dependencies) {
  // Candidates are chosen at startup; each settles once its resume was sent or abandoned.
  const resuming = new Map<string, { promise: Promise<void>; resolve(): void }>();
  const removals = new Map<string, ReturnType<typeof setTimeout>>();
  let capturing = false;
  function saveLiveWork(agentId: string, next: (saved: readonly string[]) => readonly string[]) {
    void deps.storage.updateLiveWork(agentId, next).catch((error) => deps.report(agentId, error));
  }
  const eligible = async (record: StoredAgentRecord) =>
    !record.archivedAt && !record.internal && !record.owner && (await deps.eligible(record));
  // FSH fork: interruptedAt feeds the app's Resume all callout, so only agents the daemon
  // won't resume itself get it. An automatic restart (e.g. an update) then asks nothing.
  async function markInterrupted(agentId: string) {
    const record = await deps.storage.get(agentId);
    if (record && !record.interruptedAt)
      await deps.storage.upsert({ ...record, interruptedAt: new Date().toISOString() });
  }
  async function resume(agentId: string) {
    const record = await deps.storage.get(agentId);
    if (!record?.resumeOnStartup) return;
    await deps.storage.upsert({ ...record, resumeOnStartup: false, interruptedWork: undefined });
    if (!(await eligible(record))) return;
    if (!deps.settings().enabled) return markInterrupted(agentId);
    try {
      await deps.dispatch(
        agentId,
        describeInterruptedWork(deps.settings().prompt, record.interruptedWork ?? []),
      );
    } catch (error) {
      await markInterrupted(agentId);
      throw error;
    }
  }
  return {
    /** Choose candidates before anything else reads or repairs persisted running status. */
    async prepareStartup() {
      // Startup recovery repairs persisted running status once before agents are restored.
      const now = new Date().toISOString();
      for (const record of await deps.storage.listAll()) {
        // FSH fork: saved live work still listed means the stop killed it before shutdown saw it.
        const lostWork = record.liveWork ?? [];
        const candidate =
          (record.resumeOnStartup === true ||
            record.lastStatus === "running" ||
            lostWork.length > 0) &&
          (await eligible(record));
        const pending = deps.settings().enabled && candidate;
        // FSH fork: a candidate that won't be resumed is offered in the Resume all callout.
        const unresumed = candidate && !pending;
        await deps.storage.upsert({
          ...record,
          ...(unresumed && !record.interruptedAt ? { interruptedAt: now } : {}),
          resumeOnStartup: pending,
          liveWork: undefined,
          ...(candidate && lostWork.length > 0
            ? { interruptedWork: union(record.interruptedWork ?? [], lostWork) }
            : {}),
          lastStatus:
            record.lastStatus === "running" || record.lastStatus === "initializing"
              ? "closed"
              : record.lastStatus,
        });
        if (pending) {
          let resolve!: () => void;
          const promise = new Promise<void>((settle) => {
            resolve = settle;
          });
          resuming.set(record.id, { promise, resolve });
        }
      }
    },
    /**
     * FSH fork: saves an agent's live work after it changed. New work is saved at once; finished
     * work is dropped only after LIVE_WORK_REMOVAL_GRACE_MS (see there).
     */
    observeLiveWork(agentId: string) {
      if (capturing || !deps.liveWork) return;
      const work = deps.liveWork(agentId);
      saveLiveWork(agentId, (saved) => union(saved, work));
      clearTimeout(removals.get(agentId));
      const timer = setTimeout(() => {
        removals.delete(agentId);
        if (!capturing) saveLiveWork(agentId, () => deps.liveWork?.(agentId) ?? []);
      }, LIVE_WORK_REMOVAL_GRACE_MS);
      timer.unref?.();
      removals.set(agentId, timer);
    },
    async captureRunningAgents() {
      capturing = true;
      for (const timer of removals.values()) clearTimeout(timer);
      removals.clear();
      await deps.storage.flush();
      // Shutdown recovery captures running state once before the daemon exits.
      const interruptedAt = new Date().toISOString();
      const enabled = deps.settings().enabled;
      for (const record of await deps.storage.listAll()) {
        // FSH fork: an idle agent waiting on background work loses it too.
        const work = union(record.liveWork ?? [], deps.liveWork?.(record.id) ?? []);
        if ((record.lastStatus === "running" || work.length > 0) && (await eligible(record)))
          await deps.storage.upsert({
            ...record,
            liveWork: undefined,
            resumeOnStartup: enabled,
            ...(work.length > 0 ? { interruptedWork: work } : {}),
            ...(enabled ? {} : { interruptedAt }),
          });
      }
    },
    /** Resume every candidate in the background; a slow provider holds back only its agent. */
    resumePending() {
      for (const [agentId, settled] of resuming) {
        void resume(agentId)
          .catch((error) => deps.report(agentId, error))
          .finally(() => {
            resuming.delete(agentId);
            settled.resolve();
          });
      }
    },
    /** Wait until this agent's resume was sent or abandoned. Others return at once. */
    async waitForResume(agentId: string, signal: AbortSignal) {
      const settled = resuming.get(agentId);
      if (!settled) return;
      let abort!: () => void;
      const aborted = new Promise<never>((_resolve, reject) => {
        abort = () => reject(signal.reason);
        if (signal.aborted) abort();
        else signal.addEventListener("abort", abort, { once: true });
      });
      try {
        await Promise.race([settled.promise, aborted]);
      } finally {
        signal.removeEventListener("abort", abort);
      }
    },
  };
}
