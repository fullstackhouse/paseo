import { classifyAgentError } from "@getpaseo/protocol/agent-error-kind";
import type { AgentStorage, StoredAgentRecord } from "../agent-storage.js";
import { describeInterruptedWork } from "../restart-recovery/index.js";
import { parseLimitReset } from "./limit-text.js";

// FSH fork: resumes agents whose turn stopped on a usage or spend limit once the limit lifts.
// One waiter per account. At the retry time it resumes one agent as a probe. If the probe gets
// through, the rest follow a few seconds apart; if it hits the limit again, the waiter re-arms
// from the new reset (never sooner than MIN_RETRY_MS). Any successful turn on the account starts a
// probe early, which catches a spend cap raised by hand. The wait lives on the agent record (`limitWait`), so
// a daemon restart re-arms it. An agent never moves to another provider because of a limit.

/** Reset times are printed to the hour or minute; trying right on them can still be refused. */
export const RESET_GRACE_MS = 60_000;
/** How often an account with no usable reset time, or behind a spend cap, is tried. */
export const SLOW_PROBE_MS = 30 * 60_000;
/** A probe still not refused by then got through: a refusal comes back within seconds. */
export const PROBE_SETTLE_MS = 2 * 60_000;
/**
 * The soonest a refused account is tried again. A reset that already passed (clock skew, a
 * provider late to lift its limit) would otherwise re-probe back to back.
 */
export const MIN_RETRY_MS = 5 * 60_000;
/** Gap between resumes once the account works again. */
export const STAGGER_MS = 5_000;
// setTimeout overflows past ~24.8 days; longer waits re-arm in steps.
const MAX_TIMER_MS = 6 * 3_600_000;

// Raising the cap (or buying credits) lifts these before any reset.
const SPEND_LIMIT = /spend limit|credit balance|out of credits|extra usage/i;

export interface LimitTurnEnd {
  agentId: string;
  /** See limitAccount. */
  account: string;
  /** The failed turn's error; absent when the turn completed. */
  error?: string;
  /** When the limit resets, as the provider reported it. */
  resetsAt?: string | null;
}

interface Dependencies {
  storage: Pick<AgentStorage, "get" | "listAll" | "setLimitWait" | "upsert">;
  eligible(record: StoredAgentRecord): Promise<boolean>;
  /** Whether the agent is working (someone resumed it already). */
  busy(agentId: string): boolean;
  prompt(): string;
  dispatch(agentId: string, prompt: string): Promise<unknown>;
  /** `subject` is an agent id, or an account when no single agent failed. */
  report(subject: string, error: unknown): void;
}

interface Waiter {
  timer?: ReturnType<typeof setTimeout>;
  probe?: string;
  /** A release is resuming the rest; completed turns leave it alone. */
  releasing?: boolean;
  /** When the armed timer fires. */
  retryAt?: number;
  /** No probe before this: the last refusal plus MIN_RETRY_MS. */
  notBefore?: number;
  /** Bumped by every re-arm or release, so stale timers and release loops stop. */
  generation: number;
}

export function isLimitError(error: string | undefined): error is string {
  return error !== undefined && classifyAgentError(error) === "usage_limit";
}

export function createLimitResume(deps: Dependencies) {
  const waiters = new Map<string, Waiter>();
  let closed = false;

  const waiterFor = (account: string) => {
    let waiter = waiters.get(account);
    if (!waiter) {
      waiter = { generation: 0 };
      waiters.set(account, waiter);
    }
    return waiter;
  };

  function stop(waiter: Waiter) {
    if (waiter.timer) clearTimeout(waiter.timer);
    waiter.timer = undefined;
    waiter.probe = undefined;
    waiter.releasing = false;
    return ++waiter.generation;
  }

  function later(account: string, generation: number, ms: number, run: () => Promise<void>) {
    const waiter = waiterFor(account);
    waiter.timer = setTimeout(() => {
      if (closed || waiter.generation !== generation) return;
      void run().catch((error) => deps.report(account, error));
    }, ms);
  }

  function arm(account: string, retryAt: number) {
    const waiter = waiterFor(account);
    const generation = stop(waiter);
    if (closed) return;
    if (!Number.isFinite(retryAt)) retryAt = Date.now() + SLOW_PROBE_MS;
    waiter.retryAt = retryAt;
    const delay = Math.min(Math.max(retryAt - Date.now(), 0), MAX_TIMER_MS);
    later(account, generation, delay, async () =>
      retryAt <= Date.now() ? probe(account) : arm(account, retryAt),
    );
  }

  /** Agents waiting on the account that can be resumed now, longest-waiting first. */
  async function waiting(account: string) {
    const records: StoredAgentRecord[] = [];
    let any = false;
    for (const record of await deps.storage.listAll()) {
      if (record.limitWait?.account !== account) continue;
      if (record.archivedAt || record.internal || record.owner || !(await deps.eligible(record)))
        continue;
      any = true;
      if (!deps.busy(record.id)) records.push(record);
    }
    records.sort((a, b) => a.limitWait!.since.localeCompare(b.limitWait!.since));
    return { records, any };
  }

  // Background work a restart killed is listed, as restart recovery does; the running turn's
  // snapshot then drops it.
  const resumePrompt = (record: StoredAgentRecord) =>
    describeInterruptedWork(deps.prompt(), record.interruptedWork ?? []);

  async function probe(account: string): Promise<void> {
    const waiter = waiterFor(account);
    const generation = waiter.generation;
    const { records, any } = await waiting(account);
    if (waiter.generation !== generation) return;
    const first = records[0];
    if (!first) {
      // Everyone left, or whoever's left is already working again.
      if (any) arm(account, Date.now() + SLOW_PROBE_MS);
      else waiters.delete(account);
      return;
    }
    waiter.probe = first.id;
    // A probe refused again is marked again by its turn end, which re-arms the waiter.
    await deps.storage.setLimitWait(first.id, undefined);
    // Armed before the send, so a send that never settles still lets the rest go.
    later(account, generation, PROBE_SETTLE_MS, () => release(account));
    try {
      await deps.dispatch(first.id, resumePrompt(first));
    } catch (error) {
      deps.report(first.id, error);
      // Keep the wait, at the back of the line, and try the account later. Moving on to the next
      // agent would erase every wait on the account when sends fail across the board (a missing
      // CLI, a daemon shutting down).
      const retryAt = Date.now() + SLOW_PROBE_MS;
      await deps.storage.setLimitWait(first.id, {
        account,
        since: new Date().toISOString(),
        retryAt: new Date(retryAt).toISOString(),
      });
      if (waiter.generation === generation) arm(account, retryAt);
    }
  }

  async function release(account: string): Promise<void> {
    const waiter = waiterFor(account);
    const generation = stop(waiter);
    waiter.releasing = true;
    const { records } = await waiting(account);
    for (const [index, record] of records.entries()) {
      if (closed || waiter.generation !== generation) return;
      if (index > 0) {
        await new Promise((resolve) => setTimeout(resolve, STAGGER_MS));
        if (closed || waiter.generation !== generation || deps.busy(record.id)) continue;
        // Its wait may have ended meanwhile (resumed by hand, archived).
        if ((await deps.storage.get(record.id))?.limitWait?.account !== account) continue;
      }
      await deps.storage.setLimitWait(record.id, undefined);
      // Not awaited: one agent slow to load holds back no one else.
      void deps
        .dispatch(record.id, resumePrompt(record))
        .catch((error) => deps.report(record.id, error));
    }
    if (waiter.generation === generation) waiters.delete(account);
  }

  function retryAtFor(end: LimitTurnEnd & { error: string }): number {
    const now = Date.now();
    const resetsAt = end.resetsAt ?? parseLimitReset(end.error, now);
    const reset = resetsAt ? Date.parse(resetsAt) + RESET_GRACE_MS : Number.NaN;
    const slow = now + SLOW_PROBE_MS;
    if (Number.isNaN(reset)) return slow;
    const target = SPEND_LIMIT.test(end.error) ? Math.min(reset, slow) : reset;
    return Math.max(target, now + MIN_RETRY_MS);
  }

  return {
    /**
     * Drop the waits stored on agent records instead of re-arming them: restart recovery is off,
     * or the records were copied from another home (a seeded dev home), whose agents must never
     * be prompted from here.
     */
    async discardStored() {
      const now = new Date().toISOString();
      for (const record of await deps.storage.listAll()) {
        if (!record.limitWait) continue;
        // Killed background work would otherwise be lost silently: offer it in Resume all.
        const lost = (record.interruptedWork?.length ?? 0) > 0;
        await deps.storage.upsert({
          ...record,
          limitWait: undefined,
          ...(lost ? { interruptedAt: record.interruptedAt ?? now } : {}),
        });
      }
    },

    /** Re-arm the waits stored on agent records (after a daemon restart). */
    async start() {
      const newest = new Map<string, NonNullable<StoredAgentRecord["limitWait"]>>();
      for (const record of await deps.storage.listAll()) {
        const wait = record.limitWait;
        if (!wait || record.archivedAt) continue;
        const known = newest.get(wait.account);
        if (!known || wait.since > known.since) newest.set(wait.account, wait);
      }
      for (const [account, wait] of newest) {
        // The retry floor counts from the stored refusal, not from the restart.
        waiterFor(account).notBefore = Date.parse(wait.since) + MIN_RETRY_MS;
        arm(account, Date.parse(wait.retryAt));
      }
    },

    /** Called for every live turn end of a top-level agent. */
    async turnEnded(end: LimitTurnEnd) {
      if (closed) return;
      if (isLimitError(end.error)) {
        const retryAt = retryAtFor({ ...end, error: end.error });
        waiterFor(end.account).notBefore = Date.now() + MIN_RETRY_MS;
        await deps.storage.setLimitWait(end.agentId, {
          account: end.account,
          since: new Date().toISOString(),
          retryAt: new Date(retryAt).toISOString(),
        });
        arm(end.account, retryAt);
        return;
      }
      await deps.storage.setLimitWait(end.agentId, undefined);
      const waiter = waiters.get(end.account);
      if (end.error !== undefined) {
        // The probe failed on something else: the limit may or may not be gone.
        if (waiter?.probe === end.agentId) arm(end.account, Date.now() + SLOW_PROBE_MS);
        return;
      }
      if (!waiter || waiter.releasing) return;
      // The probe got through: the rest follow. Any other completed turn only starts a probe,
      // since it may have been accepted just before the limit hit.
      if (waiter.probe === end.agentId)
        void release(end.account).catch((error) => deps.report(end.agentId, error));
      else if (!waiter.probe) {
        const at = Math.max(Date.now(), waiter.notBefore ?? 0);
        if (waiter.retryAt === undefined || at < waiter.retryAt) arm(end.account, at);
      }
    },

    close() {
      closed = true;
      for (const waiter of waiters.values()) stop(waiter);
      waiters.clear();
    },
  };
}
