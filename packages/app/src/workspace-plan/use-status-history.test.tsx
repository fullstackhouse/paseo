/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { PluginStatusHistoryRequest } from "@getpaseo/plugin/client";
import { statusHistoryStore } from "@/plugins/workspace-summary/status-handlers";
import { useStatusHistory } from "./use-status-history";

const SERVER = "history-host";
let release: (() => void) | null = null;

afterEach(() => {
  cleanup();
  release?.();
  release = null;
});

/** A plugin that has `total` updates and gives two at a time. */
function serve(source: { total: number; failing?: boolean }) {
  release = statusHistoryStore.add(SERVER, async ({ before }: PluginStatusHistoryRequest) => {
    if (source.failing) throw new Error("offline");
    const end = before ?? source.total;
    const start = Math.max(0, end - 2);
    const updates = [];
    for (let at = end; at > start; at -= 1) {
      updates.push({ at, state: "working" as const, summary: `Update ${at}` });
    }
    return { agentId: "a", timeline: [], updates, before: start || null };
  });
}

function render() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    ({ updatedAt }) =>
      useStatusHistory({ serverId: SERVER, workspaceId: "w", agentId: null, updatedAt }),
    { wrapper, initialProps: { updatedAt: 1 } },
  );
}

const times = (state: { updates: readonly { at: number }[] }) => state.updates.map(({ at }) => at);

describe("useStatusHistory", () => {
  it("keeps the older pages open when a new update arrives", async () => {
    const source = { total: 6 };
    serve(source);
    const { result, rerender } = render();
    await waitFor(() => expect(times(result.current)).toEqual([6, 5]));
    act(() => result.current.loadOlder?.());
    await waitFor(() => expect(times(result.current)).toEqual([6, 5, 4, 3]));

    source.total = 7;
    rerender({ updatedAt: 2 });
    await waitFor(() => expect(times(result.current)).toEqual([7, 6, 5, 4]));
    expect(result.current.updateCount).toBe(7);
  });

  it("says when an older page didn't come, and keeps the ones it has", async () => {
    const source = { total: 6, failing: false };
    serve(source);
    const { result } = render();
    await waitFor(() => expect(times(result.current)).toEqual([6, 5]));
    source.failing = true;
    act(() => result.current.loadOlder?.());
    await waitFor(() => expect(result.current.olderFailed).toBe(true));
    expect(result.current.failed).toBe(false);
    expect(times(result.current)).toEqual([6, 5]);
  });
});
