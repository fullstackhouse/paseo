import { describe, expect, it } from "vitest";
import type { PluginScreenRecording } from "@getpaseo/plugin/client";
import type { ReadRecording, ScreenRecorder } from "../../../modules/paseo-screen-recorder";
import { RecorderController } from "./recorder";
import { sendRecording, type RecordingHost } from "./send-recording";

const DIRECTORY = "/data/screen-recordings/1";
const RECORDING: ReadRecording = {
  remarks: [
    {
      startMs: 1000,
      endMs: 3000,
      audioUri: "file:///r/remark-001.pcm",
      stills: [{ uri: "file:///r/screen-001.jpg", atMs: 1000 }],
    },
    { startMs: 5000, endMs: 6000, audioUri: "file:///r/remark-002.pcm", stills: [] },
  ],
  videos: [{ uri: "file:///r/part-001.mp4", startMs: 0, durationMs: 7000 }],
};
const SENT: PluginScreenRecording = { durationMs: 7000, remarks: [], videos: [] };

class FakePhone implements ScreenRecorder {
  allowed = true;
  deleted: string[] = [];
  private listeners = new Set<(event: { directory: string }) => void>();
  async start() {
    return this.allowed ? { directory: DIRECTORY, startedAt: 100 } : null;
  }
  async stop() {
    this.endedByAndroid();
  }
  async cancel() {
    this.deleted.push(DIRECTORY);
  }
  async read() {
    return RECORDING;
  }
  async delete(directory: string) {
    this.deleted.push(directory);
  }
  addListener(_event: "onStopped", listener: (event: { directory: string }) => void) {
    this.listeners.add(listener);
    return { remove: () => this.listeners.delete(listener) };
  }
  endedByAndroid() {
    for (const listener of this.listeners) listener({ directory: DIRECTORY });
  }
}

function setup(microphone = true) {
  const phone = new FakePhone();
  const recorder = new RecorderController({
    native: phone,
    requestMicrophone: async () => microphone,
    maxPartBytes: 1,
  });
  const recording = () =>
    new Promise<void>((resolve) => {
      const unsubscribe = recorder.subscribe(() => {
        if (recorder.getState().status !== "recording") return;
        unsubscribe();
        resolve();
      });
    });
  return { phone, recorder, recording };
}

describe("RecorderController", () => {
  it("resolves with what was sent, however the recording ended, and clears the phone's copy", async () => {
    const { phone, recorder, recording } = setup();
    for (const end of [() => recorder.stop(), () => phone.endedByAndroid()]) {
      const began = recording();
      const result = recorder.record(async () => SENT);
      await began;
      expect(recorder.getState()).toEqual({ status: "recording", startedAt: 100 });
      await end();
      await expect(result).resolves.toBe(SENT);
      expect(recorder.getState().status).toBe("idle");
    }
    expect(phone.deleted).toEqual([DIRECTORY, DIRECTORY]);
  });

  it("keeps the phone's copy when the video didn't upload", async () => {
    const { phone, recorder, recording } = setup();
    const began = recording();
    const result = recorder.record(async () => ({ ...SENT, videoError: "offline" }));
    await began;
    await recorder.stop();
    await result;
    expect(phone.deleted).toEqual([]);
  });

  it("sends nothing after a cancel or a declined screen", async () => {
    const { phone, recorder, recording } = setup();
    const send = async () => {
      throw new Error("sent");
    };
    const began = recording();
    const cancelled = recorder.record(send);
    await began;
    await recorder.cancel();
    await expect(cancelled).resolves.toBeNull();

    phone.allowed = false;
    await expect(recorder.record(send)).resolves.toBeNull();
    expect(recorder.getState().status).toBe("idle");
  });

  it("refuses a second recording and one without a microphone", async () => {
    const { recorder, recording } = setup();
    const began = recording();
    const first = recorder.record(async () => SENT);
    await began;
    await expect(recorder.record(async () => SENT)).rejects.toThrow("Already recording");
    await recorder.stop();
    await first;

    await expect(setup(false).recorder.record(async () => SENT)).rejects.toThrow("microphone");
  });
});

function fakeHost(overrides: Partial<RecordingHost> = {}): RecordingHost {
  return {
    ready: async () => undefined,
    transcribe: async (uri) => ` said in ${uri.slice(-7, -4)} `,
    upload: async ({ fileName, mimeType }) => ({
      type: "uploaded_file",
      id: fileName,
      fileName,
      mimeType,
      size: 1,
      path: `/uploads/${fileName}`,
    }),
    ...overrides,
  };
}

describe("sendRecording", () => {
  it("sends words, pictures and the video on one clock", async () => {
    const sent = await sendRecording(RECORDING, fakeHost());
    expect(sent.durationMs).toBe(7000);
    expect(sent.remarks.map((remark) => [remark.startMs, remark.text])).toEqual([
      [1000, "said in 001"],
      [5000, "said in 002"],
    ]);
    expect(sent.remarks[0].stills[0].file.path).toBe("/uploads/screen-001.jpg");
    expect(sent.videos.map((video) => video.file.path)).toEqual(["/uploads/part-001.mp4"]);
    expect(sent.videoError).toBeUndefined();
  });

  it("still sends the remarks when the video fails", async () => {
    const host = fakeHost();
    const sent = await sendRecording(RECORDING, {
      ...host,
      upload: async (file) => {
        if (file.mimeType === "video/mp4") throw new Error("Connection changed");
        return host.upload(file);
      },
    });
    expect(sent.remarks).toHaveLength(2);
    expect(sent.videos).toEqual([]);
    expect(sent.videoError).toBe("Connection changed");
  });

  it("retries a dropped connection, marks an unheard remark and drops noise", async () => {
    let dropped = false;
    const flaky = await sendRecording(
      RECORDING,
      fakeHost({
        transcribe: async (uri) => {
          if (uri.includes("002")) return "  ";
          if (dropped) return "heard";
          dropped = true;
          throw new Error("offline");
        },
      }),
    );
    expect(flaky.remarks.map((remark) => remark.text)).toEqual(["heard"]);

    const unheard = await sendRecording(
      RECORDING,
      fakeHost({
        transcribe: async (uri) => {
          if (uri.includes("001")) throw new Error("model crashed");
          return "heard";
        },
      }),
    );
    expect(unheard.remarks.map((remark) => remark.text)).toEqual([null, "heard"]);
  });

  it("sends the video without any words, and fails when neither got through", async () => {
    const host = fakeHost({
      transcribe: async () => {
        throw new Error("Dictation is off");
      },
    });
    const sent = await sendRecording(RECORDING, host);
    expect(sent.remarks.map((remark) => remark.text)).toEqual([null, null]);
    expect(sent.videos).toHaveLength(1);

    const upload: RecordingHost["upload"] = async (file) => {
      if (file.mimeType === "video/mp4") throw new Error("Connection changed");
      return host.upload(file);
    };
    await expect(sendRecording(RECORDING, { ...host, upload })).rejects.toThrow("Dictation is off");
  });
});
