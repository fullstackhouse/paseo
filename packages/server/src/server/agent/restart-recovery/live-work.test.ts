import { expect, test } from "vitest";
import type { AgentBackgroundWorkItem } from "../background-work/index.js";
import type { ProviderSubagentDescriptor } from "../provider-subagents/store.js";
import { describeLiveWork } from "./live-work.js";

function subagent(overrides: Partial<ProviderSubagentDescriptor>): ProviderSubagentDescriptor {
  return {
    id: "task",
    parentAgentId: "lead",
    parentSubagentId: null,
    provider: "claude",
    title: null,
    description: null,
    status: "running",
    createdAt: "2026-11-26T10:00:00.000Z",
    updatedAt: "2026-11-26T10:00:00.000Z",
    toolCallId: null,
    cwd: null,
    subtitle: null,
    workedMs: 0,
    runStartedAt: null,
    ...overrides,
  };
}

function work(overrides: Partial<AgentBackgroundWorkItem>): AgentBackgroundWorkItem {
  return {
    id: "shell",
    kind: "shell",
    description: null,
    startedAt: "2026-11-26T10:00:00.000Z",
    ...overrides,
  };
}

function source(internal = false) {
  return {
    getAgent: (id: string) => (id === "lead" ? { internal } : null),
    listLiveProviderSubagents: () => [
      subagent({ id: "a", title: "Build detector phase 1" }),
      subagent({ id: "b", description: "Migrate catalog" }),
      // A Claude subagent with no name is titled by its type.
      subagent({
        id: "e",
        title: "general-purpose",
        description: "Review PR #4212",
        runStartedAt: "2026-12-21T17:05:42.000Z",
      }),
      subagent({ id: "c", title: "Review lane A", parentSubagentId: "a" }),
      subagent({ id: "d", title: "Finished", status: "completed" }),
    ],
    listAgentBackgroundWork: () => [
      work({ id: "gate", description: "Run the validation gate" }),
      work({ id: "watch", kind: "monitor", description: "gate step results" }),
      work({ id: "x", kind: "other" }),
      // A heartbeat is the daemon's own work and survives the restart.
      work({ id: "heartbeat:check-in", kind: "heartbeat", description: "Check in" }),
    ],
  };
}

test("labels running top-level subagents, shells and monitors", () => {
  expect(describeLiveWork(source(), "lead")).toEqual([
    "Subagent: Build detector phase 1, started 2026-11-26 10:00 UTC",
    "Subagent: Migrate catalog, started 2026-11-26 10:00 UTC",
    "Subagent: Review PR #4212 (general-purpose), started 2026-12-21 17:05 UTC",
    "Background shell: Run the validation gate, started 2026-11-26 10:00 UTC",
    "Monitor: gate step results, started 2026-11-26 10:00 UTC",
    "Background job: x, started 2026-11-26 10:00 UTC",
  ]);
});

test("leaves out a start time it can't read", () => {
  const label = describeLiveWork(
    {
      getAgent: () => ({}),
      listLiveProviderSubagents: () => [],
      listAgentBackgroundWork: () => [work({ description: "build", startedAt: "" })],
    },
    "lead",
  );
  expect(label).toEqual(["Background shell: build"]);
});

test("has nothing for unloaded and private agents", () => {
  expect(describeLiveWork(source(), "other")).toEqual([]);
  expect(describeLiveWork(source(true), "lead")).toEqual([]);
});
