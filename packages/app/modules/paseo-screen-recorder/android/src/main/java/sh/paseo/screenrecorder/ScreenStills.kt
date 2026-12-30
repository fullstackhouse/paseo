package sh.paseo.screenrecorder

import android.graphics.Bitmap
import android.graphics.Color
import android.media.MediaMetadataRetriever
import java.io.File
import kotlin.math.abs

data class Still(val file: File, val atMs: Long)

/** Pictures of what was on screen during a remark: one at its start, more when the screen changes. */
class ScreenStills(private val parts: List<VideoPart>, private val directory: File) : AutoCloseable {
  private var open: Pair<VideoPart, MediaMetadataRetriever>? = null
  private var count = 0

  fun during(segment: SpeechSegment): List<Still> {
    val stills = mutableListOf<Still>()
    var shown: IntArray? = null
    var atMs = segment.startMs
    while (atMs < segment.endMs && stills.size < MAX_PER_REMARK) {
      frameAt(atMs)?.let { frame ->
        val print = fingerprint(frame)
        if (shown == null || differs(shown!!, print)) {
          count += 1
          val file = File(directory, "screen-%03d.jpg".format(count))
          file.outputStream().use { frame.compress(Bitmap.CompressFormat.JPEG, 80, it) }
          stills.add(Still(file, atMs))
          shown = print
        }
        frame.recycle()
      }
      atMs += STEP_MS
    }
    return stills
  }

  /** A screen that doesn't move sends no frames, so a new part can start without one: use the last one before it. */
  private fun frameAt(atMs: Long): Bitmap? {
    var index = parts.indexOfLast { it.startMs <= atMs }
    var offsetMs = if (index >= 0) atMs - parts[index].startMs else 0
    while (index >= 0) {
      val part = parts[index]
      val frame = try {
        retriever(part).getFrameAtTime(offsetMs.coerceAtMost(part.durationMs) * 1000, MediaMetadataRetriever.OPTION_CLOSEST)
      } catch (_: RuntimeException) {
        null
      }
      if (frame != null) return frame
      index -= 1
      if (index >= 0) offsetMs = parts[index].durationMs
    }
    return null
  }

  private fun retriever(part: VideoPart): MediaMetadataRetriever {
    open?.let { (current, retriever) ->
      if (current == part) return retriever
      retriever.release()
      open = null
    }
    return MediaMetadataRetriever().also {
      open = part to it
      it.setDataSource(part.file.path)
    }
  }

  private fun fingerprint(frame: Bitmap): IntArray {
    val small = Bitmap.createScaledBitmap(frame, PRINT_WIDTH, PRINT_HEIGHT, true)
    val pixels = IntArray(PRINT_WIDTH * PRINT_HEIGHT)
    small.getPixels(pixels, 0, PRINT_WIDTH, 0, 0, PRINT_WIDTH, PRINT_HEIGHT)
    if (small != frame) small.recycle()
    return IntArray(pixels.size) { (Color.red(pixels[it]) + Color.green(pixels[it]) + Color.blue(pixels[it])) / 3 }
  }

  private fun differs(before: IntArray, after: IntArray) =
    before.indices.count { abs(before[it] - after[it]) > CHANGED_LEVEL } > before.size * CHANGED_SHARE

  override fun close() {
    open?.second?.release()
    open = null
  }

  private companion object {
    const val STEP_MS = 3_000L
    const val MAX_PER_REMARK = 4
    const val PRINT_WIDTH = 24
    const val PRINT_HEIGHT = 48
    const val CHANGED_LEVEL = 16
    const val CHANGED_SHARE = 0.08
  }
}
