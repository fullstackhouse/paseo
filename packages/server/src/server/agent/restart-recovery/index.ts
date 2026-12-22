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

/**
 * FSH fork: both lists' labels, once each. A shell's label gains its command once the provider links
 * the task to its tool call; the shorter label names the same item, so it is dropped.
 */
function union(a: readonly string[], b: readonly string[]): string[] {
  const labels = [...new Set([...a, ...b])];
  return labels.filter((label) => !labels.some((other) => other.startsWith(`${label}\n`)));
}

/**
 * FSH fork: tells a resumed agent that the restart may have stopped its background work, and lists
 * what was known to be running. The agent decides what still needs restarting. Restart recovery
 * says it on every resume (`always`); limit resume only when it has killed work to list.
 */
export function describeInterruptedWork(
  prompt: string,
  work: readonly string[],
  options: { always?: boolean } = {},
): string {
  if (work.length === 0 && !options.always) return prompt;
  return [
    prompt,
    "",
    "The Paseo daemon restarted, which stops anything you were running in the background " +
      "(shells, monitors, subagents).",
    ...(work.length > 0
      ? ["These were running when it stopped:", ...work.map((label) => `- ${label}`)]
      : []),
    "Check what you still need and restart it.",
  ].join("\n");
}
export function createRestartRecovery(deps: Dependencies) {
  // Candidates are chosen at startup; each settles once its resume was sent or abandoned.
  const resuming = new Map<string, { promise: Promise<void>; resolve(): void }>();
  // FSH fork: agents captureRunningAgents marked for the next start.
  const resumingNextStart = new Set<string>();
  // FSH fork: per agent, when each saved label stopped being live, and the timer for the earliest.
  const missingSince = new Map<string, Map<string, number>>();
  const removals = new Map<string, ReturnType<typeof setTimeout>>();
  let capturing = false;
  /** Saved labels: what is live now, plus what stopped less than the grace period ago. */
  function nextLiveWork(agentId: string, saved: readonly string[]): readonly string[] {
    // Read when the write runs, not when the event arrived: a history replay emits each old
    // subagent as running before settling them all in the same tick.
    if (capturing || !deps.liveWork) return saved;
    const work = deps.liveWork(agentId);
    const now = performance.now();
    const previous = missingSince.get(agentId);
    const missing = new Map<string, number>();
    for (const label of saved) {
      if (work.includes(label)) continue;
      // The same live item under its longer label (see union) is not finished work.
      if (work.some((live) => live.startsWith(`${label}\n`))) continue;
      const since = previous?.get(label) ?? now;
      if (now - since < LIVE_WORK_REMOVAL_GRACE_MS) missing.set(label, since);
    }
    if (missing.size > 0) missingSince.set(agentId, missing);
    else missingSince.delete(agentId);
    // Keep the saved order so an unchanged set never rewrites the record.
    return union(
      saved.filter((label) => work.includes(label) || missing.has(label)),
      work,
    );
  }
  function scheduleRemoval(agentId: string) {
    clearTimeout(removals.get(agentId));
    removals.delete(agentId);
    const missing = missingSince.get(agentId);
    if (capturing || !missing) return;
    const due = Math.min(...missing.values()) + LIVE_WORK_REMOVAL_GRACE_MS - performance.now();
    const timer = setTimeout(() => saveLiveWork(agentId), Math.max(due, 0));
    timer.unref?.();
    removals.set(agentId, timer);
  }
  async function writeLiveWork(agentId: string) {
    let ran = false;
    await deps.storage.updateLiveWork(agentId, (saved) => {
      ran = true;
      return nextLiveWork(agentId, saved);
    });
    // A deleted agent's record is gone, so nothing will ever trim its pending removals.
    if (!ran) missingSince.delete(agentId);
    scheduleRemoval(agentId);
  }
  function saveLiveWork(agentId: string) {
    void writeLiveWork(agentId).catch((error) => deps.report(agentId, error));
  }
  const recoverable = async (record: StoredAgentRecord) =>
    !record.archivedAt && !record.internal && !record.owner && (await deps.eligible(record));
  // FSH fork: an agent waiting on a usage limit is limit-resume's to resume.
  const eligible = async (record: StoredAgentRecord) =>
    !record.limitWait && (await recoverable(record));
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
        describeInterruptedWork(deps.settings().prompt, record.interruptedWork ?? [], {
          always: true,
        }),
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
        // FSH fork: a limit-waiting agent that was running (resumed by hand) when the daemon died
        // is recovered like any running agent, as a graceful stop would have; a new refusal marks
        // it again.
        const limitWait = record.lastStatus === "running" ? undefined : record.limitWait;
        const candidate =
          (record.resumeOnStartup === true ||
            record.lastStatus === "running" ||
            lostWork.length > 0) &&
          (await eligible({ ...record, limitWait }));
        // A limit-waiting agent keeps its killed work too: limit-resume lists it when it resumes.
        const keepsLostWork =
          lostWork.length > 0 &&
          (candidate || (limitWait !== undefined && (await recoverable(record))));
        const pending = deps.settings().enabled && candidate;
        // FSH fork: a candidate that won't be resumed is offered in the Resume all callout.
        const unresumed = candidate && !pending;
        const update = startupRecordUpdate({
          record,
          now,
          pending,
          stampInterrupted: unresumed && !record.interruptedAt,
          limitWait,
          lostWork: keepsLostWork ? lostWork : [],
        });
        if (update) await deps.storage.upsert(update);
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
     * FSH fork: saves an agent's live work after it changed. New work is saved at once; each
     * finished item stays saved for LIVE_WORK_REMOVAL_GRACE_MS after it stopped (see there).
     */
    observeLiveWork(agentId: string) {
      if (!capturing && deps.liveWork) saveLiveWork(agentId);
    },
    async captureRunningAgents() {
      capturing = true;
      for (const timer of removals.values()) clearTimeout(timer);
      removals.clear();
      missingSince.clear();
      await deps.storage.flush();
      // Shutdown recovery captures running state once before the daemon exits.
      const interruptedAt = new Date().toISOString();
      const enabled = deps.settings().enabled;
      for (const record of await deps.storage.listAll()) {
        // FSH fork: an idle agent waiting on background work loses it too.
        const work = union(record.liveWork ?? [], deps.liveWork?.(record.id) ?? []);
        // FSH fork: a limit-waiting agent still running was resumed by hand, or hit the limit
        // a moment ago; resumed here, a new refusal marks it again.
        const working = record.lastStatus === "running";
        const limitWait = working ? undefined : record.limitWait;
        if (!working && record.limitWait && work.length > 0 && (await recoverable(record)))
          // FSH fork: an idle limit-waiting agent stays limit-resume's; its killed work is listed
          // in that resume.
          await deps.storage.upsert({
            ...record,
            liveWork: undefined,
            interruptedWork: union(record.interruptedWork ?? [], work),
          });
        else if ((working || work.length > 0) && (await eligible({ ...record, limitWait }))) {
          await deps.storage.upsert({
            ...record,
            liveWork: undefined,
            limitWait,
            resumeOnStartup: enabled,
            ...(work.length > 0 ? { interruptedWork: work } : {}),
            ...(enabled ? {} : { interruptedAt }),
          });
          if (enabled) resumingNextStart.add(record.id);
        }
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
    /**
     * FSH fork: whether restart recovery resumes this agent, so a scheduled run on it can follow.
     * Until captureRunningAgents: true for the agents prepareStartup chose, each until its resume
     * was sent or abandoned (so false before prepareStartup and after resumePending settles it).
     * From captureRunningAgents on: true for the agents it marked for the next start. A startup
     * resume that hasn't settled doesn't count: it clears the agent's mark before sending.
     */
    willResume(agentId: string): boolean {
      return capturing ? resumingNextStart.has(agentId) : resuming.has(agentId);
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

/**
 * The record startup recovery writes, or null when nothing changes. Each upsert is an fsync'd atomic
 * write and the daemon does not listen until the startup loop ends, so unchanged records are
 * skipped. Large histories are mostly archived agents.
 */
function startupRecordUpdate(input: {
  record: StoredAgentRecord;
  now: string;
  pending: boolean;
  stampInterrupted: boolean;
  limitWait: StoredAgentRecord["limitWait"];
  /** Killed background work to keep for the agent's resume prompt. */
  lostWork: readonly string[];
}): StoredAgentRecord | null {
  const { record } = input;
  const lastStatus =
    record.lastStatus === "running" || record.lastStatus === "initializing"
      ? "closed"
      : record.lastStatus;
  const changed =
    input.stampInterrupted ||
    input.lostWork.length > 0 ||
    record.liveWork !== undefined ||
    input.limitWait !== record.limitWait ||
    Boolean(record.resumeOnStartup) !== input.pending ||
    record.lastStatus !== lastStatus;
  if (!changed) return null;
  return {
    ...record,
    ...(input.stampInterrupted ? { interruptedAt: input.now } : {}),
    resumeOnStartup: input.pending,
    liveWork: undefined,
    limitWait: input.limitWait,
    ...(input.lostWork.length > 0
      ? { interruptedWork: union(record.interruptedWork ?? [], input.lostWork) }
      : {}),
    lastStatus,
  };
}
