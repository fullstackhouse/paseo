import { describe, expect, it } from "vitest";
import {
  needsShowAll,
  resolveStartedHost,
  resolveSuggestionCardState,
} from "./suggestion-card-state";

const WAITING = { status: "waiting" as const, version: 1, hints: { host: "MacBook" } };
const LOCAL_START = { hostLabel: "MacBook", destinationServerId: "macbook", agentId: "b1" };

describe("resolveSuggestionCardState", () => {
  it("waits with the suggested host while another host exists", () => {
    expect(
      resolveSuggestionCardState({ item: WAITING, localStart: null, otherHostCount: 1 }),
    ).toEqual({ kind: "waiting", suggestedHost: "MacBook" });
  });

  it("asks to update Paseo for a newer suggestion shape", () => {
    expect(
      resolveSuggestionCardState({
        item: { ...WAITING, version: 2 },
        localStart: null,
        otherHostCount: 1,
      }),
    ).toEqual({ kind: "outdated", suggestedHost: "MacBook" });
  });

  it("points to Settings when the app has no other host", () => {
    expect(
      resolveSuggestionCardState({ item: WAITING, localStart: null, otherHostCount: 0 }),
    ).toEqual({ kind: "noHost" });
  });

  it("shows a local start as started while the agent's host hasn't recorded it", () => {
    expect(
      resolveSuggestionCardState({ item: WAITING, localStart: LOCAL_START, otherHostCount: 1 }),
    ).toEqual({ kind: "started", hostLabel: "MacBook", agentId: "b1", reported: false });
  });

  it("follows the recorded outcome", () => {
    expect(
      resolveSuggestionCardState({
        item: { ...WAITING, status: "started", started: { hostLabel: "Studio", agentId: "s1" } },
        localStart: null,
        otherHostCount: 1,
      }),
    ).toEqual({ kind: "started", hostLabel: "Studio", agentId: "s1", reported: true });
    expect(
      resolveSuggestionCardState({
        item: { ...WAITING, status: "dismissed" },
        localStart: null,
        otherHostCount: 0,
      }),
    ).toEqual({ kind: "dismissed" });
  });
});

describe("needsShowAll", () => {
  it("offers Show all past three lines or a long paragraph", () => {
    expect(needsShowAll("one\ntwo\nthree")).toBe(false);
    expect(needsShowAll("one\ntwo\nthree\nfour")).toBe(true);
    expect(needsShowAll("x".repeat(241))).toBe(true);
  });
});

describe("resolveStartedHost", () => {
  const hosts = [
    { serverId: "mac-1", label: "MacBook" },
    { serverId: "mac-2", label: "MacBook" },
  ];

  it("prefers the host this app started on, then the one that has the agent", () => {
    const hasAgent = (serverId: string) => serverId === "mac-2";
    expect(
      resolveStartedHost({
        hostLabel: "MacBook",
        agentId: "b1",
        hosts,
        hasAgent,
        rememberedServerId: "x",
      }),
    ).toBe("x");
    expect(
      resolveStartedHost({
        hostLabel: "MacBook",
        agentId: "b1",
        hosts,
        hasAgent,
        rememberedServerId: null,
      }),
    ).toBe("mac-2");
    expect(
      resolveStartedHost({
        hostLabel: "Studio",
        agentId: "b1",
        hosts,
        hasAgent,
        rememberedServerId: null,
      }),
    ).toBeNull();
  });
});
