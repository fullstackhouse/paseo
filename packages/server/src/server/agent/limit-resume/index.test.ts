import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { parseStoredAgentRecord, type StoredAgentRecord } from "../agent-storage.js";
import {
  createLimitResume,
  MIN_RETRY_MS,
  PROBE_SETTLE_MS,
  RESET_GRACE_MS,
  SLOW_PROBE_MS,
  STAGGER_MS,
} from "./index.js";

const START = Date.parse("2026-12-03T09:00:00Z");
const WEEKLY = "You've hit your weekly limit · resets Dec 3 at 2pm (UTC)";
const RESET = Date.parse("2026-12-03T14:00:00Z");
const PROMPT = "Resume working.";

// In memory: timers here are fake, and disk writes would not settle inside a fake tick.
// agent-storage.test.ts covers the stored field.
function memoryStorage() {
  const records = new Map<string, StoredAgentRecord>();
  return {
    async upsert(record: StoredAgentRecord) {
      records.set(record.id, record);
    },
    async get(id: string) {
      return records.get(id) ?? null;
    },
    async listAll() {
      const snapshot = [...records.values()];
      await afterListAll?.();
      return snapshot;
    },
    async setLimitWait(id: string, limitWait: StoredAgentRecord["limitWait"]) {
      await beforeWrite?.(id, limitWait);
      const record = records.get(id);
      if (!record) return false;
      records.set(id, { ...record, limitWait });
      return true;
    },
    async dropLimitWait(id: string, offerResume: boolean) {
      const record = records.get(id);
      if (!record) return;
      const lost = offerResume && (record.interruptedWork?.length ?? 0) > 0;
      records.set(id, {
        ...record,
        limitWait: undefined,
        ...(lost ? { interruptedAt: record.interruptedAt ?? new Date().toISOString() } : {}),
      });
    },
  };
}

// Runs inside each setLimitWait, before it writes: lets a test act while a write is in flight.
let beforeWrite:
  | ((id: string, limitWait: StoredAgentRecord["limitWait"]) => Promise<void>)
  | undefined;
// Runs after listAll took its snapshot: lets a write land that the snapshot then misses.
let afterListAll: (() => Promise<void>) | undefined;
let reported: string[];

let storage: ReturnType<typeof memoryStorage>;
let dispatched: string[];
let busy: Set<string>;
let failDispatch: Set<string>;
// Someone starts a turn on these just as the resume is sent, so the send is refused as busy.
let startsBusy: Set<string>;
let hangDispatch: Set<string>;
// Sends that start, then fail once their promise resolves.
let lateFail: Map<string, Promise<void>>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(START);
  storage = memoryStorage();
  dispatched = [];
  busy = new Set();
  failDispatch = new Set();
  startsBusy = new Set();
  hangDispatch = new Set();
  lateFail = new Map();
  beforeWrite = undefined;
  afterListAll = undefined;
  reported = [];
});

afterEach(() => {
  vi.useRealTimers();
});

async function addAgent(id: string, extra: Record<string, unknown> = {}) {
  await storage.upsert(
    parseStoredAgentRecord({
      id,
      lastStatus: "idle",
      provider: "claude",
      cwd: "/tmp",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...extra,
    }),
  );
}

function create(eligible: (record: StoredAgentRecord) => boolean = () => true) {
  return createLimitResume({
    storage,
    eligible: async (record) => eligible(record),
    busy: (id) => busy.has(id),
    prompt: () => PROMPT,
    dispatch: async (id, prompt) => {
      if (startsBusy.has(id)) {
        busy.add(id);
        throw new Error("Agent is running");
      }
      if (failDispatch.has(id)) throw new Error("gone");
      dispatched.push(`${id}:${prompt}`);
      if (hangDispatch.has(id)) await new Promise(() => {});
      const late = lateFail.get(id);
      if (late) {
        lateFail.delete(id);
        await late;
        throw new Error("load failed");
      }
    },
    report: (subject) => {
      reported.push(subject);
    },
  });
}

async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
}

test("a turn that ends on a limit marks the agent; other failures don't", async () => {
  await addAgent("a");
  await addAgent("b");
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct", error: "Tool permission denied" });
  expect((await storage.get("a"))?.limitWait).toEqual({
    account: "acct",
    since: new Date(START).toISOString(),
    retryAt: new Date(RESET + RESET_GRACE_MS).toISOString(),
  });
  expect((await storage.get("b"))?.limitWait).toBeUndefined();
  resume.close();
});

test("at the reset one agent probes, then the rest resume a few seconds apart", async () => {
  for (const id of ["a", "b", "c"]) await addAgent(id);
  const resume = create();
  for (const id of ["a", "b", "c"]) {
    await resume.turnEnded({ agentId: id, account: "acct", error: WEEKLY });
    await advance(1000);
  }
  await advance(RESET + RESET_GRACE_MS - Date.now() - 1);
  expect(dispatched).toEqual([]);
  await advance(1);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  await advance(PROBE_SETTLE_MS - 1);
  expect(dispatched).toHaveLength(1);
  await advance(1);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`]);
  await advance(STAGGER_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`, `c:${PROMPT}`]);
  expect((await storage.get("c"))?.limitWait).toBeUndefined();
  resume.close();
});

test("a probe that completes releases the rest at once", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now());
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  await resume.turnEnded({ agentId: "a", account: "acct" });
  await advance(0);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`]);
  resume.close();
});

test("a probe that hits the limit again re-arms from the new reset and resumes no one else", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now());
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  const later = "You've hit your weekly limit · resets Dec 4 at 2pm (UTC)";
  await resume.turnEnded({ agentId: "a", account: "acct", error: later });
  await advance(PROBE_SETTLE_MS + STAGGER_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  expect((await storage.get("a"))?.limitWait?.retryAt).toBe(
    new Date(RESET + 86_400_000 + RESET_GRACE_MS).toISOString(),
  );
  await advance(RESET + 86_400_000 + RESET_GRACE_MS - Date.now());
  // The longest-waiting agent probes first.
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`]);
  resume.close();
});

test("any successful turn on the account probes its waiting agents before the reset", async () => {
  for (const id of ["a", "b", "other"]) await addAgent(id);
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "other", account: "another", error: WEEKLY });
  await resume.turnEnded({ agentId: "fresh", account: "acct" });
  await advance(MIN_RETRY_MS);
  // One probe first, once the retry floor since the last refusal has passed: a turn already in
  // flight when the limit hit can still complete.
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  await resume.turnEnded({ agentId: "a", account: "acct" });
  await advance(0);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`]);
  expect((await storage.get("other"))?.limitWait).toBeDefined();
  resume.close();
});

test("a completed turn while the limit still holds costs one refused probe, not every agent", async () => {
  for (const id of ["a", "b", "c"]) await addAgent(id);
  const resume = create();
  for (const id of ["a", "b", "c"])
    await resume.turnEnded({ agentId: id, account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "inflight", account: "acct" });
  await advance(MIN_RETRY_MS + STAGGER_MS * 3);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  resume.close();
});

test("completed turns during a release don't interrupt it", async () => {
  for (const id of ["a", "b", "c", "d"]) await addAgent(id);
  const resume = create();
  for (const id of ["a", "b", "c", "d"])
    await resume.turnEnded({ agentId: id, account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now());
  await resume.turnEnded({ agentId: "a", account: "acct" });
  await advance(0);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`]);
  await resume.turnEnded({ agentId: "b", account: "acct" });
  await resume.turnEnded({ agentId: "elsewhere", account: "acct" });
  await advance(STAGGER_MS * 2);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`, `c:${PROMPT}`, `d:${PROMPT}`]);
  resume.close();
});

test("a refusal whose reset already passed waits before probing again", async () => {
  await addAgent("a");
  const resume = create();
  const past = new Date(Date.now() - 1000).toISOString();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY, resetsAt: past });
  await advance(MIN_RETRY_MS - 1);
  expect(dispatched).toEqual([]);
  await advance(1);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  resume.close();
});

test("without start, waits stored by an earlier daemon are cleared and never resumed", async () => {
  const now = new Date().toISOString();
  await addAgent("copied", {
    limitWait: { account: "acct", since: "2026-01-01T00:00:00Z", retryAt: now },
  });
  await addAgent("live");
  const resume = create();
  await resume.discardStored();
  expect((await storage.get("copied"))?.limitWait).toBeUndefined();
  await resume.turnEnded({ agentId: "live", account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now() + PROBE_SETTLE_MS + STAGGER_MS);
  expect(dispatched).toEqual([`live:${PROMPT}`]);
  resume.close();
});

test("a spend limit probes every half hour, since raising the cap frees it before the reset", async () => {
  await addAgent("a");
  const resume = create();
  const spend =
    "You've hit your monthly spend limit · raise it at claude.ai/settings/usage · your weekly limit resets Dec 7 at 12pm (UTC)";
  await resume.turnEnded({ agentId: "a", account: "acct", error: spend });
  await advance(SLOW_PROBE_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  await resume.turnEnded({ agentId: "a", account: "acct", error: spend });
  await advance(SLOW_PROBE_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`, `a:${PROMPT}`]);
  resume.close();
});

test("a limit with no reset time probes every half hour", async () => {
  await addAgent("a");
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: "Credit balance is too low" });
  await advance(SLOW_PROBE_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  resume.close();
});

test("the reset time the provider reported wins over the text", async () => {
  await addAgent("a");
  const resume = create();
  const resetsAt = new Date(START + 3_600_000).toISOString();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY, resetsAt });
  await advance(3_600_000 + RESET_GRACE_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  resume.close();
});

test("waits survive a restart: start re-arms them, and a reset that passed fires at once", async () => {
  const wait = (retryAt: number, since = START) => ({
    limitWait: {
      account: "acct",
      since: new Date(since).toISOString(),
      retryAt: new Date(retryAt).toISOString(),
    },
  });
  await addAgent("old", wait(START - 60_000, START - 7_200_000));
  await addAgent("archived", { ...wait(START - 60_000, START - 9_000_000), archivedAt: "x" });
  await addAgent("later", wait(START + 600_000, START - 3_600_000));
  const resume = create();
  await resume.start();
  await advance(0);
  // The newest wait decides when the account is tried.
  expect(dispatched).toEqual([]);
  await advance(600_000);
  expect(dispatched).toEqual([`old:${PROMPT}`]);
  await advance(PROBE_SETTLE_MS);
  expect(dispatched).toEqual([`old:${PROMPT}`, `later:${PROMPT}`]);
  resume.close();
});

test("a probe that can't be sent keeps its wait, moves to the back, and the account retries later", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  failDispatch.add("a");
  failDispatch.add("b");
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await advance(1000);
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now() + STAGGER_MS);
  // One failed send: no cascade through the account, and no wait erased.
  expect((await storage.get("a"))?.limitWait?.account).toBe("acct");
  expect((await storage.get("b"))?.limitWait?.account).toBe("acct");
  failDispatch.clear();
  await advance(SLOW_PROBE_MS);
  // "a" went to the back of the line, so "b" probes next.
  expect(dispatched).toEqual([`b:${PROMPT}`]);
  resume.close();
});

test("a completed turn soon after a refusal waits out the retry floor", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  const resume = create();
  const far = new Date(Date.now() + 3 * 86_400_000).toISOString();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY, resetsAt: far });
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY, resetsAt: far });
  await resume.turnEnded({ agentId: "x", account: "acct" });
  await advance(MIN_RETRY_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY, resetsAt: far });
  await resume.turnEnded({ agentId: "y", account: "acct" });
  await advance(MIN_RETRY_MS - 1);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  await advance(1);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`]);
  resume.close();
});

test("an agent the user already resumed is left alone", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  busy.add("a");
  await advance(RESET + RESET_GRACE_MS - Date.now());
  expect(dispatched).toEqual([`b:${PROMPT}`]);
  resume.close();
});

test("a probe that fails on something else tries again in half an hour", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now());
  await resume.turnEnded({ agentId: "a", account: "acct", error: "API Error: Connection error." });
  await advance(PROBE_SETTLE_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  await advance(SLOW_PROBE_MS - PROBE_SETTLE_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`]);
  resume.close();
});

test("an agent's own turn that ends on anything but a limit clears its wait", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  // The user resumed "a" by hand and it failed on a tool error.
  await resume.turnEnded({ agentId: "a", account: "acct", error: "Tool permission denied" });
  expect((await storage.get("a"))?.limitWait).toBeUndefined();
  expect((await storage.get("b"))?.limitWait).toBeDefined();
  resume.close();
});

test("a probe whose send never settles still lets the rest go", async () => {
  for (const id of ["a", "b", "c"]) await addAgent(id);
  hangDispatch.add("a");
  hangDispatch.add("b");
  const resume = create();
  for (const id of ["a", "b", "c"])
    await resume.turnEnded({ agentId: id, account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now() + PROBE_SETTLE_MS + STAGGER_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`, `c:${PROMPT}`]);
  resume.close();
});

test("after a restart, the retry floor still counts from the stored refusal", async () => {
  const since = new Date(Date.now() - 60_000).toISOString();
  const retryAt = new Date(Date.now() + 3 * 86_400_000).toISOString();
  await addAgent("a", { limitWait: { account: "acct", since, retryAt } });
  const resume = create();
  await resume.start();
  await resume.turnEnded({ agentId: "x", account: "acct" });
  await advance(MIN_RETRY_MS - 60_000 - 1);
  expect(dispatched).toEqual([]);
  await advance(1);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  resume.close();
});

test("a resumed agent hears which background work a restart killed", async () => {
  await addAgent("a", { interruptedWork: ["Monitor: Watch the deploy"] });
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now());
  expect(dispatched).toHaveLength(1);
  expect(dispatched[0]).toContain("a:Resume working.");
  expect(dispatched[0]).toContain("- Monitor: Watch the deploy");
  resume.close();
});

test("a dropped wait whose background work was killed is offered in Resume all", async () => {
  const now = new Date().toISOString();
  const limitWait = { account: "acct", since: now, retryAt: now };
  await addAgent("lost", { limitWait, interruptedWork: ["Background shell: build"] });
  await addAgent("plain", { limitWait });
  const resume = create();
  await resume.discardStored();
  expect(await storage.get("lost")).toMatchObject({ interruptedAt: expect.any(String) });
  expect((await storage.get("lost"))?.limitWait).toBeUndefined();
  expect((await storage.get("plain"))?.interruptedAt).toBeUndefined();
  resume.close();
});

test("a cancelled turn clears the agent's wait, and a cancelled probe doesn't release the rest", async () => {
  for (const id of ["a", "b", "c"]) await addAgent(id);
  const resume = create();
  for (const id of ["a", "b", "c"])
    await resume.turnEnded({ agentId: id, account: "acct", error: WEEKLY });
  // The user resumed "c" by hand, then stopped it.
  await resume.turnEnded({ agentId: "c", account: "acct", canceled: true });
  expect((await storage.get("c"))?.limitWait).toBeUndefined();
  await advance(RESET + RESET_GRACE_MS - Date.now());
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  // The user stops the probe: nothing says the limit lifted.
  await resume.turnEnded({ agentId: "a", account: "acct", canceled: true });
  await advance(PROBE_SETTLE_MS + STAGGER_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  await advance(SLOW_PROBE_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`]);
  resume.close();
});

test("a refusal that lands while the probe's wait is being cleared stops the probe", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  beforeWrite = async (id) => {
    if (id !== "a") return;
    beforeWrite = undefined;
    await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  };
  await advance(RESET + RESET_GRACE_MS - Date.now());
  expect(dispatched).toEqual([]);
  resume.close();
});

test("a probe refused under another account key (its model changed) still re-arms its waiter", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct1", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct1", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now());
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  await resume.turnEnded({ agentId: "a", account: "acct2", error: WEEKLY });
  await advance(PROBE_SETTLE_MS + STAGGER_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  resume.close();
});

test("a send that fails after the release began still leaves the account armed", async () => {
  await addAgent("a");
  const resume = create();
  let failNow!: () => void;
  lateFail.set(
    "a",
    new Promise<void>((resolve) => {
      failNow = resolve;
    }),
  );
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now() + PROBE_SETTLE_MS + 1);
  failNow();
  await advance(0);
  expect((await storage.get("a"))?.limitWait?.account).toBe("acct");
  await advance(SLOW_PROBE_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`, `a:${PROMPT}`]);
  resume.close();
});

test("dropping stored waits offers Resume all only to agents limit-resume would have resumed", async () => {
  const now = new Date().toISOString();
  const limitWait = { account: "acct", since: now, retryAt: now };
  const lost = { limitWait, interruptedWork: ["Background shell: build"] };
  await addAgent("mine", lost);
  await addAgent("owned", {
    ...lost,
    owner: { kind: "daemon", daemonId: "hub", executionId: "run" },
  });
  await addAgent("archived-ws", { ...lost, workspaceId: "gone" });
  const resume = create((record) => record.workspaceId !== "gone");
  await resume.discardStored();
  expect(await storage.get("mine")).toMatchObject({ interruptedAt: expect.any(String) });
  for (const id of ["owned", "archived-ws"]) {
    expect((await storage.get(id))?.interruptedAt).toBeUndefined();
    expect((await storage.get(id))?.limitWait).toBeUndefined();
  }
  resume.close();
});

test("a stored wait with an unreadable time still lets a completed turn probe", async () => {
  const retryAt = new Date(Date.now() + 3 * 86_400_000).toISOString();
  await addAgent("a", { limitWait: { account: "acct", since: "garbage", retryAt } });
  const resume = create();
  await resume.start();
  await resume.turnEnded({ agentId: "x", account: "acct" });
  await advance(0);
  expect(dispatched).toEqual([`a:${PROMPT}`]);
  resume.close();
});

test("a release builds each prompt from the agent's record as it is when its turn comes", async () => {
  await addAgent("a");
  await addAgent("c");
  await addAgent("b", { interruptedWork: ["Monitor: Watch the deploy"] });
  const resume = create();
  for (const id of ["a", "c", "b"]) {
    await resume.turnEnded({ agentId: id, account: "acct", error: WEEKLY });
    await advance(1000);
  }
  await advance(RESET + RESET_GRACE_MS - Date.now());
  await resume.turnEnded({ agentId: "a", account: "acct" });
  await advance(0);
  expect(dispatched).toEqual([`a:${PROMPT}`, `c:${PROMPT}`]);
  // "b" ran meanwhile (its snapshot dropped the list) and is waiting again before its turn.
  const b = await storage.get("b");
  await storage.upsert({ ...b!, interruptedWork: undefined });
  await advance(STAGGER_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`, `c:${PROMPT}`, `b:${PROMPT}`]);
  resume.close();
});

test("paused for shutdown, refusals are still recorded but nothing is sent", async () => {
  await addAgent("a");
  const resume = create();
  resume.pause();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  expect((await storage.get("a"))?.limitWait?.account).toBe("acct");
  await advance(RESET + RESET_GRACE_MS - Date.now() + PROBE_SETTLE_MS);
  expect(dispatched).toEqual([]);
  resume.close();
});

test("a probe send that fails late doesn't cut short a release already running", async () => {
  for (const id of ["a", "b", "c"]) await addAgent(id);
  const resume = create();
  let failNow!: () => void;
  lateFail.set(
    "a",
    new Promise<void>((resolve) => {
      failNow = resolve;
    }),
  );
  for (const id of ["a", "b", "c"])
    await resume.turnEnded({ agentId: id, account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now() + PROBE_SETTLE_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`]);
  failNow();
  await advance(STAGGER_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`, `c:${PROMPT}`]);
  // The failed probe agent keeps its wait and is tried again later.
  expect((await storage.get("a"))?.limitWait?.account).toBe("acct");
  await advance(SLOW_PROBE_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`, `c:${PROMPT}`, `a:${PROMPT}`]);
  resume.close();
});

test("a release send that fails keeps that agent's wait for a later try", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  failDispatch.add("b");
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now());
  await resume.turnEnded({ agentId: "a", account: "acct" });
  await advance(0);
  expect((await storage.get("b"))?.limitWait?.account).toBe("acct");
  failDispatch.clear();
  await advance(SLOW_PROBE_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`]);
  resume.close();
});

test("a failed release send whose record write also fails is reported, never left unhandled", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  failDispatch.add("b");
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now());
  beforeWrite = async (id, wait) => {
    if (id === "b" && wait) throw new Error("ENOSPC");
  };
  await resume.turnEnded({ agentId: "a", account: "acct" });
  await advance(0);
  expect(reported.filter((subject) => subject === "b")).toHaveLength(2);
  resume.close();
});

test("a wait put back just after the release's last read still gets the account tried again", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  failDispatch.add("b");
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now());
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  // b's failed send puts its wait back only once the release's final read has its snapshot.
  beforeWrite = async (id, wait) => {
    if (id === "b" && wait) await gate;
  };
  let reads = 0;
  afterListAll = async () => {
    reads += 1;
    // The release's first read lists who to resume; its second (final) one checks who is left.
    if (reads === 2) {
      release();
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  await resume.turnEnded({ agentId: "a", account: "acct" });
  await advance(0);
  expect((await storage.get("b"))?.limitWait?.account).toBe("acct");
  failDispatch.clear();
  afterListAll = undefined;
  await advance(SLOW_PROBE_MS);
  expect(dispatched).toEqual([`a:${PROMPT}`, `b:${PROMPT}`]);
  resume.close();
});

test("an agent someone started just as its resume went out doesn't get its wait back", async () => {
  for (const id of ["a", "b"]) await addAgent(id);
  startsBusy.add("b");
  const resume = create();
  await resume.turnEnded({ agentId: "a", account: "acct", error: WEEKLY });
  await resume.turnEnded({ agentId: "b", account: "acct", error: WEEKLY });
  await advance(RESET + RESET_GRACE_MS - Date.now());
  await resume.turnEnded({ agentId: "a", account: "acct" });
  await advance(0);
  // Its own turn marks it again if the limit refuses it.
  expect((await storage.get("b"))?.limitWait).toBeUndefined();
  resume.close();
});
