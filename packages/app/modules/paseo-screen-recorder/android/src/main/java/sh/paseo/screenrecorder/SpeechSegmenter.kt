package sh.paseo.screenrecorder

import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

data class SpeechSegment(val startMs: Long, val endMs: Long)

/**
 * Splits a recording into remarks at the pauses. It works on the loudness of 30 ms frames: speech is
 * whatever stands out from this recording's own background, so a noisy room doesn't count as talking.
 */
object SpeechSegmenter {
  const val FRAME_MS = 30L
  private const val SILENCE_DB = -90f
  /** Quieter than this is never speech, however silent the room is. */
  private const val MIN_SPEECH_DB = -50f
  /** Louder than this is always speech, for someone who talks without a pause to measure the room in. */
  private const val CERTAIN_SPEECH_DB = -30f
  private const val ABOVE_BACKGROUND_DB = 10f
  private const val PAUSE_MS = 900L
  private const val MIN_SPEECH_MS = 240L
  private const val PADDING_MS = 240L
  private const val MAX_REMARK_MS = 45_000L

  fun loudnessDb(samples: ShortArray, count: Int): Float {
    if (count == 0) return SILENCE_DB
    var sum = 0.0
    for (index in 0 until count) sum += samples[index].toDouble() * samples[index]
    val rms = sqrt(sum / count) / 32768.0
    return if (rms <= 0.0) SILENCE_DB else max(SILENCE_DB, (20 * log10(rms)).toFloat())
  }

  fun segments(levels: FloatArray): List<SpeechSegment> {
    if (levels.isEmpty()) return emptyList()
    val background = levels.sortedArray()[levels.size / 10]
    val threshold = min(CERTAIN_SPEECH_DB, max(MIN_SPEECH_DB, background + ABOVE_BACKGROUND_DB))
    val pauseFrames = (PAUSE_MS / FRAME_MS).toInt()
    val ranges = mutableListOf<IntRange>()
    for (frame in levels.indices) {
      if (levels[frame] < threshold) continue
      val last = ranges.lastOrNull()
      if (last != null && frame - last.last <= pauseFrames) ranges[ranges.lastIndex] = last.first..frame
      else ranges.add(frame..frame)
    }
    val end = levels.size * FRAME_MS
    return ranges
      .filter { range -> range.count { levels[it] >= threshold } * FRAME_MS >= MIN_SPEECH_MS }
      .flatMap { split(it, levels) }
      .map { SpeechSegment(max(0, it.first * FRAME_MS - PADDING_MS), min(end, (it.last + 1) * FRAME_MS + PADDING_MS)) }
  }

  /** Cuts a long remark at its quietest frame, so a cut falls between words. */
  private fun split(range: IntRange, levels: FloatArray): List<IntRange> {
    val maxFrames = (MAX_REMARK_MS / FRAME_MS).toInt()
    val parts = mutableListOf<IntRange>()
    var first = range.first
    while (range.last - first >= maxFrames) {
      val cut = (first + maxFrames / 2 until first + maxFrames).minByOrNull { levels[it] }!!
      parts.add(first until cut)
      first = cut
    }
    parts.add(first..range.last)
    return parts
  }
}
