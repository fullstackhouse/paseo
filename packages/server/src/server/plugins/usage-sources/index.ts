import { createHash } from "node:crypto";
import type { AgentObservedUsageWindow, AgentUsageSession } from "../../agent/agent-sdk-types.js";
import { toneFromUsedPct, type UsageScope } from "@getpaseo/plugin/server/usage";
import { z } from "zod";
import type { Logger } from "pino";
import {
  UsageReportSchema,
  type ProviderUsage,
  type UsageReportEntry,
  type UsageProblem,
  type UsageReport,
} from "@getpaseo/protocol/messages";

export interface UsageSource {
  id: string;
  label: string;
  icon?: string;
  discover(scope: UsageScope): Promise<unknown>;
  fetch(input: unknown): Promise<unknown>;
}

interface Login {
  input: unknown;
  harness: string;
}

interface KnownReport {
  source: UsageSource;
  logins: [Login, ...Login[]];
  label?: string;
}

export interface AgentUsageLookup {
  hasAgent(id: string): boolean;
  usageSession(id: string): AgentUsageSession | null;
  resolveLaunch?(
    provider: string,
  ): Promise<import("@getpaseo/plugin/server/provider").ProviderLaunch | undefined>;
}

/** Usage an agent's provider saw while working, in a usage source's window ids. */
export interface UsageObservation {
  sourceId: string;
  /** Empty when usage moved by an unknown amount: the account's report is refetched instead. */
  windows: AgentObservedUsageWindow[];
}

// A failed fetch is retried sooner than a successful one is refreshed, doubling up to the TTL.
// A source that was told to wait (Claude's 429 Retry-After) answers from its own wait until then,
// so these retries never reach the vendor early.
const ERROR_RETRY_MS = 30_000;
// Refetches an observation asks for, at most this often per report.
const OBSERVED_REFETCH_INTERVAL_MS = 60_000;

export interface ListUsageReportsOptions {
  forceRefresh?: boolean;
  reportIds?: string[];
  agentId?: string;
  onReport?: (report: UsageReportEntry) => void;
}

/**
 * Groups discovered logins by account and caches their usage for five minutes (failures for
 * less). Usage an agent observes while working is merged into the cached report of its account
 * and announced to subscribers.
 */
export class UsageSourceRegistry {
  private readonly sources = new Map<string, UsageSource>();
  private readonly known = new Map<string, KnownReport>();
  private defaults = new Map<string, KnownReport>();
  private readonly byAgent = new Map<
    string,
    { sessionKey: string; reports: Map<string, KnownReport> }
  >();
  private readonly cache = new Map<string, { at: number; entry: UsageReportEntry }>();
  private readonly successful = new Map<string, NonNullable<UsageReportEntry["lastSuccessful"]>>();
  private readonly pending = new Map<string, Promise<UsageReportEntry>>();
  private readonly failures = new Map<string, number>();
  private readonly listeners = new Set<(entry: UsageReportEntry) => void>();
  // Agents whose account was resolved only to place an observation. Kept apart from `byAgent`,
  // which also decides the host list, so working does not add an agent's account to it.
  private readonly observedAgents = new Map<
    string,
    { sessionKey: string; reports: Promise<Map<string, KnownReport>> }
  >();
  private readonly observedRefetchAt = new Map<string, number>();
  // Agents' latest readings by report id. A fetch fills only the windows it leaves unknown with
  // them (a login whose vendor reports no usage); a window the fetch knows drops its reading.
  private readonly agentReadings = new Map<string, AgentObservedUsageWindow[]>();
  // Readings from agents no client had listed while no app listened, by agent and source. The
  // next listing places them, so they are not lost to a report nobody had fetched yet.
  private readonly unlistedReadings = new Map<
    string,
    { sessionKey: string; readings: Map<string, AgentObservedUsageWindow[]> }
  >();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly ttlMs = 300_000,
    private readonly logger: Pick<Logger, "warn"> = { warn: console.warn },
    private readonly agents: AgentUsageLookup = { hasAgent: () => false, usageSession: () => null },
    private readonly deadlineMs = 20_000,
  ) {}

  register(source: UsageSource): void {
    if (this.sources.has(source.id)) throw new Error(`Duplicate usage source: ${source.id}`);
    this.sources.set(source.id, source);
  }

  unregister(id: string): void {
    this.sources.delete(id);
    const keyed: Array<Map<string, unknown>> = [
      this.defaults,
      ...[...this.byAgent.values()].map((entry) => entry.reports),
      this.known,
      this.cache,
      this.successful,
      this.pending,
      this.failures,
      this.observedRefetchAt,
      this.agentReadings,
    ];
    for (const map of keyed) {
      for (const key of map.keys()) if (key.startsWith(`${id}:`)) map.delete(key);
    }
    for (const { readings } of this.unlistedReadings.values()) readings.delete(id);
  }

  /** Called with each report the registry updates on its own, outside any list request. */
  subscribe(listener: (entry: UsageReportEntry) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Merges usage an agent observed into the cached reports of the account it runs under, and
   * announces each one changed. Windows the observation does not name (per-model weekly limits)
   * keep their fetched values, and the cache keeps its fetch time, so the next refresh still
   * fetches them. With no windows, or no successful report to merge into, the report is
   * refetched instead, at most once a minute, and the windows it leaves unknown take the readings.
   * With no app listening, only reports a client already listed take the observation: nothing is
   * discovered or fetched, so a busy host doesn't spend the vendor's rate limit in the background.
   * Readings from an agent no client listed wait for the next listing.
   */
  async observeUsage(agentId: string, observation: UsageObservation): Promise<void> {
    const listening = this.listeners.size > 0;
    if (!listening && !this.byAgent.has(agentId)) {
      if (observation.windows.length === 0) return;
      const session = this.agents.usageSession(agentId);
      if (!session) return;
      const previous = this.unlistedReadings.get(agentId);
      const readings =
        previous?.sessionKey === session.sessionKey
          ? previous.readings
          : new Map<string, AgentObservedUsageWindow[]>();
      readings.set(
        observation.sourceId,
        latestReadings(readings.get(observation.sourceId), observation.windows),
      );
      this.unlistedReadings.set(agentId, { sessionKey: session.sessionKey, readings });
      return;
    }
    // This reading is newer than any held for the agent, so a held one must not land after it.
    this.unlistedReadings.get(agentId)?.readings.delete(observation.sourceId);
    await this.placeObservation(await this.observedReports(agentId), observation, listening);
  }

  private async placeObservation(
    reports: ReadonlyMap<string, KnownReport>,
    observation: UsageObservation,
    refetch: boolean,
  ): Promise<void> {
    for (const [id, report] of reports) {
      if (
        report.source.id !== observation.sourceId ||
        this.sources.get(report.source.id) !== report.source
      )
        continue;
      if (observation.windows.length > 0) {
        this.agentReadings.set(id, latestReadings(this.agentReadings.get(id), observation.windows));
        if (this.mergeObservation(id, observation.windows)) continue;
      }
      if (refetch) this.refetchObserved(id, this.known.get(id) ?? report);
    }
  }

  /** Places readings that arrived while no client had listed their agent. */
  private async placeUnlistedReadings(): Promise<void> {
    const pending = [...this.unlistedReadings];
    this.unlistedReadings.clear();
    await Promise.all(
      pending.map(async ([agentId, { sessionKey, readings }]) => {
        if (this.agents.usageSession(agentId)?.sessionKey !== sessionKey) return;
        const reports = await this.observedReports(agentId);
        for (const [sourceId, held] of readings) {
          const windows = held.filter((window) => !hasReset(window.resetsAt, this.now()));
          if (windows.length > 0)
            await this.placeObservation(reports, { sourceId, windows }, false);
        }
      }),
    );
  }

  private async observedReports(agentId: string): Promise<Map<string, KnownReport>> {
    const session = this.agents.usageSession(agentId);
    if (!session) {
      this.observedAgents.delete(agentId);
      return new Map();
    }
    const listed = this.byAgent.get(agentId);
    if (listed) {
      return listed.sessionKey === session.sessionKey
        ? listed.reports
        : this.discoverAgent(agentId);
    }
    const observed = this.observedAgents.get(agentId);
    if (observed?.sessionKey === session.sessionKey) return observed.reports;
    const reports = this.discover({
      kind: "session",
      provider: session.provider,
      model: session.model,
      env: session.env,
      launch: session.launch,
    });
    this.observedAgents.set(agentId, { sessionKey: session.sessionKey, reports });
    return reports;
  }

  /** Whether any cached report of the account took the observed windows. */
  private mergeObservation(id: string, windows: AgentObservedUsageWindow[]): boolean {
    let merged = false;
    for (const [cacheKey, cached] of this.cache) {
      const { entry } = cached;
      if (entry.id !== id || entry.report.status !== "available") continue;
      const report = mergeWindows(entry.report, windows);
      if (!report) continue;
      const at = new Date(this.now()).toISOString();
      const next: UsageReportEntry = { ...entry, fetchedAt: at, successfulAt: at, report };
      this.cache.set(cacheKey, { at: cached.at, entry: next });
      this.successful.set(cacheKey, { fetchedAt: at, report });
      this.announce(next);
      merged = true;
    }
    return merged;
  }

  private refetchObserved(id: string, known: KnownReport): void {
    const last = this.observedRefetchAt.get(id);
    const now = this.now();
    if (last !== undefined && now - last < OBSERVED_REFETCH_INTERVAL_MS) return;
    this.observedRefetchAt.set(id, now);
    void this.fetchId(id, known, true)
      .then((entry) => this.announce(entry))
      .catch((error) => this.logger.warn({ err: error }, "Observed usage refetch failed"));
  }

  private announce(entry: UsageReportEntry): void {
    for (const listener of this.listeners) {
      try {
        listener(entry);
      } catch (error) {
        this.logger.warn({ err: error }, "Usage report listener failed");
      }
    }
  }

  async listReports(options: ListUsageReportsOptions = {}): Promise<UsageReportEntry[]> {
    if (options.agentId !== undefined && options.reportIds !== undefined)
      throw new Error("agentId and reportIds cannot be combined");
    this.pruneAgents();
    await this.placeUnlistedReadings();
    let ids: string[];
    let reports = this.known;
    if (options.agentId !== undefined) {
      if (!this.agents.hasAgent(options.agentId))
        throw new Error(`Unknown agent: ${options.agentId}`);
      reports = await this.discoverAgent(options.agentId);
      this.mergeKnown();
      ids = [...reports.keys()];
    } else if (options.reportIds !== undefined) {
      ids = options.reportIds;
    } else {
      const [defaults] = await Promise.all([
        this.discover({ kind: "global" }, this.defaults),
        ...[...this.byAgent.keys()].map((agentId) => this.discoverAgent(agentId)),
      ]);
      this.defaults = defaults;
      this.mergeKnown();
      ids = [...this.known.keys()];
    }
    return Promise.all(
      [...new Set(ids)].flatMap((id) => {
        const known = reports.get(id);
        if (!known) return [];
        return [
          this.fetchId(id, known, options.forceRefresh).then((entry) => {
            options.onReport?.(entry);
            return entry;
          }),
        ];
      }),
    );
  }

  private pruneAgents(): void {
    for (const id of this.byAgent.keys()) {
      if (!this.agents.hasAgent(id)) this.byAgent.delete(id);
    }
    for (const id of this.observedAgents.keys()) {
      if (!this.agents.hasAgent(id)) this.observedAgents.delete(id);
    }
    for (const id of this.unlistedReadings.keys()) {
      if (!this.agents.hasAgent(id)) this.unlistedReadings.delete(id);
    }
    this.mergeKnown();
  }

  private async discoverAgent(agentId: string): Promise<Map<string, KnownReport>> {
    const session = this.agents.usageSession(agentId);
    if (!session) {
      this.byAgent.delete(agentId);
      return new Map();
    }
    const previous = this.byAgent.get(agentId);
    const reports = await this.discover({
      kind: "session",
      provider: session.provider,
      model: session.model,
      env: session.env,
      launch: session.launch,
    });
    const current = this.agents.usageSession(agentId);
    if (
      current?.sessionKey !== session.sessionKey ||
      current.provider !== session.provider ||
      current.model !== session.model
    ) {
      if (this.byAgent.get(agentId) === previous) this.byAgent.delete(agentId);
      return new Map();
    }

    this.byAgent.set(agentId, { sessionKey: session.sessionKey, reports });
    return reports;
  }

  private mergeKnown(): void {
    this.known.clear();
    for (const reports of [
      this.defaults,
      ...[...this.byAgent.values()].map((entry) => entry.reports),
    ]) {
      for (const [id, report] of reports) {
        if (this.sources.get(report.source.id) !== report.source) continue;
        const known = this.known.get(id);
        if (!known) {
          this.known.set(id, { ...report, logins: [...report.logins] });
          continue;
        }
        for (const login of report.logins) {
          if (!known.logins.some((existing) => loginKey(existing) === loginKey(login)))
            known.logins.push(login);
        }
      }
    }
    // Fetch freshness expires independently of successful snapshots. Retain only live identities.
    const active = this.activeCacheKeys();
    for (const key of this.successful.keys()) if (!active.has(key)) this.successful.delete(key);
    for (const key of this.cache.keys()) if (!active.has(key)) this.cache.delete(key);
    for (const key of this.failures.keys()) if (!active.has(key)) this.failures.delete(key);
  }

  private activeCacheKeys(): Set<string> {
    return new Set(
      [
        this.known,
        this.defaults,
        ...[...this.byAgent.values()].map((entry) => entry.reports),
      ].flatMap((reports) => [...reports].map(([id, report]) => cacheIdentity(id, report))),
    );
  }

  private async discover(
    scope: UsageScope,
    previous: ReadonlyMap<string, KnownReport> = new Map(),
  ): Promise<Map<string, KnownReport>> {
    const discovered = await Promise.all(
      [...this.sources.values()].map(async (source) => {
        const reports = new Map<string, KnownReport>();
        try {
          const accounts = z
            .array(
              z.object({
                key: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/),
                label: z.string().optional(),
                harness: z.string().min(1).optional(),
                input: z.json(),
              }),
            )
            .parse(await source.discover(scope));
          for (const account of accounts) {
            const id = `${source.id}:${account.key}`;
            const known = reports.get(id);
            // COMPAT(usageLoginHarness): added in v0.11.0, remove after 2027-04-05 once plugin floor >= v0.11.0.
            const login = { input: account.input, harness: account.harness ?? source.label };
            if (known) {
              if (!known.logins.some((existing) => loginKey(existing) === loginKey(login)))
                known.logins.push(login);
            } else reports.set(id, { source, logins: [login], label: account.label });
          }
        } catch (error) {
          this.logger.warn({ sourceId: source.id, err: error }, "Usage source discovery failed");
          // A failed store read does not confirm removal. Session discovery has no previous
          // mapping because a resumed agent may use a different launch environment.
          for (const [id, report] of previous) {
            if (report.source === source) reports.set(id, report);
          }
        }
        return reports;
      }),
    );
    const merged = new Map<string, KnownReport>();
    for (const reports of discovered) {
      for (const [id, report] of reports) merged.set(id, report);
    }
    return merged;
  }

  // COMPAT(providerUsageList): added in v0.1.98, remove after 2027-03-26.
  async listLegacyUsage(): Promise<{ fetchedAt: string; providers: ProviderUsage[] }> {
    const reports = await this.listReports();
    return {
      fetchedAt: reports.length
        ? reports.reduce(
            (oldest, entry) => (entry.fetchedAt < oldest ? entry.fetchedAt : oldest),
            reports[0]!.fetchedAt,
          )
        : new Date(this.now()).toISOString(),
      providers: reports.map((entry) => ({
        providerId: entry.sourceId,
        displayName: entry.account.label
          ? `${entry.sourceLabel} (${entry.account.label})`
          : entry.sourceLabel,
        status: entry.report.status,
        planLabel: entry.report.status === "available" ? (entry.report.planLabel ?? null) : null,
        windows: entry.report.status === "available" ? entry.report.windows : [],
        balances: entry.report.status === "available" ? (entry.report.balances ?? []) : [],
        details: entry.report.status === "available" ? (entry.report.details ?? []) : [],
        error: legacyError(entry.report, this.now()),
      })),
    };
  }

  private fetchId(id: string, known: KnownReport, forceRefresh = false): Promise<UsageReportEntry> {
    // Account identity groups cards; the ordered login set identifies a fetch result.
    const cacheKey = cacheIdentity(id, known);
    const cached = this.cache.get(cacheKey);
    if (!forceRefresh && cached && this.now() - cached.at < this.freshFor(cacheKey, cached.entry))
      return Promise.resolve(cached.entry);
    const pending = this.pending.get(cacheKey);
    if (pending) return pending;
    const request = (async () => {
      const fetchedAt = new Date(this.now()).toISOString();
      const outcome = await this.fetchWithFallback(known);
      const completedAt = new Date(this.now()).toISOString();
      const entry: UsageReportEntry = {
        id,
        sourceId: known.source.id,
        sourceLabel: known.source.label,
        icon: known.source.icon,
        account: { label: known.label },
        fetchedAt,
        ...outcome,
      };
      if (entry.report.status === "available") {
        entry.successfulAt = completedAt;
        entry.report = fillFromReadings(entry.report, this.currentReadings(id));
      } else {
        entry.lastSuccessful = this.successful.get(cacheKey);
      }
      if (
        this.sources.get(known.source.id) === known.source &&
        this.activeCacheKeys().has(cacheKey)
      ) {
        if (entry.report.status === "available") {
          this.dropFetchedReadings(id, entry.report);
          this.successful.set(cacheKey, {
            fetchedAt: completedAt,
            report: entry.report,
          });
        }
        if (entry.report.status === "error")
          this.failures.set(cacheKey, (this.failures.get(cacheKey) ?? 0) + 1);
        else this.failures.delete(cacheKey);
        this.writeCache(cacheKey, entry);
      }
      return entry;
    })();
    this.pending.set(cacheKey, request);
    void request.finally(() => {
      if (this.pending.get(cacheKey) === request) this.pending.delete(cacheKey);
    });
    return request;
  }

  /** The report's agent readings whose windows have not reset. */
  private currentReadings(id: string): AgentObservedUsageWindow[] {
    const now = this.now();
    const readings = (this.agentReadings.get(id) ?? []).filter(
      (reading) => !hasReset(reading.resetsAt, now),
    );
    if (readings.length > 0) this.agentReadings.set(id, readings);
    else this.agentReadings.delete(id);
    return readings;
  }

  /** Drops the readings of windows the fetch knew: its numbers are newer. */
  private dropFetchedReadings(
    id: string,
    report: Extract<UsageReport, { status: "available" }>,
  ): void {
    const known = new Set(
      report.windows
        .filter((window) => typeof window.usedPct === "number")
        .map((window) => window.id),
    );
    const readings = (this.agentReadings.get(id) ?? []).filter((reading) => !known.has(reading.id));
    if (readings.length > 0) this.agentReadings.set(id, readings);
    else this.agentReadings.delete(id);
  }

  /** How long a cached entry answers: the TTL, or a backoff from 30s after consecutive errors. */
  private freshFor(cacheKey: string, entry: UsageReportEntry): number {
    if (entry.report.status !== "error") return this.ttlMs;
    const failures = Math.max(1, this.failures.get(cacheKey) ?? 1);
    return Math.min(this.ttlMs, ERROR_RETRY_MS * 2 ** (failures - 1));
  }

  private writeCache(id: string, entry: UsageReportEntry): void {
    const at = this.now();
    for (const [cachedId, cached] of this.cache) {
      if (at - cached.at >= this.ttlMs) this.cache.delete(cachedId);
    }
    this.cache.set(id, { at, entry });
  }

  private async fetchBeforeDeadline(source: UsageSource, input: unknown): Promise<UsageReport> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<UsageReport>((resolve) => {
      timer = setTimeout(
        () => resolve({ status: "error", error: "Usage fetch timed out" }),
        this.deadlineMs,
      );
    });
    try {
      return await Promise.race([this.fetchLogin(source, input), deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchWithFallback(
    known: KnownReport,
  ): Promise<Pick<UsageReportEntry, "report" | "loginErrors">> {
    // Start each login within the same deadline window, then prefer discovery order.
    // Sequential deadlines can exceed the client's RPC timeout before all errors arrive.
    const attempts = known.logins.map((login) =>
      this.fetchBeforeDeadline(known.source, login.input),
    );
    const loginErrors: NonNullable<UsageReportEntry["loginErrors"]> = [];
    for (const [index, login] of known.logins.entries()) {
      const report = await attempts[index]!;
      if (report.status === "available") return { report };
      loginErrors.push({ harness: login.harness, report });
    }
    // COMPAT(usageLoginErrors): added in v0.11.0, remove after 2027-04-05 once app floor >= v0.11.0.
    // Keep the final single report so older apps still parse and display failed accounts.
    return { report: loginErrors[loginErrors.length - 1]!.report, loginErrors };
  }

  private async fetchLogin(source: UsageSource, input: unknown): Promise<UsageReport> {
    try {
      return UsageReportSchema.parse(await source.fetch(input));
    } catch (error) {
      this.logger.warn({ sourceId: source.id, err: error }, "Usage fetch failed");
      return { status: "error", error: error instanceof Error ? error.message : String(error) };
    }
  }
}

// The legacy RPC has only an error string; the current app owns its own presentation.
// COMPAT(providerUsageList): added in v0.1.98, remove after 2027-03-26.
function legacyProblem(problem: UsageProblem, now: number): string {
  if (problem.kind === "no_quota") return problem.detail;
  const remedy = problem.refreshedBy
    ? `Run ${problem.refreshedBy} to refresh it.`
    : "Sign in again.";
  if (problem.kind === "rejected") return `Login rejected (HTTP ${problem.status}). ${remedy}`;
  const elapsed = Math.max(0, now - Date.parse(problem.expiresAt));
  let ago = "just now";
  if (elapsed >= 86_400_000) ago = `${Math.floor(elapsed / 86_400_000)}d ago`;
  else if (elapsed >= 3_600_000) ago = `${Math.floor(elapsed / 3_600_000)}h ago`;
  else if (elapsed >= 60_000) ago = `${Math.floor(elapsed / 60_000)}m ago`;
  return `Login expired ${ago}. ${remedy}`;
}

// COMPAT(providerUsageList): added in v0.1.98, remove after 2027-03-26.
function legacyError(report: UsageReport, now: number): string | null {
  if (report.status === "error") return report.error;
  if (report.status === "unavailable") return legacyProblem(report.problem, now);
  return null;
}

/** The report with the observed windows' values, or null when it has none of those windows. */
function mergeWindows(
  report: Extract<UsageReport, { status: "available" }>,
  observed: AgentObservedUsageWindow[],
): Extract<UsageReport, { status: "available" }> | null {
  let matched = false;
  const windows = report.windows.map((window) => {
    const update = observed.find((candidate) => candidate.id === window.id);
    if (!update) return window;
    matched = true;
    const { runsOutAt: _runsOutAt, shortfallPct: _shortfallPct, ...rest } = window;
    return {
      ...rest,
      usedPct: update.usedPct,
      remainingPct: Math.max(0, 100 - update.usedPct),
      resetsAt: update.resetsAt ?? window.resetsAt ?? null,
      tone: toneFromUsedPct(update.usedPct),
    };
  });
  if (!matched) return null;
  // The observation is newer than the fetch the report came from.
  const { observedAt: _observedAt, ...rest } = report;
  return { ...rest, windows };
}

/** Held readings updated with newer ones, window by window. */
function latestReadings(
  held: AgentObservedUsageWindow[] | undefined,
  newer: AgentObservedUsageWindow[],
): AgentObservedUsageWindow[] {
  const ids = new Set(newer.map((window) => window.id));
  return [...newer, ...(held ?? []).filter((window) => !ids.has(window.id))];
}

/** Whether a window with this reset time has reset by `now`. Unknown resets never have. */
function hasReset(resetsAt: string | null | undefined, now: number): boolean {
  return !!resetsAt && Date.parse(resetsAt) <= now;
}

/**
 * The fetched report, with each window whose usage it left unknown taken from an agent's reading
 * of that window. Windows the fetch knows, and windows no agent read, stay as fetched.
 */
function fillFromReadings(
  report: Extract<UsageReport, { status: "available" }>,
  readings: AgentObservedUsageWindow[],
): Extract<UsageReport, { status: "available" }> {
  if (readings.length === 0) return report;
  const filled = mergeWindows(
    report,
    readings.filter((reading) =>
      report.windows.some(
        (window) => window.id === reading.id && typeof window.usedPct !== "number",
      ),
    ),
  );
  return filled ?? report;
}

// Inputs are opaque JSON locators. Canonical equality deduplicates discovery across scopes.
function loginKey(login: Login): string {
  return JSON.stringify(login, (_key, value) =>
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value,
  );
}

function cacheIdentity(id: string, known: KnownReport): string {
  return `${id}:${createHash("sha256")
    .update(JSON.stringify([known.label, known.logins.map(loginKey)]))
    .digest("hex")}`;
}
