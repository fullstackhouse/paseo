import type { PluginScreenRecorder } from "@getpaseo/plugin/client";
import { Buffer } from "buffer";
import { requestRecordingPermissionsAsync } from "expo-audio";
import { File } from "expo-file-system";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { FILE_UPLOAD_MAX_BYTES } from "@/attachments/upload-limit";
import { DictationStreamSender } from "@/dictation/dictation-stream-sender";
import { PCM_DICTATION_FORMAT } from "@/hooks/use-dictation.shared";
import { hostSupportsFeature } from "@/runtime/host-features";
import { getHostRuntimeStore, useHostRuntimeClient } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import { resolveVoiceUnavailableMessage } from "@/utils/server-info-capabilities";
import { screenRecorder } from "../../../modules/paseo-screen-recorder";
import { RecorderController, type RecorderState } from "./recorder";
import { sendRecording, type RecordingHost } from "./send-recording";

const HOST_WAIT_MS = 60_000;
const HOST_POLL_MS = 500;
const PCM_CHUNK_BYTES = 32 * 1024;
// Android announces the limit at 90% and finishes the part after that.
const MAX_PART_BYTES = FILE_UPLOAD_MAX_BYTES * 0.8;

const controller = screenRecorder
  ? new RecorderController({
      native: screenRecorder,
      requestMicrophone: async () => (await requestRecordingPermissionsAsync()).granted,
      maxPartBytes: MAX_PART_BYTES,
    })
  : null;

const IDLE: RecorderState = { status: "idle", startedAt: null };
const getState = () => controller?.getState() ?? IDLE;
const subscribe = (listener: () => void) => controller?.subscribe(listener) ?? (() => {});

function recordingHost(serverId: string): RecordingHost {
  // Read on every step: a reconnect can replace the client.
  const connected = () => {
    const client = getHostRuntimeStore().getClient(serverId);
    return client?.isConnected ? client : null;
  };
  const client = () => {
    const current = connected();
    if (!current) throw new Error("The host is offline");
    return current;
  };
  return {
    ready: async () => {
      const deadline = Date.now() + HOST_WAIT_MS;
      while (!connected()) {
        if (Date.now() > deadline) throw new Error("The host is offline");
        await new Promise((resolve) => setTimeout(resolve, HOST_POLL_MS));
      }
    },
    transcribe: async (audioUri) => {
      const pcm = await new File(audioUri).bytes();
      const sender = new DictationStreamSender({
        client: client(),
        format: PCM_DICTATION_FORMAT,
      });
      try {
        for (let offset = 0; offset < pcm.length; offset += PCM_CHUNK_BYTES) {
          // Cut before wrapping: on Hermes a Buffer's subarray is a plain array, whose toString("base64")
          // lists the bytes in decimal.
          const chunk = Buffer.from(pcm.subarray(offset, offset + PCM_CHUNK_BYTES));
          sender.enqueueSegment(chunk.toString("base64"));
        }
        return (await sender.finish(sender.getFinalSeq())).text;
      } finally {
        sender.dispose();
      }
    },
    upload: async ({ uri, fileName, mimeType }) => {
      const response = await client().uploadFile({
        fileName,
        mimeType,
        bytes: await new File(uri).bytes(),
        purpose: "screen_recording",
      });
      if (!response.file) throw new Error(response.error ?? "Upload failed.");
      return response.file;
    },
  };
}

/** `useScreenRecorder` from `@getpaseo/plugin/client`, sending to one host. */
export function usePluginScreenRecorder(serverId: string): PluginScreenRecorder {
  const client = useHostRuntimeClient(serverId);
  const serverInfo = useSessionStore(
    useCallback((state) => state.sessions[serverId]?.serverInfo ?? null, [serverId]),
  );
  const state = useSyncExternalStore(subscribe, getState, getState);
  const unavailableReason = resolveUnavailableReason();

  function resolveUnavailableReason(): string | null {
    if (!controller) return "Screen recording works in the Android app only";
    if (!client) return "The host is offline";
    if (!hostSupportsFeature(serverInfo, "screenRecordings")) {
      return "Update the host to send screen recordings";
    }
    return resolveVoiceUnavailableMessage({ serverInfo, mode: "dictation" });
  }

  return useMemo(
    () => ({
      supported: controller !== null,
      available: unavailableReason === null,
      ...(unavailableReason === null ? {} : { unavailableReason }),
      status: state.status,
      startedAt: state.startedAt,
      record: async () => {
        if (!controller || unavailableReason !== null) {
          throw new Error(unavailableReason ?? "Screen recording isn't available");
        }
        const host = recordingHost(serverId);
        return controller.record((recording) => sendRecording(recording, host));
      },
      stop: async () => controller?.stop(),
      cancel: async () => controller?.cancel(),
    }),
    [serverId, state, unavailableReason],
  );
}
