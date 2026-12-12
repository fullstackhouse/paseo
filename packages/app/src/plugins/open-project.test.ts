import { beforeEach, describe, expect, it } from "vitest";
import { buildNewWorkspaceDraftKey } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import { useWorkspaceDraftSubmissionStore } from "@/stores/workspace-draft-submission-store";
import { buildPluginProjectRoute } from "./open-project";

const ref = {
  kind: "project" as const,
  key: "host-1:project-1",
  hostId: "host-1",
  id: "project-1",
};
const project = { rootPath: "/code/widgets", displayName: "widgets" };

function draftIdOf(route: string): string | null {
  return new URLSearchParams(route.split("?")[1] ?? "").get("draftId");
}

describe("buildPluginProjectRoute", () => {
  beforeEach(() => {
    useWorkspaceDraftSubmissionStore.setState({ setupByDraftId: {} });
  });

  it("opens the screen's own draft when nothing is prefilled", () => {
    const route = buildPluginProjectRoute({ ref, project });
    expect(route).toContain("projectId=project-1");
    expect(draftIdOf(route)).toBeNull();
  });

  it("puts the prompt in a fresh draft of the project's New workspace", () => {
    const route = buildPluginProjectRoute({
      ref,
      project,
      options: { prompt: "Fix the build" },
    });
    const draftId = draftIdOf(route);
    expect(draftId).not.toBeNull();
    const draft = useDraftStore.getState().drafts[buildNewWorkspaceDraftKey(draftId ?? "")];
    expect(draft?.input.text).toBe("Fix the build");
    expect(
      useWorkspaceDraftSubmissionStore.getState().setupByDraftId[draftId ?? ""],
    ).toBeUndefined();
  });

  it("selects the provider, model and mode through the draft's setup", () => {
    const route = buildPluginProjectRoute({
      ref,
      project,
      options: { provider: "codex", model: "gpt-5", mode: "auto" },
    });
    const draftId = draftIdOf(route) ?? "";
    expect(useWorkspaceDraftSubmissionStore.getState().setupByDraftId[draftId]).toEqual({
      forkSource: null,
      sourceDirectory: "/code/widgets",
      setup: {
        provider: "codex",
        cwd: "/code/widgets",
        model: "gpt-5",
        modeId: "auto",
        thinkingOptionId: null,
        providerOptions: {},
      },
    });
  });

  it("gives every open its own draft", () => {
    const options = { prompt: "Same task" };
    const first = draftIdOf(buildPluginProjectRoute({ ref, project, options }));
    const second = draftIdOf(buildPluginProjectRoute({ ref, project, options }));
    expect(first).not.toBe(second);
  });

  it("clears the setup of an earlier open that was left empty", () => {
    const first =
      draftIdOf(
        buildPluginProjectRoute({
          ref,
          project,
          options: { provider: "claude" },
        }),
      ) ?? "";
    const typed =
      draftIdOf(
        buildPluginProjectRoute({
          ref,
          project,
          options: { provider: "codex" },
        }),
      ) ?? "";
    // The user writes in the second draft, so it shows under Drafts and keeps its setup.
    const typedKey = buildNewWorkspaceDraftKey(typed);
    useDraftStore.getState().saveDraftInput({
      draftKey: typedKey,
      draft: { text: "Hi", attachments: [] },
    });

    const third =
      draftIdOf(
        buildPluginProjectRoute({
          ref,
          project,
          options: { provider: "claude" },
        }),
      ) ?? "";

    const setups = useWorkspaceDraftSubmissionStore.getState().setupByDraftId;
    expect(setups[first]).toBeUndefined();
    expect(setups[typed]?.setup.provider).toBe("codex");
    expect(setups[third]?.setup.provider).toBe("claude");
  });
});
