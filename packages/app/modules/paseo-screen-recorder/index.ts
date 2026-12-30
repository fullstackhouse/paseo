import { requireOptionalNativeModule, type EventSubscription } from "expo-modules-core";

export interface ReadRecording {
  remarks: {
    startMs: number;
    endMs: number;
    /** 16 kHz mono 16-bit PCM. */
    audioUri: string;
    stills: { uri: string; atMs: number }[];
  }[];
  videos: { uri: string; startMs: number; durationMs: number }[];
}

export interface ScreenRecorder {
  /** Null when the person declined to share the screen. */
  start(maxPartBytes: number): Promise<{ directory: string; startedAt: number } | null>;
  stop(): Promise<void>;
  /** Stops and deletes the recording. */
  cancel(): Promise<void>;
  read(directory: string): Promise<ReadRecording>;
  delete(directory: string): Promise<void>;
  /** Fires for every end but `cancel`: `stop`, the notification, Android's own Stop, a locked screen. */
  addListener(
    event: "onStopped",
    listener: (event: { directory: string }) => void,
  ): EventSubscription;
}

/** Android only; null elsewhere and in apps built before the module. */
export const screenRecorder = requireOptionalNativeModule<ScreenRecorder>("PaseoScreenRecorder");
