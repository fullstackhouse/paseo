import { describe, expect, it } from "vitest";
import type { AgentMode } from "./agent-sdk-types.js";
import {
  checkModeCeiling,
  classifyModePrivilege,
  mergeAgentModeMetadata,
  resolveAndValidateCreateAgentMode,
  resolveDefaultAgentCreateConfig,
} from "./create-agent-mode.js";

const CLAUDE_MODES = ["default", "acceptEdits", "plan", "bypassPermissions"];
const CLAUDE_MODES_WITH_AUTO = ["plan", "default", "acceptEdits", "auto", "bypassPermissions"];
const OPENCODE_MODES = ["build", "plan"];
const CODEX_MODES = ["auto", "full-access"];

function agentParent(provider: string, modeId: string | null, isUnattended = false) {
  return { provider, modeId, isUnattended };
}

describe("resolveAndValidateCreateAgentMode", () => {
  it("returns the requested mode when it is valid for the target provider", () => {
    const resolved = resolveAndValidateCreateAgentMode({
      requestedMode: "plan",
      targetProvider: "opencode",
      parent: null,
      unattended: false,
      availableModes: OPENCODE_MODES,
    });
    expect(resolved).toBe("plan");
  });

  it("throws when the requested mode is invalid for the target provider", () => {
    expect(() =>
      resolveAndValidateCreateAgentMode({
        requestedMode: "bypassPermissions",
        targetProvider: "opencode",
        parent: null,
        unattended: false,
        availableModes: OPENCODE_MODES,
      }),
    ).toThrow(
      "Invalid mode 'bypassPermissions' for provider 'opencode'. Available modes: build, plan",
    );
  });

  it("returns undefined (provider default) when no mode and no caller", () => {
    const resolved = resolveAndValidateCreateAgentMode({
      requestedMode: undefined,
      targetProvider: "claude",
      parent: null,
      unattended: false,
      availableModes: CLAUDE_MODES,
    });
    expect(resolved).toBeUndefined();
  });

  it("inherits the caller mode when caller and target share a provider", () => {
    const resolved = resolveAndValidateCreateAgentMode({
      requestedMode: undefined,
      targetProvider: "claude",
      parent: agentParent("claude", "bypassPermissions"),
      unattended: false,
      availableModes: CLAUDE_MODES,
    });
    expect(resolved).toBe("bypassPermissions");
  });

  it("returns undefined when same-provider caller has no mode", () => {
    const resolved = resolveAndValidateCreateAgentMode({
      requestedMode: undefined,
      targetProvider: "claude",
      parent: agentParent("claude", null),
      unattended: false,
      availableModes: CLAUDE_MODES,
    });
    expect(resolved).toBeUndefined();
  });

  it("refuses cross-provider inheritance with the target provider's modes in the message", () => {
    expect(() =>
      resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "opencode",
        parent: agentParent("claude", "bypassPermissions"),
        unattended: false,
        availableModes: OPENCODE_MODES,
      }),
    ).toThrow(
      "cannot inherit mode 'bypassPermissions' from caller (provider 'claude') for new agent (provider 'opencode'). Pass an explicit mode in settings.modeId. Available modes for 'opencode': build, plan",
    );
  });

  it("refuses cross-provider inheritance even when the caller mode is null", () => {
    expect(() =>
      resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "codex",
        parent: agentParent("opencode", null),
        unattended: false,
        availableModes: CODEX_MODES,
      }),
    ).toThrow(
      "cannot inherit mode '<none>' from caller (provider 'opencode') for new agent (provider 'codex'). Pass an explicit mode in settings.modeId. Available modes for 'codex': auto, full-access",
    );
  });

  it("uses the provider default when the cross-provider target has no modes", () => {
    const resolved = resolveAndValidateCreateAgentMode({
      requestedMode: undefined,
      targetProvider: "pi",
      parent: agentParent("codex", "auto"),
      unattended: false,
      availableModes: [],
      targetUnattendedMode: undefined,
    });

    expect(resolved).toBeUndefined();
  });

  it("uses the provider default when an unattended parent targets a provider with no modes", () => {
    const resolved = resolveAndValidateCreateAgentMode({
      requestedMode: undefined,
      targetProvider: "pi",
      parent: agentParent("claude", "bypassPermissions", true),
      unattended: false,
      availableModes: [],
      targetUnattendedMode: undefined,
    });

    expect(resolved).toBeUndefined();
  });

  it("passes through an explicit mode when the target provider's modes are unknown", () => {
    const resolved = resolveAndValidateCreateAgentMode({
      requestedMode: "default",
      targetProvider: "zai-custom",
      parent: null,
      unattended: false,
      availableModes: undefined,
    });
    expect(resolved).toBe("default");
  });

  it("renders 'unknown' in cross-provider error when target modes are unknown", () => {
    expect(() =>
      resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "zai-custom",
        parent: agentParent("claude", "default"),
        unattended: false,
        availableModes: undefined,
      }),
    ).toThrow("Available modes for 'zai-custom': unknown");
  });

  it("inherits target's unattended mode when caller is unattended cross-provider", () => {
    const resolved = resolveAndValidateCreateAgentMode({
      requestedMode: undefined,
      targetProvider: "codex",
      parent: agentParent("claude", "bypassPermissions", true),
      unattended: false,
      availableModes: CODEX_MODES,
      targetUnattendedMode: "full-access",
    });
    expect(resolved).toBe("full-access");
  });

  it("never starts unattended creation without a parent in the target's unattended mode", () => {
    const resolved = resolveAndValidateCreateAgentMode({
      requestedMode: undefined,
      targetProvider: "codex",
      parent: null,
      unattended: true,
      availableModes: CODEX_MODES,
      targetUnattendedMode: "full-access",
    });
    expect(resolved).toBeUndefined();
  });

  it("lets an explicit unattended mode win for unattended creation without a parent", () => {
    const resolved = resolveAndValidateCreateAgentMode({
      requestedMode: "full-access",
      targetProvider: "codex",
      parent: null,
      unattended: true,
      availableModes: CODEX_MODES,
      targetUnattendedMode: "full-access",
      defaultMode: "auto",
      unattendedModes: ["full-access"],
    });
    expect(resolved).toBe("full-access");
  });

  it("bridges an unattended cross-provider parent into the target's unattended mode", () => {
    const resolved = resolveAndValidateCreateAgentMode({
      requestedMode: undefined,
      targetProvider: "codex",
      parent: agentParent("claude", "bypassPermissions", true),
      unattended: true,
      availableModes: CODEX_MODES,
      targetUnattendedMode: "full-access",
      defaultMode: "auto",
      unattendedModes: ["full-access"],
    });
    expect(resolved).toBe("full-access");
  });

  it("still refuses cross-provider inheritance when caller is not unattended", () => {
    expect(() =>
      resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "codex",
        parent: agentParent("claude", "default"),
        unattended: false,
        availableModes: CODEX_MODES,
        targetUnattendedMode: "full-access",
      }),
    ).toThrow(
      "cannot inherit mode 'default' from caller (provider 'claude') for new agent (provider 'codex'). Pass an explicit mode in settings.modeId. Available modes for 'codex': auto, full-access",
    );
  });

  it("still refuses cross-provider inheritance when target has no unattended mode", () => {
    expect(() =>
      resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "zai-custom",
        parent: agentParent("claude", "bypassPermissions", true),
        unattended: false,
        availableModes: undefined,
        targetUnattendedMode: undefined,
      }),
    ).toThrow(
      "cannot inherit mode 'bypassPermissions' from caller (provider 'claude') for new agent (provider 'zai-custom'). Pass an explicit mode in settings.modeId. Available modes for 'zai-custom': unknown",
    );
  });

  it("explicit mode wins over unattended inheritance", () => {
    const resolved = resolveAndValidateCreateAgentMode({
      requestedMode: "auto",
      targetProvider: "codex",
      parent: agentParent("claude", "bypassPermissions", true),
      unattended: false,
      availableModes: CODEX_MODES,
      targetUnattendedMode: "full-access",
    });
    expect(resolved).toBe("auto");
  });

  describe("provider default mode", () => {
    it("uses the provider default when no mode and no parent", () => {
      const resolved = resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "claude",
        parent: null,
        unattended: false,
        availableModes: CLAUDE_MODES_WITH_AUTO,
        defaultMode: "auto",
        unattendedModes: ["bypassPermissions"],
      });
      expect(resolved).toBe("auto");
    });

    it("never falls back to a default that skips permissions", () => {
      const resolved = resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "claude",
        parent: null,
        unattended: false,
        availableModes: CLAUDE_MODES_WITH_AUTO,
        defaultMode: "bypassPermissions",
        unattendedModes: ["bypassPermissions"],
      });
      expect(resolved).toBeUndefined();
    });

    it("ignores a default the provider does not offer", () => {
      const resolved = resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "claude",
        parent: null,
        unattended: false,
        availableModes: CLAUDE_MODES,
        defaultMode: "auto",
      });
      expect(resolved).toBeUndefined();
    });

    it("lets an explicit mode win over the provider default", () => {
      const resolved = resolveAndValidateCreateAgentMode({
        requestedMode: "plan",
        targetProvider: "claude",
        parent: null,
        unattended: false,
        availableModes: CLAUDE_MODES_WITH_AUTO,
        defaultMode: "auto",
      });
      expect(resolved).toBe("plan");
    });

    it("keeps inheriting the parent's mode over the provider default", () => {
      const resolved = resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "claude",
        parent: agentParent("claude", "default"),
        unattended: false,
        availableModes: CLAUDE_MODES_WITH_AUTO,
        defaultMode: "auto",
      });
      expect(resolved).toBe("default");
    });

    it("keeps a same-provider parent without a mode on the provider's own default", () => {
      const resolved = resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "claude",
        parent: agentParent("claude", null),
        unattended: false,
        availableModes: CLAUDE_MODES_WITH_AUTO,
        defaultMode: "auto",
      });
      expect(resolved).toBeUndefined();
    });

    it("starts unattended creation without a parent in the provider default", () => {
      const resolved = resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "claude",
        parent: null,
        unattended: true,
        availableModes: CLAUDE_MODES_WITH_AUTO,
        defaultMode: "auto",
        targetUnattendedMode: undefined,
        unattendedModes: ["bypassPermissions"],
      });
      expect(resolved).toBe("auto");
    });

    it("prefers the provider default over a flagged unattended mode for unattended creation", () => {
      const resolved = resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "muse",
        parent: null,
        unattended: true,
        availableModes: ["onRequest", "allowAll"],
        defaultMode: "onRequest",
        targetUnattendedMode: "allowAll",
        unattendedModes: ["allowAll"],
      });
      expect(resolved).toBe("onRequest");
    });

    it("never falls back to a default that skips permissions for unattended creation", () => {
      const resolved = resolveAndValidateCreateAgentMode({
        requestedMode: undefined,
        targetProvider: "omp",
        parent: null,
        unattended: true,
        availableModes: ["full", "write", "ask"],
        defaultMode: "full",
        targetUnattendedMode: "full",
        unattendedModes: ["full"],
      });
      expect(resolved).toBeUndefined();
    });
  });
});

describe("resolveDefaultAgentCreateConfig", () => {
  function modes(ids: string[], unattended: string[] = []): AgentMode[] {
    return ids.map((id) => ({ id, label: id, isUnattended: unattended.includes(id) || undefined }));
  }

  function resolveWithoutParent(
    provider: string,
    availableModes: AgentMode[],
    defaultModeId: string | undefined,
  ) {
    return resolveDefaultAgentCreateConfig({
      provider,
      requestedMode: undefined,
      providerOptions: undefined,
      parent: null,
      unattended: false,
      availableModes,
      defaultModeId,
    }).modeId;
  }

  it("starts a Claude agent without a mode or parent in auto", () => {
    expect(resolveWithoutParent("claude", modes(CLAUDE_MODES_WITH_AUTO), "auto")).toBe("auto");
  });

  it("starts a Claude agent on Bedrock or Vertex in default, where auto is unavailable", () => {
    expect(resolveWithoutParent("claude", modes(CLAUDE_MODES), "default")).toBe("default");
  });

  it("refuses a default the provider flags as unattended", () => {
    expect(resolveWithoutParent("omp", modes(["full", "write"], ["full"]), "full")).toBeUndefined();
  });

  it("refuses a provider's known unattended mode even when its catalog leaves the flag off", () => {
    expect(
      resolveWithoutParent("claude", modes(CLAUDE_MODES_WITH_AUTO), "bypassPermissions"),
    ).toBeUndefined();
    expect(
      resolveWithoutParent("codex", modes(["auto", "auto-review", "full-access"]), "full-access"),
    ).toBeUndefined();
  });

  describe("unattended creation without a parent or mode", () => {
    function resolveUnattended(
      provider: string,
      availableModes: AgentMode[],
      defaultModeId: string | undefined,
      requestedMode?: string,
    ) {
      return resolveDefaultAgentCreateConfig({
        provider,
        requestedMode,
        providerOptions: undefined,
        parent: null,
        unattended: true,
        availableModes,
        defaultModeId,
      }).modeId;
    }

    it("starts Claude in auto", () => {
      expect(resolveUnattended("claude", modes(CLAUDE_MODES_WITH_AUTO), "auto")).toBe("auto");
    });

    it("starts Claude on Bedrock or Vertex in default, where auto is unavailable", () => {
      expect(resolveUnattended("claude", modes(CLAUDE_MODES), "default")).toBe("default");
    });

    it("starts Codex in its default", () => {
      const codexModes = modes(["auto", "auto-review", "full-access"]);
      expect(resolveUnattended("codex", codexModes, "auto-review")).toBe("auto-review");
    });

    it("never starts in a default the catalog flags as unattended", () => {
      const antigravityModes = modes(["default", "full-access"], ["full-access"]);
      expect(resolveUnattended("antigravity", antigravityModes, "full-access")).toBeUndefined();
    });

    it("never starts in the manifest's unattended mode when the catalog leaves the flag off", () => {
      expect(
        resolveUnattended("claude", modes(CLAUDE_MODES_WITH_AUTO), "bypassPermissions"),
      ).toBeUndefined();
      expect(
        resolveUnattended("codex", modes(["auto", "auto-review", "full-access"]), "full-access"),
      ).toBeUndefined();
    });

    it("starts a provider whose catalog flags an unattended mode in its safe default instead", () => {
      const museModes = modes(
        ["onRequest", "promptUnmatched", "denyUnmatched", "allowAll"],
        ["allowAll"],
      );
      expect(resolveUnattended("muse", museModes, "onRequest")).toBe("onRequest");
    });

    it("leaves the mode unset for OMP, whose default is its unattended mode", () => {
      const ompModes = modes(["full", "write", "ask"], ["full"]);
      expect(resolveUnattended("omp", ompModes, "full")).toBeUndefined();
    });

    it("lets an explicit unattended mode win", () => {
      expect(
        resolveUnattended("claude", modes(CLAUDE_MODES_WITH_AUTO), "auto", "bypassPermissions"),
      ).toBe("bypassPermissions");
      const museModes = modes(["onRequest", "allowAll"], ["allowAll"]);
      expect(resolveUnattended("muse", museModes, "onRequest", "allowAll")).toBe("allowAll");
    });
  });

  function resolveMuseChild(parent: ReturnType<typeof agentParent>, unattended: boolean) {
    return resolveDefaultAgentCreateConfig({
      provider: "muse",
      requestedMode: undefined,
      providerOptions: undefined,
      parent,
      unattended,
      availableModes: modes(["onRequest", "allowAll"], ["allowAll"]),
      defaultModeId: undefined,
    }).modeId;
  }

  it("keeps bridging an unattended cross-provider parent into the target's flagged unattended mode", () => {
    expect(resolveMuseChild(agentParent("claude", "bypassPermissions", true), true)).toBe(
      "allowAll",
    );
  });

  it("keeps refusing an attended cross-provider parent with no explicit mode", () => {
    expect(() => resolveMuseChild(agentParent("claude", "default"), false)).toThrow(
      "cannot inherit mode 'default' from caller (provider 'claude') for new agent (provider 'muse')",
    );
  });

  it("keeps refusing an unattended cross-provider parent when the target flags no unattended mode", () => {
    expect(() =>
      resolveDefaultAgentCreateConfig({
        provider: "claude",
        requestedMode: undefined,
        providerOptions: undefined,
        parent: agentParent("codex", "full-access", true),
        unattended: true,
        availableModes: modes(CLAUDE_MODES_WITH_AUTO),
        defaultModeId: undefined,
      }),
    ).toThrow(
      "cannot inherit mode 'full-access' from caller (provider 'codex') for new agent (provider 'claude')",
    );
  });

  it("keeps the parent's mode when there is a parent", () => {
    const resolved = resolveDefaultAgentCreateConfig({
      provider: "claude",
      requestedMode: undefined,
      providerOptions: undefined,
      parent: agentParent("claude", "default"),
      unattended: false,
      availableModes: modes(CLAUDE_MODES_WITH_AUTO),
      defaultModeId: "auto",
    });
    expect(resolved.modeId).toBe("default");
  });
});

describe("mergeAgentModeMetadata", () => {
  it("preserves a runtime hex colorTier while inheriting permissionTier from static definitions", () => {
    const merged = mergeAgentModeMetadata(
      [
        { id: "plan", label: "Plan", icon: "Bot", colorTier: "#ff6b6b" },
        { id: "build", label: "Build", icon: "Bot", colorTier: "#4ecdc4" },
        { id: "review", label: "Review", icon: "Bot", colorTier: "#ffd166" },
      ],
      [
        {
          id: "build",
          label: "Build",
          icon: "Shield",
          colorTier: "moderate",
          permissionTier: "moderate",
        },
        {
          id: "plan",
          label: "Plan",
          icon: "ShieldEllipsis",
          colorTier: "planning",
          permissionTier: "planning",
        },
      ],
    );

    expect(merged).toEqual([
      {
        id: "plan",
        label: "Plan",
        icon: "Bot",
        colorTier: "#ff6b6b",
        permissionTier: "planning",
      },
      {
        id: "build",
        label: "Build",
        icon: "Bot",
        colorTier: "#4ecdc4",
        permissionTier: "moderate",
      },
      {
        id: "review",
        label: "Review",
        icon: "Bot",
        colorTier: "#ffd166",
      },
    ]);
  });

  it("merges explicit permissionTier independently from colorTier and isUnattended", () => {
    const merged = mergeAgentModeMetadata(
      [{ id: "auto", label: "Auto", colorTier: "moderate", permissionTier: "dangerous" }],
      [
        {
          id: "auto",
          label: "Auto",
          icon: "Shield",
          colorTier: "safe",
          permissionTier: "safe",
          isUnattended: false,
        },
      ],
    );

    expect(merged).toEqual([
      {
        id: "auto",
        label: "Auto",
        icon: "Shield",
        colorTier: "moderate",
        permissionTier: "dangerous",
        isUnattended: false,
      },
    ]);
  });
});

describe("classifyModePrivilege", () => {
  it("ranks modes by explicit permissionTier independently of colorTier and isUnattended", () => {
    const modes = [
      { id: "plan", label: "Plan", colorTier: "#ff6b6b", permissionTier: "planning" as const },
      { id: "ask", label: "Ask", colorTier: "#38bdf8", permissionTier: "safe" as const },
      { id: "build", label: "Build", colorTier: "#4ecdc4", permissionTier: "moderate" as const },
      {
        id: "auto",
        label: "Auto",
        colorTier: "moderate",
        permissionTier: "dangerous" as const,
        isUnattended: false,
      },
      { id: "custom", label: "Custom", colorTier: "#ffd166" },
    ];

    expect(
      classifyModePrivilege({
        provider: "test",
        modeId: "plan",
        isUnattended: false,
        availableModes: modes,
      }).rank,
    ).toBe(1);
    expect(
      classifyModePrivilege({
        provider: "test",
        modeId: "ask",
        isUnattended: false,
        availableModes: modes,
      }).rank,
    ).toBe(2);
    expect(
      classifyModePrivilege({
        provider: "test",
        modeId: "build",
        isUnattended: false,
        availableModes: modes,
      }).rank,
    ).toBe(3);

    const autoPrivilege = classifyModePrivilege({
      provider: "test",
      modeId: "auto",
      isUnattended: false,
      availableModes: modes,
    });
    expect(autoPrivilege).toMatchObject({ rank: 4, isUnattended: false });

    const buildPrivilege = classifyModePrivilege({
      provider: "test",
      modeId: "build",
      isUnattended: false,
      availableModes: modes,
    });
    expect(checkModeCeiling(buildPrivilege, autoPrivilege)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining("cannot set more permissive mode 'auto'"),
    });

    expect(
      classifyModePrivilege({
        provider: "test",
        modeId: "custom",
        isUnattended: false,
        availableModes: modes,
      }).rank,
    ).toBeNull();
  });

  it("falls back to ranked colorTier for unmigrated external plugins without permissionTier", () => {
    const externalModes = [
      { id: "plan", label: "Plan", colorTier: "planning" },
      { id: "ask", label: "Ask", colorTier: "safe" },
      { id: "edit", label: "Edit", colorTier: "moderate" },
      { id: "yolo", label: "Yolo", colorTier: "dangerous" },
    ];

    expect(
      externalModes.map(
        (mode) =>
          classifyModePrivilege({
            provider: "external-plugin",
            modeId: mode.id,
            isUnattended: false,
            availableModes: externalModes,
          }).rank,
      ),
    ).toEqual([1, 2, 3, 4]);
  });
});
