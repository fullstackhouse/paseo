import type { PluginDictation, PluginDictationStatus } from "@getpaseo/plugin/client";
import { useCallback, useMemo, useRef } from "react";
import { useDictation, type DictationStatus } from "@/hooks/use-dictation";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import { resolveVoiceUnavailableMessage } from "@/utils/server-info-capabilities";

/** The app hook's state as plugins see it. */
export function pluginDictationStatus(input: {
  status: DictationStatus;
  isRecording: boolean;
  failed: boolean;
}): PluginDictationStatus {
  switch (input.status.kind) {
    case "recording":
    case "paused":
      // The app reports `recording` as soon as start is pressed, before the microphone opens.
      return input.isRecording ? "recording" : "starting";
    case "uploading":
      return "transcribing";
    case "failed":
      return "error";
    case "idle":
    // Finished without text: nothing is being recorded or transcribed.
    case "empty":
      return input.failed ? "error" : "idle";
  }
}

interface StopAttempt {
  transcript: string | null;
  error: Error | null;
}

/** `useDictation` from `@getpaseo/plugin/client`, bound to the installation's host. */
export function usePluginDictation(serverId: string): PluginDictation {
  const client = useHostRuntimeClient(serverId);
  const serverInfo = useSessionStore(
    useCallback((state) => state.sessions[serverId]?.serverInfo ?? null, [serverId]),
  );
  const unavailableReason = client
    ? resolveVoiceUnavailableMessage({ serverInfo, mode: "dictation" })
    : "The host is offline";
  const attemptRef = useRef<StopAttempt | null>(null);
  const lastErrorRef = useRef<Error | null>(null);

  const onTranscript = useCallback((text: string) => {
    if (attemptRef.current) attemptRef.current.transcript = text;
  }, []);
  const onError = useCallback((error: Error) => {
    lastErrorRef.current = error;
    if (attemptRef.current) attemptRef.current.error = error;
  }, []);
  const canStart = useCallback(
    () => client?.isConnected === true && unavailableReason === null,
    [client, unavailableReason],
  );
  const canConfirm = useCallback(() => client?.isConnected ?? false, [client]);

  const dictation = useDictation({ client, onTranscript, onError, canStart, canConfirm });
  const {
    status,
    isRecording,
    error,
    startError,
    partialTranscript,
    isRecordingActive,
    startDictation,
    confirmDictation,
    cancelDictation,
    discardFailedDictation,
  } = dictation;

  return useMemo(
    () => ({
      available: unavailableReason === null,
      ...(unavailableReason === null ? {} : { unavailableReason }),
      status: pluginDictationStatus({
        status,
        isRecording,
        failed: error !== null || startError !== null,
      }),
      partialText: partialTranscript,
      start: async () => {
        if (unavailableReason !== null) throw new Error(unavailableReason);
        if (!client?.isConnected) throw new Error("The host is offline");
        lastErrorRef.current = null;
        await startDictation();
        if (!isRecordingActive()) {
          // The app hook keeps start failures in state; the microphone one has no error object.
          throw lastErrorRef.current ?? new Error("Couldn't start the microphone");
        }
      },
      stop: async () => {
        const attempt: StopAttempt = { transcript: null, error: null };
        attemptRef.current = attempt;
        try {
          await confirmDictation();
        } finally {
          attemptRef.current = null;
        }
        if (attempt.transcript !== null) return attempt.transcript;
        if (attempt.error) throw attempt.error;
        return null;
      },
      cancel: () => {
        void cancelDictation().then(discardFailedDictation);
      },
    }),
    [
      client,
      unavailableReason,
      status,
      isRecording,
      error,
      startError,
      partialTranscript,
      isRecordingActive,
      startDictation,
      confirmDictation,
      cancelDictation,
      discardFailedDictation,
    ],
  );
}
