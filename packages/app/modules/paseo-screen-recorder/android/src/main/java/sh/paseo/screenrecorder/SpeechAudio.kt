package sh.paseo.screenrecorder

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** The recording's sound as the 16 kHz mono PCM that dictation takes. */
class SpeechAudio(private val file: File, val levels: FloatArray) {
  fun slice(segment: SpeechSegment, target: File) {
    RandomAccessFile(file, "r").use { source ->
      val from = (segment.startMs * BYTES_PER_MS).coerceAtMost(source.length())
      val to = (segment.endMs * BYTES_PER_MS).coerceAtMost(source.length())
      val bytes = ByteArray((to - from).toInt())
      source.seek(from)
      source.readFully(bytes)
      target.writeBytes(bytes)
    }
  }

  companion object {
    private const val SAMPLE_RATE = 16_000
    private const val BYTES_PER_MS = SAMPLE_RATE * 2 / 1000L

    fun decode(parts: List<VideoPart>, target: File): SpeechAudio {
      val writer = Writer(target)
      writer.use { parts.forEach { part -> decodePart(part, writer) } }
      return SpeechAudio(target, writer.levels.toFloatArray())
    }

    private fun decodePart(part: VideoPart, writer: Writer) {
      val extractor = MediaExtractor()
      var codec: MediaCodec? = null
      try {
        extractor.setDataSource(part.file.path)
        val track = (0 until extractor.trackCount).firstOrNull {
          extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
        }
        if (track != null) {
          extractor.selectTrack(track)
          val format = extractor.getTrackFormat(track)
          codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
          codec.configure(format, null, null, 0)
          codec.start()
          drain(extractor, codec, part, writer)
        }
      } finally {
        codec?.release()
        extractor.release()
      }
      // Keeps the sound on the video's clock when a part's audio ends before its picture.
      writer.padTo((part.startMs + part.durationMs) * SAMPLE_RATE / 1000)
    }

    private fun drain(extractor: MediaExtractor, codec: MediaCodec, part: VideoPart, writer: Writer) {
      val info = MediaCodec.BufferInfo()
      var inputDone = false
      var sampleRate = SAMPLE_RATE
      var channels = 1
      var first = true
      while (true) {
        if (!inputDone) {
          val index = codec.dequeueInputBuffer(TIMEOUT_US)
          if (index >= 0) {
            val size = extractor.readSampleData(codec.getInputBuffer(index)!!, 0)
            if (size < 0) {
              codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputDone = true
            } else {
              codec.queueInputBuffer(index, 0, size, extractor.sampleTime, 0)
              extractor.advance()
            }
          }
        }
        val index = codec.dequeueOutputBuffer(info, TIMEOUT_US)
        if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          sampleRate = codec.outputFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
          channels = codec.outputFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        } else if (index >= 0) {
          if (info.size > 0) {
            if (first) writer.padTo((part.startMs + info.presentationTimeUs / 1000) * SAMPLE_RATE / 1000)
            first = false
            writer.write(codec.getOutputBuffer(index)!!, info, sampleRate, channels)
          }
          codec.releaseOutputBuffer(index, false)
          if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
        }
      }
    }

    private const val TIMEOUT_US = 10_000L
  }

  /** Resamples by averaging, writes PCM and measures each frame's loudness as it goes. */
  private class Writer(target: File) : AutoCloseable {
    private val out = target.outputStream().buffered()
    private val frame = ShortArray((SAMPLE_RATE * SpeechSegmenter.FRAME_MS / 1000).toInt())
    private var filled = 0
    private var written = 0L
    private var phase = 0
    private var sum = 0L
    private var summed = 0
    val levels = mutableListOf<Float>()

    fun write(buffer: ByteBuffer, info: MediaCodec.BufferInfo, sampleRate: Int, channels: Int) {
      buffer.position(info.offset)
      buffer.limit(info.offset + info.size)
      val samples = buffer.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
      while (samples.remaining() >= channels) {
        var mixed = 0
        repeat(channels) { mixed += samples.get() }
        sum += mixed / channels
        summed += 1
        phase += SAMPLE_RATE
        if (phase < sampleRate) continue
        val value = (sum / summed).toShort()
        while (phase >= sampleRate) {
          put(value)
          phase -= sampleRate
        }
        sum = 0
        summed = 0
      }
    }

    fun padTo(sample: Long) {
      while (written < sample) put(0)
    }

    private fun put(value: Short) {
      out.write(value.toInt() and 0xff)
      out.write(value.toInt() shr 8 and 0xff)
      written += 1
      frame[filled++] = value
      if (filled == frame.size) flushFrame()
    }

    private fun flushFrame() {
      levels.add(SpeechSegmenter.loudnessDb(frame, filled))
      filled = 0
    }

    override fun close() {
      if (filled > 0) flushFrame()
      out.close()
    }
  }
}
