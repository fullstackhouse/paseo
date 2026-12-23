import { describe, expect, it } from "vitest";
import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import { resolveProjectCardSetup } from "./project-card-setup";

const LEVELS = [
  { id: "low", label: "Low" },
  { id: "high", label: "High" },
];

const entries = [
  {
    provider: "codex",
    status: "ready",
    enabled: true,
    models: [{ provider: "codex", id: "gpt-6", label: "GPT-6", isDefault: true }],
  },
  {
    provider: "claude",
    status: "ready",
    enabled: true,
    models: [
      { provider: "claude", id: "opus-old", label: "Old", legacy: true, thinkingOptions: LEVELS },
      { provider: "claude", id: "haiku", label: "Haiku", thinkingOptions: LEVELS },
      {
        provider: "claude",
        id: "opus-new",
        label: "New",
        isDefault: true,
        thinkingOptions: LEVELS,
        defaultThinkingOptionId: "low",
      },
    ],
  },
] as ProviderSnapshotEntry[];

function setup(modelId: string, thinkingOptionId = "high") {
  return {
    provider: "claude",
    modelId,
    modeId: "plan",
    thinkingOptionId,
    featureValues: { fast: true },
  };
}

describe("resolveProjectCardSetup", () => {
  it("restores a current model exactly, even when it is not the default", () => {
    expect(resolveProjectCardSetup(setup("haiku"), entries)).toEqual(setup("haiku"));
  });

  it("replaces a superseded model with the default of the same provider and keeps the rest", () => {
    expect(resolveProjectCardSetup(setup("opus-old"), entries)).toEqual(setup("opus-new"));
  });

  it("replaces a model the provider no longer lists", () => {
    expect(resolveProjectCardSetup(setup("opus-gone"), entries)).toEqual(setup("opus-new"));
  });

  it("uses the new model's default thinking when it lacks the saved level", () => {
    expect(resolveProjectCardSetup(setup("opus-old", "max"), entries)).toEqual(
      setup("opus-new", "low"),
    );
  });

  it("keeps the saved setup while the provider's models are unknown", () => {
    expect(resolveProjectCardSetup(setup("opus-old"), undefined)).toEqual(setup("opus-old"));
  });
});
