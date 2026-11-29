import { describe, expect, it } from "vitest";
import { pluginVoicePhase } from "./voice-mode";

describe("pluginVoicePhase", () => {
  it("names the runtime's phases for plugins", () => {
    expect(pluginVoicePhase("starting", true)).toBe("starting");
    expect(pluginVoicePhase("listening", true)).toBe("listening");
    expect(pluginVoicePhase("submitting", true)).toBe("thinking");
    expect(pluginVoicePhase("waiting", true)).toBe("thinking");
    expect(pluginVoicePhase("playing", true)).toBe("speaking");
    expect(pluginVoicePhase("stopping", true)).toBe("stopping");
    expect(pluginVoicePhase("disabled", true)).toBe("off");
  });

  it("is off for an agent that doesn't hold voice mode", () => {
    expect(pluginVoicePhase("playing", false)).toBe("off");
  });
});
