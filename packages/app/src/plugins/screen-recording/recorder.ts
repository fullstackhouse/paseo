import type { PluginScreenRecorderStatus, PluginScreenRecording } from "@getpaseo/plugin/client";
import type { ReadRecording, ScreenRecorder } from "../../../modules/paseo-screen-recorder";

export interface RecorderState {
  readonly status: PluginScreenRecorderStatus;
  readonly startedAt: number | null;
}

const IDLE: RecorderState = { status: "idle", startedAt: null };

interface RecorderPorts {
  native: ScreenRecorder;
  requestMicrophone(): Promise<boolean>;
  maxPartBytes: number;
}

/**
 * The phone's one screen recording. It lives outside React, because the person leaves the screen that
 * started it: the recording is of everything they open next.
 */
export class RecorderController {
  private state = IDLE;
  private readonly listeners = new Set<() => void>();
  private cancelled = false;
  private cancelWait: (() => void) | null = null;

  constructor(private readonly ports: RecorderPorts) {}

  getState = (): RecorderState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Resolves when the recording ended and was sent; null when it was cancelled or never allowed. */
  async record(
    send: (recording: ReadRecording) => Promise<PluginScreenRecording>,
  ): Promise<PluginScreenRecording | null> {
    if (this.state.status !== "idle") throw new Error("Already recording");
    const { native } = this.ports;
    this.cancelled = false;
    this.setState({ status: "starting", startedAt: null });
    // Listens before starting: Android can end a recording as soon as it began.
    let stopped: (directory: string) => void = () => {};
    const ended = new Promise<string | null>((resolve) => {
      stopped = resolve;
      this.cancelWait = () => resolve(null);
    });
    const subscription = native.addListener("onStopped", ({ directory }) => stopped(directory));
    try {
      if (!(await this.ports.requestMicrophone())) {
        throw new Error("Paseo needs the microphone to hear your remarks");
      }
      const started = await native.start(this.ports.maxPartBytes);
      if (!started) return null;
      this.setState({ status: "recording", startedAt: started.startedAt });
      const directory = await ended;
      if (directory === null || this.cancelled) return null;
      this.setState({ status: "processing", startedAt: null });
      const result = await send(await native.read(directory));
      // The host has everything now. After a failed upload the phone keeps its copy for 30 days.
      if (result.videoError === undefined) await native.delete(directory).catch(() => undefined);
      return result;
    } finally {
      subscription.remove();
      this.cancelWait = null;
      this.setState(IDLE);
    }
  }

  async stop(): Promise<void> {
    if (this.state.status === "recording") await this.ports.native.stop();
  }

  async cancel(): Promise<void> {
    if (this.state.status !== "recording") return;
    this.cancelled = true;
    await this.ports.native.cancel();
    this.cancelWait?.();
  }

  private setState(state: RecorderState): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}
