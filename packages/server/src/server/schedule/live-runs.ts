/**
 * Runs this daemon started and hasn't recorded the end of. In memory only: persisted history
 * cannot prove a run is still alive. Each run holds its schedule on its own, so one that ends
 * never frees the schedule while another is still working.
 */
export class LiveScheduleRuns {
  /** Each schedule's live runs, with their agent once it exists. */
  private readonly agentsBySchedule = new Map<string, Map<string, string | null>>();

  /**
   * `isWaitingForPermission` is asked on every check instead of tracked from events: an agent
   * can drop a prompt, such as when a message replaces its turn, without announcing it.
   */
  constructor(private readonly isWaitingForPermission: (agentId: string) => boolean) {}

  start(scheduleId: string, runId: string): void {
    const runs = this.agentsBySchedule.get(scheduleId) ?? new Map<string, string | null>();
    runs.set(runId, null);
    this.agentsBySchedule.set(scheduleId, runs);
  }

  setAgent(scheduleId: string, runId: string, agentId: string): void {
    const runs = this.agentsBySchedule.get(scheduleId);
    if (runs?.has(runId)) runs.set(runId, agentId);
  }

  end(scheduleId: string, runId: string): void {
    const runs = this.agentsBySchedule.get(scheduleId);
    runs?.delete(runId);
    if (runs?.size === 0) this.agentsBySchedule.delete(scheduleId);
  }

  /** The run's agent, once it exists. */
  agentOf(scheduleId: string, runId: string): string | null {
    return this.agentsBySchedule.get(scheduleId)?.get(runId) ?? null;
  }

  /** Every live run's agent that exists. */
  agentIds(): string[] {
    return Array.from(this.agentsBySchedule.values()).flatMap((runs) =>
      Array.from(runs.values()).filter((agentId) => agentId !== null),
    );
  }

  isLive(scheduleId: string, runId: string): boolean {
    return this.agentsBySchedule.get(scheduleId)?.has(runId) ?? false;
  }

  /**
   * Whether a run is working, so no other run of this schedule may start. One that waits for
   * permission lets the next start, so an unanswered prompt can't stop the schedule.
   */
  blocksNextRun(scheduleId: string): boolean {
    const agentIds = Array.from(this.agentsBySchedule.get(scheduleId)?.values() ?? []);
    return agentIds.some((agentId) => agentId === null || !this.isWaitingForPermission(agentId));
  }
}
