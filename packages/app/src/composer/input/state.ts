import type { SendShortcut } from "@/hooks/use-settings";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { ActiveTurnBehavior } from "@getpaseo/protocol/messages";
import type { MessagePayload, TextReplacement } from "@/composer/types";
import {
  getControlInteractionPhase,
  type ControlInteractionPhase,
} from "@/components/ui/control-geometry";

export type SendBehavior = ActiveTurnBehavior | "queue";

export function resolveActiveSendBehavior(
  sendBehavior: SendBehavior,
  hasPendingPermission: boolean,
  hostHasMessageQueue: boolean,
): SendBehavior {
  if (sendBehavior !== "queue") return sendBehavior;
  if (hasPendingPermission) return "interrupt";
  // COMPAT(agentMessageQueue): added in v0.18.2, remove gate after 2027-06-01.
  // Steering keeps the running turn alive on a host that cannot hold the message.
  return hostHasMessageQueue ? "queue" : "steer";
}

/**
 * Identifies the agent's pending permission requests, so a confirmation given for one set of
 * requests does not carry over to a request that arrives later. Null when nothing is pending.
 */
export function buildPendingPermissionKey(
  pendingPermissions: Iterable<{ agentId: string; key: string }> | undefined,
  agentId: string,
): string | null {
  if (!pendingPermissions) return null;
  const ids: string[] = [];
  for (const permission of pendingPermissions) {
    if (permission.agentId === agentId) ids.push(permission.key);
  }
  return ids.length > 0 ? ids.sort().join("|") : null;
}

/**
 * Sending into a running turn while the agent waits for a permission cancels that request:
 * interrupt cancels the turn, steer denies the request so the agent reads the message. A card
 * that appears while you type is easy to wipe out by pressing Enter, so the first send is held
 * and the composer asks you to answer the card first. Sending again for the same requests goes
 * through.
 */
export function resolvePermissionSendHold(input: {
  forceSend: boolean;
  pendingPermissionKey: string | null;
  heldPermissionKey: string | null;
}): "hold" | "send" {
  if (!input.forceSend || input.pendingPermissionKey === null) return "send";
  return input.heldPermissionKey === input.pendingPermissionKey ? "send" : "hold";
}

interface ComposerSurfaceState {
  opacity: 0 | 1;
  pointerEvents: "auto" | "none";
}

export interface ComposerSurfacePresentation {
  input: ComposerSurfaceState;
  overlay: ComposerSurfaceState;
}

const INPUT_PRESENTATION: ComposerSurfacePresentation = {
  input: { opacity: 1, pointerEvents: "auto" },
  overlay: { opacity: 0, pointerEvents: "none" },
};

const OVERLAY_PRESENTATION: ComposerSurfacePresentation = {
  input: { opacity: 0, pointerEvents: "none" },
  overlay: { opacity: 1, pointerEvents: "auto" },
};

export function resolveComposerSurfacePresentation(
  showOverlay: boolean,
): ComposerSurfacePresentation {
  return showOverlay ? OVERLAY_PRESENTATION : INPUT_PRESENTATION;
}

interface StopRealtimeVoiceContext {
  voice: { stopVoice: () => Promise<unknown> } | null | undefined;
  isRealtimeVoiceForCurrentAgent: boolean;
  isAgentRunning: boolean;
  client: { cancelAgent: (agentId: string) => Promise<unknown> } | null;
  voiceAgentId: string | undefined;
}

interface SendActionContext {
  defaultSendBehavior: SendBehavior;
  isAgentRunning: boolean;
  onQueue: ((payload: MessagePayload) => void) | undefined;
  handleSendMessage: () => void;
  handleQueueMessage: () => void;
}

interface DictationTranscriptContext {
  isSubmitDisabled: boolean;
  value: string;
  defaultSendBehavior: SendBehavior;
  isAgentRunning: boolean;
  onQueue: ((payload: MessagePayload) => void) | undefined;
  onSubmit: (payload: MessagePayload) => void;
  replaceText: (text: string) => void;
  attachments: MessagePayload["attachments"];
  cwd: string;
  autoSend: boolean;
  /** Same hold as a typed send: returning true leaves the transcript in the composer unsent. */
  holdSend?: (forceSend: boolean) => boolean;
}

export function applyDictationTranscript(text: string, ctx: DictationTranscriptContext): void {
  if (!text) return;
  const shouldPad = ctx.value.length > 0 && !/\s$/.test(ctx.value);
  const nextValue = `${ctx.value}${shouldPad ? " " : ""}${text}`;

  ctx.replaceText(nextValue);
  if (!ctx.autoSend || ctx.isSubmitDisabled) return;

  if (ctx.holdSend?.(ctx.isAgentRunning)) return;

  if (ctx.defaultSendBehavior === "queue" && ctx.isAgentRunning && ctx.onQueue) {
    ctx.onQueue({ text: nextValue, attachments: ctx.attachments, cwd: ctx.cwd });
    ctx.replaceText("");
    return;
  }

  ctx.onSubmit({
    text: nextValue,
    attachments: ctx.attachments,
    cwd: ctx.cwd,
    forceSend: ctx.isAgentRunning || undefined,
  });
}

/** What the composer's keyboard actions ask the message input to do. */
export type MessageInputKeyboardActionKind =
  | "focus"
  | "send"
  | "dictation-toggle"
  | "dictation-cancel"
  | "dictation-confirm"
  | "voice-toggle"
  | "voice-mute-toggle"
  | "mode-cycle"
  | "model-toggle"
  | "effort-cycle";

interface MessageInputKeyboardActions {
  discardEmptyResult: (() => void) | null;
  focusInput: () => void;
  isDictationRecording: () => boolean;
  markTranscriptForSend: () => void;
  confirmDictation: () => void | Promise<void>;
  cancelDictation: () => void | Promise<void>;
  startDictation: () => void | Promise<void>;
  toggleRealtimeVoice: () => void;
  isRealtimeVoiceActive: boolean;
  toggleRealtimeVoiceMute: () => void;
}

export function computeCanStartDictation(input: {
  client: DaemonClient | null;
  isReadyForDictation: boolean | undefined;
  disabled: boolean;
  dictationUnavailableMessage: string | null | undefined;
}): boolean {
  const socketConnected = input.client?.isConnected ?? false;
  const readyForDictation = input.isReadyForDictation ?? socketConnected;
  return (
    socketConnected && readyForDictation && !input.disabled && !input.dictationUnavailableMessage
  );
}

export function runDefaultSendAction(ctx: SendActionContext): void {
  if (ctx.defaultSendBehavior === "queue" && ctx.isAgentRunning && ctx.onQueue) {
    ctx.handleQueueMessage();
    return;
  }
  ctx.handleSendMessage();
}

export type AlternateSendAction = "queue" | "send";

/**
 * What Mod+Enter and a long-press on Send do instead of the default send. Null while
 * no turn is running, where both fall back to the default send.
 */
export function resolveAlternateSendAction(
  ctx: Pick<SendActionContext, "defaultSendBehavior" | "isAgentRunning" | "onQueue">,
): AlternateSendAction | null {
  if (!ctx.isAgentRunning || !ctx.onQueue) return null;
  return ctx.defaultSendBehavior === "queue" ? "send" : "queue";
}

export function runAlternateSendAction(ctx: SendActionContext): void {
  const action = resolveAlternateSendAction(ctx);
  if (action === "queue") {
    ctx.handleQueueMessage();
    return;
  }
  if (action === "send") {
    ctx.handleSendMessage();
    return;
  }
  runDefaultSendAction(ctx);
}

export type MessageInputEnterAction = "alternate-send" | "default-send";

export interface MessageInputEnterContext {
  submitOnEnter: boolean;
  sendShortcut: SendShortcut;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  isAgentRunning: boolean;
  onQueue: ((payload: MessagePayload) => void) | undefined;
}

export function resolveMessageInputEnterAction(
  ctx: MessageInputEnterContext,
): MessageInputEnterAction | null {
  if (!ctx.submitOnEnter) return null;
  if (ctx.shiftKey) return null;
  const hasModifier = ctx.metaKey || ctx.ctrlKey;
  if (ctx.sendShortcut === "mod-enter") return hasModifier ? "default-send" : null;
  if (hasModifier && ctx.isAgentRunning && ctx.onQueue) return "alternate-send";
  return "default-send";
}

export function runMessageInputKeyboardAction(
  action: MessageInputKeyboardActionKind,
  actions: MessageInputKeyboardActions,
): boolean {
  if (actions.discardEmptyResult) {
    if (action === "dictation-confirm") return false;
    if (action === "dictation-cancel") actions.discardEmptyResult();
    return true;
  }
  if (action === "focus") {
    actions.focusInput();
    return true;
  }
  if (action === "send" || action === "dictation-confirm") {
    if (actions.isDictationRecording()) {
      actions.markTranscriptForSend();
      void actions.confirmDictation();
      return true;
    }
    return false;
  }
  if (action === "voice-toggle") {
    actions.toggleRealtimeVoice();
    return true;
  }
  if (action === "voice-mute-toggle") {
    if (actions.isRealtimeVoiceActive) {
      actions.toggleRealtimeVoiceMute();
    }
    return true;
  }
  if (action === "dictation-cancel") {
    if (actions.isDictationRecording()) {
      void actions.cancelDictation();
      return true;
    }
    return false;
  }
  if (action === "dictation-toggle") {
    if (actions.isDictationRecording()) {
      actions.markTranscriptForSend();
      void actions.confirmDictation();
    } else {
      void actions.startDictation();
    }
    return true;
  }
  return false;
}

export async function stopRealtimeVoice(ctx: StopRealtimeVoiceContext): Promise<void> {
  if (!ctx.voice || !ctx.isRealtimeVoiceForCurrentAgent) return;

  if (ctx.isAgentRunning) {
    if (!ctx.client || !ctx.voiceAgentId) {
      throw new Error("Cannot stop the running voice agent while the host is unavailable");
    }
    await ctx.client.cancelAgent(ctx.voiceAgentId);
  }

  await ctx.voice.stopVoice();
}

/**
 * Put the fullscreen glyph's visible right edge on the text rail, letting its
 * hit area extend into the padding. Both Lucide glyphs reach x21 of 24 and use
 * the default 2-unit stroke (one viewBox unit beyond the path).
 */
export function resolveGlyphRailOffset(input: {
  controlSize: number;
  glyphIconSize: number;
}): number {
  const inkInset = (input.controlSize - input.glyphIconSize) / 2 + (2 * input.glyphIconSize) / 24;
  return -inkInset;
}

/**
 * The composer frame follows the phases of the app's other inputs: focus wins over hover, and
 * a frame you can't type into (read-only, disabled) stays at rest.
 */
export function resolveComposerFramePhase(input: {
  hovered: boolean;
  focused: boolean;
  readOnly: boolean;
  disabled: boolean;
}): ControlInteractionPhase {
  return getControlInteractionPhase({
    hovered: input.hovered,
    focused: input.focused,
    disabled: input.readOnly || input.disabled,
  });
}

export function resolveComposerSurfaceText(
  liveText: string,
  replacement: TextReplacement,
  appliedReplacementKey: string,
): string {
  return replacement.key === appliedReplacementKey ? liveText : replacement.text;
}

/** A retained caret must fit the text the remounted editor shows. */
export function resolveRetainedSelection(
  retained: { start: number; end: number },
  textLength: number,
): { start: number; end: number } {
  const end = Math.min(Math.max(retained.end, 0), textLength);
  const start = Math.min(Math.max(retained.start, 0), end);
  return { start, end };
}

/**
 * Whether plain Enter (or Mod+Enter) submits from the composer. Requires a runtime
 * with configurable desktop send keys plus a hardware keyboard or Electron host,
 * regardless of window width.
 */
export function resolveShouldSubmitOnEnter(input: {
  supportsConfigurableComposerSendKeys: boolean;
  hasHardwareKeyboard: boolean;
  isElectron: boolean;
}): boolean {
  return (
    input.supportsConfigurableComposerSendKeys && (input.hasHardwareKeyboard || input.isElectron)
  );
}

/**
 * On non-web desktop runtimes (GPUI), setting `submitBehavior="submit"` sends on plain Return
 * while Shift+Return inserts a newline. Web handles Return in `onKeyPress` instead.
 */
export function resolveComposerSubmitBehavior(
  shouldSubmitOnEnter: boolean,
  sendShortcut: SendShortcut,
  isWebRuntime: boolean,
): "submit" | undefined {
  if (!shouldSubmitOnEnter || sendShortcut !== "enter" || isWebRuntime) return undefined;
  return "submit";
}
