package sh.paseo.screenrecorder

import android.content.Context
import android.media.MediaMetadataRetriever
import java.io.File

data class VideoPart(val file: File, val startMs: Long, val durationMs: Long)

/** Recordings on the phone. Each one is a directory with its video parts and what was read out of them. */
object RecordingFiles {
  private const val RETENTION_MS = 30L * 24 * 60 * 60 * 1000

  private fun root(context: Context) = File(context.filesDir, "screen-recordings")

  fun create(context: Context): File =
    File(root(context), System.currentTimeMillis().toString()).apply { mkdirs() }

  /** Refuses anything but one of our recordings, because the path comes back from JavaScript. */
  fun require(context: Context, path: String): File {
    val directory = File(path).canonicalFile
    require(directory.parentFile == root(context).canonicalFile) { "Not a screen recording: $path" }
    return directory
  }

  fun deleteExpired(context: Context, now: Long) {
    root(context).listFiles()?.forEach { directory ->
      val created = directory.name.toLongOrNull() ?: 0L
      if (now - created > RETENTION_MS) directory.deleteRecursively()
    }
  }

  fun partFile(directory: File, index: Int) = File(directory, "part-%03d.mp4".format(index + 1))

  /** The parts in order on one clock. A part the recorder never finished can't be opened and is left out. */
  fun parts(directory: File): List<VideoPart> {
    var start = 0L
    return (directory.listFiles() ?: emptyArray())
      .filter { it.name.startsWith("part-") && it.name.endsWith(".mp4") }
      .sortedBy { it.name }
      .mapNotNull { file ->
        val duration = durationMs(file) ?: return@mapNotNull null
        VideoPart(file, start, duration).also { start += duration }
      }
  }

  private fun durationMs(file: File): Long? {
    val retriever = MediaMetadataRetriever()
    return try {
      retriever.setDataSource(file.path)
      retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?.takeIf { it > 0 }
    } catch (_: RuntimeException) {
      null
    } finally {
      retriever.release()
    }
  }
}
