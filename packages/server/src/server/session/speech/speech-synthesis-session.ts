import { SPEECH_SYNTHESIS_MAX_TEXT_LENGTH } from "@getpaseo/protocol/speech/rpc-schemas";
import type { Readable } from "node:stream";

import { splitTextForTts } from "../../agent/tts-manager.js";
import type { SessionInboundMessage, SessionOutboundMessage } from "../../messages.js";
import { parsePcm16MonoWav, parsePcmRateFromFormat, pcm16MonoToWav } from "../../speech/audio.js";
import type { TextToSpeechProvider } from "../../speech/speech-provider.js";

// OpenAI's `pcm` output carries no rate; it is 24 kHz.
const DEFAULT_PCM_RATE = 24000;

export interface SpeechSynthesisSessionOptions {
  emit(message: SessionOutboundMessage): void;
  // Null while voice mode is off or its TTS isn't ready.
  resolveTts(): TextToSpeechProvider | null;
}

/** FSH: `speech.synthesize.request`, reading text aloud with voice mode's TTS. */
export class SpeechSynthesisSession {
  constructor(private readonly options: SpeechSynthesisSessionOptions) {}

  dispatch(msg: SessionInboundMessage): Promise<void> | undefined {
    if (msg.type !== "speech.synthesize.request") return undefined;
    return this.handleSynthesize(msg);
  }

  private async handleSynthesize(
    msg: Extract<SessionInboundMessage, { type: "speech.synthesize.request" }>,
  ): Promise<void> {
    try {
      const audio = await synthesizeAudioFile(this.options.resolveTts(), msg.text);
      this.options.emit({
        type: "speech.synthesize.response",
        payload: { requestId: msg.requestId, audio, error: null },
      });
    } catch (error) {
      this.options.emit({
        type: "speech.synthesize.response",
        payload: {
          requestId: msg.requestId,
          audio: null,
          error: error instanceof Error ? error.message : String(error),
        },
      });
    }
  }
}

async function synthesizeAudioFile(
  tts: TextToSpeechProvider | null,
  text: string,
): Promise<{ base64: string; mimeType: string }> {
  if (text.trim().length === 0) throw new Error("Nothing to read aloud: the text is empty");
  if (text.length > SPEECH_SYNTHESIS_MAX_TEXT_LENGTH) {
    throw new Error(`Text to read aloud is over ${SPEECH_SYNTHESIS_MAX_TEXT_LENGTH} characters`);
  }
  if (!tts) {
    throw new Error("Reading aloud needs voice mode. Turn it on in Settings → Voice on this host.");
  }

  // One request per sentence, like voice mode, then one file.
  const pcm: Buffer[] = [];
  const encoded: Buffer[] = [];
  let sampleRate: number | null = null;
  let encodedFormat: string | null = null;
  for (const segment of splitTextForTts(text)) {
    const { stream, format } = await tts.synthesizeSpeech(segment.text);
    const bytes = await readAll(stream);
    if (format.startsWith("pcm")) {
      const rate = parsePcmRateFromFormat(format, DEFAULT_PCM_RATE) ?? DEFAULT_PCM_RATE;
      sampleRate = checkSameRate(sampleRate, rate);
      pcm.push(bytes);
    } else if (format === "wav") {
      const wav = parsePcm16MonoWav(bytes);
      sampleRate = checkSameRate(sampleRate, wav.sampleRate);
      pcm.push(wav.pcm16);
    } else {
      encodedFormat = format;
      encoded.push(bytes);
    }
  }

  if (encodedFormat !== null) {
    if (pcm.length > 0) throw new Error("The host's TTS returned mixed audio formats");
    // mp3 and aac frames play back to back; other encoded formats are one sentence per file at best.
    return {
      base64: Buffer.concat(encoded).toString("base64"),
      mimeType: encodedFormat === "mp3" ? "audio/mpeg" : `audio/${encodedFormat}`,
    };
  }
  return {
    base64: pcm16MonoToWav(Buffer.concat(pcm), sampleRate ?? DEFAULT_PCM_RATE).toString("base64"),
    mimeType: "audio/wav",
  };
}

function checkSameRate(previous: number | null, next: number): number {
  if (previous !== null && previous !== next) {
    throw new Error("The host's TTS returned sentences at different sample rates");
  }
  return next;
}

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks);
}
