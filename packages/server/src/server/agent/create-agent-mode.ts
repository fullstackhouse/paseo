import { getUnattendedModeId } from "@getpaseo/protocol/provider-manifest";
import type {
  AgentCreateConfigParent,
  AgentCreateConfigUnattendedInput,
  AgentMode,
  AgentProvider,
  ResolveAgentCreateConfigInput,
  ResolveAgentCreateConfigResult,
} from "./agent-sdk-types.js";

export interface ResolveCreateAgentModeInput {
  requestedMode: string | undefined;
  targetProvider: AgentProvider;
  parent: AgentCreateConfigParent | null;
  unattended: boolean;
  // `undefined` = target provider's modes unknown: explicit modes pass through
  // unvalidated, but cross-provider inheritance is still refused.
  // `[]` = target provider explicitly has no modes: use its default behavior.
  availableModes: string[] | undefined;
  // Target provider's own unattended mode id, if it has one. Used to bridge
  // unattended parents into unattended children across providers.
  targetUnattendedMode: string | undefined;
  // Target provider's default mode, used when nothing is requested and there is no parent,
  // so the new agent starts as the app's new-agent form would start it. Skipped when it isn't
  // one of `availableModes` or is one of `unattendedModes`.
  defaultMode?: string;
  // Every target mode that runs tools without asking. Never chosen as a fallback.
  unattendedModes?: string[];
}

function listModes(modes: string[] | undefined): string {
  if (modes === undefined) {
    return "unknown";
  }
  return modes.length > 0 ? modes.join(", ") : "(none)";
}

function isUnattendedCreateConfigParent(parent: AgentCreateConfigParent): boolean {
  return parent.isUnattended;
}

function formatCreateConfigParentMode(parent: AgentCreateConfigParent): string {
  return parent.modeId ?? "<none>";
}

function formatCreateConfigParentSource(parent: AgentCreateConfigParent): string {
  return `caller (provider '${parent.provider}')`;
}

export function resolveAndValidateCreateAgentMode(
  input: ResolveCreateAgentModeInput,
): string | undefined {
  const { requestedMode, targetProvider, parent, availableModes } = input;

  if (requestedMode !== undefined) {
    if (availableModes !== undefined && !availableModes.includes(requestedMode)) {
      throw new Error(
        `Invalid mode '${requestedMode}' for provider '${targetProvider}'. Available modes: ${listModes(availableModes)}`,
      );
    }
    return requestedMode;
  }

  if (!parent) {
    if (input.unattended) {
      return input.targetUnattendedMode;
    }
    return resolveProviderDefaultMode(input);
  }

  if (parent.provider === targetProvider) {
    return parent.modeId ?? undefined;
  }

  if (
    (input.unattended || isUnattendedCreateConfigParent(parent)) &&
    input.targetUnattendedMode !== undefined
  ) {
    return input.targetUnattendedMode;
  }

  if (availableModes?.length === 0) {
    return undefined;
  }

  throw new Error(
    `cannot inherit mode '${formatCreateConfigParentMode(parent)}' from ${formatCreateConfigParentSource(parent)} for new agent (provider '${targetProvider}'). Pass an explicit mode in settings.modeId. Available modes for '${targetProvider}': ${listModes(availableModes)}`,
  );
}

function resolveProviderDefaultMode(input: ResolveCreateAgentModeInput): string | undefined {
  const { defaultMode, availableModes, unattendedModes } = input;
  if (defaultMode === undefined || !availableModes?.includes(defaultMode)) {
    return undefined;
  }
  return unattendedModes?.includes(defaultMode) ? undefined : defaultMode;
}

export function resolveDefaultAgentCreateConfig(
  input: ResolveAgentCreateConfigInput,
): ResolveAgentCreateConfigResult {
  const availableModeIds = input.availableModes?.map((mode) => mode.id);
  return {
    modeId: resolveAndValidateCreateAgentMode({
      requestedMode: input.requestedMode,
      targetProvider: input.provider,
      parent: input.parent,
      unattended: input.unattended,
      availableModes: availableModeIds,
      targetUnattendedMode: input.availableModes?.find(isUnattendedMode)?.id,
      defaultMode: input.defaultModeId,
      unattendedModes: listUnattendedModes(input),
    }),
    providerOptions: input.providerOptions,
  };
}

export function isDefaultAgentCreateConfigUnattended(
  input: AgentCreateConfigUnattendedInput,
): boolean {
  if (input.modeId === null) {
    return false;
  }
  return input.availableModes.some((mode) => mode.id === input.modeId && isUnattendedMode(mode));
}

// Live catalogs can leave `isUnattended` off a mode (Claude's and Codex's do), so the
// provider manifest's unattended mode counts too.
function listUnattendedModes(input: ResolveAgentCreateConfigInput): string[] {
  const flagged = input.availableModes?.filter(isUnattendedMode).map((mode) => mode.id) ?? [];
  const known = getUnattendedModeId(input.provider);
  return known === undefined ? flagged : [...flagged, known];
}

function isUnattendedMode(mode: AgentMode): boolean {
  return mode.isUnattended === true;
}
