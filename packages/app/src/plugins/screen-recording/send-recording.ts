import type { PluginScreenRecording, PluginUploadedFile } from "@getpaseo/plugin/client";
import type { ReadRecording } from "../../../modules/paseo-screen-recorder";
import { toError } from "@/hooks/use-dictation.shared";

const ATTEMPTS = 3;

export interface RecordingHost {
  /** Resolves once the host is connected; rejects when it stays away. */
  ready(): Promise<void>;
  transcribe(audioUri: string): Promise<string>;
  upload(file: { uri: string; fileName: string; mimeType: string }): Promise<PluginUploadedFile>;
}

/** A phone changes networks mid-send, so each step waits for the host and tries again. */
async function withRetries<T>(host: RecordingHost, step: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await host.ready();
      return await step();
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
    }
  }
}

/**
 * Turns a recording into remarks on the host: words, pictures, then the video. A remark that couldn't be
 * transcribed keeps its place with `text: null`, and a video that didn't upload is reported in
 * `videoError`, because the rest is still worth having. No words and no video is a failure.
 */
export async function sendRecording(
  recording: ReadRecording,
  host: RecordingHost,
): Promise<PluginScreenRecording> {
  const remarks: PluginScreenRecording["remarks"][number][] = [];
  let transcribeError: Error | null = null;
  for (const remark of recording.remarks) {
    const text = await withRetries(host, () => host.transcribe(remark.audioUri)).catch(
      (error: unknown) => {
        transcribeError = toError(error);
        return null;
      },
    );
    // A cough or a door: loud enough to cut out, but no words.
    if (text !== null && text.trim() === "") continue;
    const stills = [];
    for (const still of remark.stills) {
      const file = await withRetries(host, () =>
        host.upload({ uri: still.uri, fileName: fileName(still.uri), mimeType: "image/jpeg" }),
      );
      stills.push({ atMs: still.atMs, file });
    }
    remarks.push({
      startMs: remark.startMs,
      endMs: remark.endMs,
      text: text?.trim() ?? null,
      stills,
    });
  }

  const videos: PluginScreenRecording["videos"][number][] = [];
  let videoError: string | undefined;
  try {
    for (const video of recording.videos) {
      const file = await withRetries(host, () =>
        host.upload({ uri: video.uri, fileName: fileName(video.uri), mimeType: "video/mp4" }),
      );
      videos.push({ startMs: video.startMs, durationMs: video.durationMs, file });
    }
  } catch (error) {
    videoError = toError(error).message;
  }
  const heard = remarks.some((remark) => remark.text !== null);
  if (transcribeError && !heard && videos.length === 0) throw transcribeError;
  return {
    durationMs: recording.videos.reduce((total, video) => total + video.durationMs, 0),
    remarks,
    videos,
    ...(videoError === undefined ? {} : { videoError }),
  };
}

function fileName(uri: string): string {
  return uri.slice(uri.lastIndexOf("/") + 1);
}
