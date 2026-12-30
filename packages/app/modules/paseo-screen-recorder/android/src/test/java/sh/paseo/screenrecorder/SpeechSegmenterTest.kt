package sh.paseo.screenrecorder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SpeechSegmenterTest {
  private fun levels(vararg parts: Pair<Long, Float>) =
    parts.flatMap { (ms, db) -> List((ms / SpeechSegmenter.FRAME_MS).toInt()) { db } }.toFloatArray()

  @Test
  fun splitsRemarksAtPauses() {
    val found = SpeechSegmenter.segments(
      levels(3000L to -60f, 3000L to -20f, 3000L to -60f, 1500L to -25f, 3000L to -60f),
    )
    assertEquals(listOf(SpeechSegment(2760, 6240), SpeechSegment(8760, 10740)), found)
  }

  @Test
  fun keepsAShortBreathInsideOneRemark() {
    val found = SpeechSegmenter.segments(
      levels(3000L to -60f, 1500L to -20f, 600L to -60f, 1500L to -20f, 3000L to -60f),
    )
    assertEquals(1, found.size)
  }

  @Test
  fun ignoresClicksAndSteadyNoise() {
    assertEquals(emptyList<SpeechSegment>(), SpeechSegmenter.segments(levels(3000L to -60f, 90L to -10f, 3000L to -60f)))
    assertEquals(emptyList<SpeechSegment>(), SpeechSegmenter.segments(levels(6000L to -40f)))
    assertEquals(emptyList<SpeechSegment>(), SpeechSegmenter.segments(FloatArray(0)))
  }

  @Test
  fun hearsSomeoneWhoNeverPauses() {
    assertEquals(1, SpeechSegmenter.segments(levels(6000L to -20f)).size)
  }

  @Test
  fun cutsALongRemarkBetweenWordsWithoutLosingAny() {
    val found = SpeechSegmenter.segments(
      levels(3000L to -60f, 30_000L to -20f, 300L to -45f, 30_000L to -20f, 9000L to -60f),
    )
    assertEquals(2, found.size)
    assertTrue(found[0].endMs >= found[1].startMs)
    assertTrue(found[1].startMs in 32_000L..34_000L)
  }

  @Test
  fun measuresLoudness() {
    assertEquals(-90f, SpeechSegmenter.loudnessDb(ShortArray(480), 480), 0f)
    assertEquals(-6f, SpeechSegmenter.loudnessDb(ShortArray(480) { 16384 }, 480), 0.1f)
  }
}
