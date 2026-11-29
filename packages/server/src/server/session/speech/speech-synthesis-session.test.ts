import { Readable } from "node:stream";
import { describe, expect, test } from "vitest";

import type { SessionOutboundMessage } from "../../messages.js";
import { parsePcm16MonoWav } from "../../speech/audio.js";
import type { TextToSpeechProvider } from "../../speech/speech-provider.js";
import { SpeechSynthesisSession } from "./speech-synthesis-session.js";

// Two bytes of PCM per character, so the WAV's length shows every sentence made it in.
function createPcmTts(format: string): TextToSpeechProvider & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    synthesizeSpeech: async (text) => {
      calls.push(text);
      return { stream: Readable.from([Buffer.alloc(text.length * 2, 1)]), format };
    },
  };
}

async function synthesize(tts: TextToSpeechProvider | null, text: string) {
  const emitted: SessionOutboundMessage[] = [];
  const session = new SpeechSynthesisSession({
    emit: (message) => emitted.push(message),
    resolveTts: () => tts,
  });
  await session.dispatch({ type: "speech.synthesize.request", requestId: "r1", text });
  const [response] = emitted;
  if (response?.type !== "speech.synthesize.response") throw new Error("no response");
  return response.payload;
}

describe("SpeechSynthesisSession", () => {
  test("reads every sentence into one WAV at the provider's rate", async () => {
    const tts = createPcmTts("pcm;rate=22050");
    const payload = await synthesize(tts, "First sentence. Second one!");

    expect(tts.calls).toEqual(["First sentence.", "Second one!"]);
    expect(payload.error).toBeNull();
    expect(payload.audio?.mimeType).toBe("audio/wav");
    const wav = parsePcm16MonoWav(Buffer.from(payload.audio!.base64, "base64"));
    expect(wav.sampleRate).toBe(22050);
    expect(wav.pcm16.length).toBe(("First sentence.".length + "Second one!".length) * 2);
  });

  test("treats OpenAI's rate-less pcm as 24 kHz", async () => {
    const payload = await synthesize(createPcmTts("pcm"), "Hello.");
    const wav = parsePcm16MonoWav(Buffer.from(payload.audio!.base64, "base64"));
    expect(wav.sampleRate).toBe(24000);
  });

  test("says voice mode is needed when the host has no TTS", async () => {
    const payload = await synthesize(null, "Hello.");
    expect(payload).toEqual({
      requestId: "r1",
      audio: null,
      error: "Reading aloud needs voice mode. Turn it on in Settings → Voice on this host.",
    });
  });

  test("refuses empty and oversized text without calling the provider", async () => {
    const tts = createPcmTts("pcm");
    expect((await synthesize(tts, "  ")).error).toBe("Nothing to read aloud: the text is empty");
    expect((await synthesize(tts, "a".repeat(4001))).error).toBe(
      "Text to read aloud is over 4000 characters",
    );
    expect(tts.calls).toEqual([]);
  });

  test("reports a provider failure as the response error", async () => {
    const payload = await synthesize(
      {
        synthesizeSpeech: async () => {
          throw new Error("TTS synthesis failed: quota");
        },
      },
      "Hello.",
    );
    expect(payload.error).toBe("TTS synthesis failed: quota");
    expect(payload.audio).toBeNull();
  });
});
