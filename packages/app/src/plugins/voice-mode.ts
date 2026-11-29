import type { PluginVoiceMode, PluginVoicePhase } from "@getpaseo/plugin/client";
import { useCallback, useMemo } from "react";
import { useVoiceOptional } from "@/contexts/voice-context";
import { useSessionStore } from "@/stores/session-store";
import { resolveVoiceUnavailableMessage } from "@/utils/server-info-capabilities";
import type { VoiceRuntimePhase } from "@/voice/voice-runtime";

const PHASES: Record<VoiceRuntimePhase, PluginVoicePhase> = {
  disabled: "off",
  starting: "starting",
  listening: "listening",
  submitting: "thinking",
  waiting: "thinking",
  playing: "speaking",
  stopping: "stopping",
};

/** The runtime's phase as plugins see it: `off` unless this agent holds voice mode. */
export function pluginVoicePhase(phase: VoiceRuntimePhase, active: boolean): PluginVoicePhase {
  return active ? PHASES[phase] : "off";
}

/** `useVoiceMode` from `@getpaseo/plugin/client`, bound to the installation's host. */
export function usePluginVoiceMode(serverId: string, agentId: string): PluginVoiceMode {
  const voice = useVoiceOptional();
  const serverInfo = useSessionStore(
    useCallback((state) => state.sessions[serverId]?.serverInfo ?? null, [serverId]),
  );
  const unavailableReason = voice
    ? resolveVoiceUnavailableMessage({ serverInfo, mode: "voice" })
    : "Voice is not available in this app";
  const active = voice?.isVoiceModeForAgent(serverId, agentId) ?? false;
  return useMemo(
    () => ({
      available: unavailableReason === null,
      ...(unavailableReason === null ? {} : { unavailableReason }),
      active,
      phase: pluginVoicePhase(voice?.phase ?? "disabled", active),
      muted: active && (voice?.isMuted ?? false),
      start: async () => {
        if (!voice) throw new Error("Voice is not available in this app");
        await voice.startVoice(serverId, agentId);
      },
      stop: async () => {
        if (voice && active) await voice.stopVoice();
      },
      toggleMute: () => {
        if (voice && active) voice.toggleMute();
      },
    }),
    [voice, serverId, agentId, active, unavailableReason],
  );
}
