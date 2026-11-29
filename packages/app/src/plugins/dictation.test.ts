import { describe, expect, it } from "vitest";
import { pluginDictationStatus } from "./dictation";

describe("pluginDictationStatus", () => {
  it("is starting until the microphone opens, then recording", () => {
    expect(pluginDictationStatus({ status: "recording", isRecording: false, failed: false })).toBe(
      "starting",
    );
    expect(pluginDictationStatus({ status: "recording", isRecording: true, failed: false })).toBe(
      "recording",
    );
    expect(pluginDictationStatus({ status: "paused", isRecording: true, failed: false })).toBe(
      "recording",
    );
  });

  it("is transcribing while the host finishes the transcript", () => {
    expect(pluginDictationStatus({ status: "uploading", isRecording: false, failed: false })).toBe(
      "transcribing",
    );
  });

  it("is error after a failed attempt until the next start", () => {
    expect(pluginDictationStatus({ status: "failed", isRecording: false, failed: true })).toBe(
      "error",
    );
    expect(pluginDictationStatus({ status: "idle", isRecording: false, failed: true })).toBe(
      "error",
    );
    expect(pluginDictationStatus({ status: "idle", isRecording: false, failed: false })).toBe(
      "idle",
    );
  });
});
