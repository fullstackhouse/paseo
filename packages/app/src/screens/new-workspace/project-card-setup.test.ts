import { describe, expect, it } from "vitest";
import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import { resolveProjectCard, resolveProjectCardSetup } from "./project-card-setup";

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

describe("resolveProjectCard", () => {
  const profile = {
    id: "p1",
    name: "opus",
    provider: "claude",
    model: "opus-new",
    modeId: "auto",
    thinkingOptionId: "low",
    systemPrompt: "Be brief",
  };
  const saved = { ...setup("haiku"), profileId: "p1" };

  it("applies the profile's current values instead of the saved ones", () => {
    expect(resolveProjectCard(saved, entries, [profile])).toEqual({
      profile,
      setup: {
        provider: "claude",
        modelId: "opus-new",
        modeId: "auto",
        thinkingOptionId: "low",
        options: { fast: true },
        systemPrompt: "Be brief",
      },
    });
  });

  it("falls back to the saved values when the profile was deleted or is not loaded", () => {
    const fallback = {
      profile: null,
      setup: {
        provider: "claude",
        modelId: "haiku",
        modeId: "plan",
        thinkingOptionId: "high",
        options: { fast: true },
        systemPrompt: "",
      },
    };
    expect(resolveProjectCard(saved, entries, [])).toEqual(fallback);
    expect(resolveProjectCard(saved, entries, null)).toEqual(fallback);
  });

  it("keeps the saved values a profile leaves blank, except thinking saved for another model", () => {
    const loose = { id: "p1", name: "opus", provider: "claude", model: "haiku" };
    expect(resolveProjectCard(saved, entries, [loose]).setup).toMatchObject({
      modeId: "plan",
      thinkingOptionId: "high",
    });
    expect(
      resolveProjectCard(saved, entries, [{ ...loose, model: "opus-new" }]).setup,
    ).toMatchObject({ modelId: "opus-new", modeId: "plan", thinkingOptionId: "" });
  });

  it("carries nothing over when the profile moved to another provider", () => {
    const moved = { id: "p1", name: "opus", provider: "codex", model: "gpt-6" };
    expect(resolveProjectCard(saved, entries, [moved]).setup).toEqual({
      provider: "codex",
      modelId: "gpt-6",
      modeId: "",
      thinkingOptionId: "",
      options: {},
      systemPrompt: "",
    });
  });
});
