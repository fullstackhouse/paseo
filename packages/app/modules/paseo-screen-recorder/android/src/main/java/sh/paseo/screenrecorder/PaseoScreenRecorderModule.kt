package sh.paseo.screenrecorder

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class ScreenRecorderException(message: String) : CodedException("ERR_SCREEN_RECORDER", message, null)

class PaseoScreenRecorderModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val main = Handler(Looper.getMainLooper())
  private var starting: Promise? = null
  private var partBytes = 0L

  private val listener = object : ScreenRecorderService.Listener {
    override fun started(directory: File, startedAt: Long) {
      starting?.resolve(mapOf("directory" to directory.path, "startedAt" to startedAt))
      starting = null
    }

    override fun stopped(directory: File) {
      sendEvent("onStopped", mapOf("directory" to directory.path))
    }

    override fun failed(message: String) {
      starting?.reject(ScreenRecorderException(message))
      starting = null
    }
  }

  override fun definition() = ModuleDefinition {
    Name("PaseoScreenRecorder")
    Events("onStopped")

    OnCreate {
      ScreenRecorderService.listener = listener
      appContext.reactContext?.let { RecordingFiles.deleteExpired(it, System.currentTimeMillis()) }
    }

    OnDestroy {
      if (ScreenRecorderService.listener == listener) ScreenRecorderService.listener = null
    }

    // Resolves once recording, or null when the person declined to share the screen.
    AsyncFunction("start") { maxPartBytes: Double, promise: Promise ->
      main.post {
        val activity = appContext.currentActivity
        if (activity == null) {
          promise.reject(Exceptions.MissingActivity())
        } else if (starting != null || ScreenRecorderService.isRecording) {
          promise.reject(ScreenRecorderException("Already recording"))
        } else {
          starting = promise
          partBytes = maxPartBytes.toLong()
          activity.startActivityForResult(consentIntent(activity), CONSENT_REQUEST)
        }
      }
    }

    OnActivityResult { _, result ->
      if (result.requestCode == CONSENT_REQUEST) {
        val consent = result.data
        if (result.resultCode == Activity.RESULT_OK && consent != null) {
          try {
            ScreenRecorderService.start(context, consent, partBytes)
          } catch (error: Exception) {
            listener.failed(error.message ?: "Couldn't record the screen")
          }
        } else {
          starting?.resolve(null)
          starting = null
        }
      }
    }

    // The notification's Stop.
    OnNewIntent { intent -> stopFrom(intent) }
    OnActivityEntersForeground { appContext.currentActivity?.intent?.let(::stopFrom) }

    AsyncFunction("stop") { promise: Promise ->
      main.post {
        ScreenRecorderService.stop()
        promise.resolve(null)
      }
    }

    AsyncFunction("cancel") { promise: Promise ->
      main.post {
        ScreenRecorderService.cancel()
        promise.resolve(null)
      }
    }

    // Finds the remarks and their pictures. Slow (it decodes the whole recording), so it runs off the main thread.
    AsyncFunction("read") { path: String ->
      val directory = RecordingFiles.require(context, path)
      val parts = RecordingFiles.parts(directory)
      val audio = SpeechAudio.decode(parts, File(directory, "audio.pcm"))
      val remarks = ScreenStills(parts, directory).use { stills ->
        SpeechSegmenter.segments(audio.levels).mapIndexed { index, segment ->
          val speech = File(directory, "remark-%03d.pcm".format(index + 1))
          audio.slice(segment, speech)
          mapOf(
            "startMs" to segment.startMs,
            "endMs" to segment.endMs,
            "audioUri" to uri(speech),
            "stills" to stills.during(segment).map { mapOf("uri" to uri(it.file), "atMs" to it.atMs) },
          )
        }
      }
      mapOf(
        "remarks" to remarks,
        "videos" to parts.map { mapOf("uri" to uri(it.file), "startMs" to it.startMs, "durationMs" to it.durationMs) },
      )
    }

    AsyncFunction("delete") { path: String ->
      RecordingFiles.require(context, path).deleteRecursively()
      Unit
    }
  }

  private fun stopFrom(intent: Intent) {
    if (!intent.getBooleanExtra(ScreenRecorderService.EXTRA_STOP, false)) return
    // The activity keeps its intent, so an old Stop would end the next recording.
    intent.removeExtra(ScreenRecorderService.EXTRA_STOP)
    ScreenRecorderService.stop()
  }

  private fun consentIntent(activity: Activity): Intent {
    val manager = activity.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
    // From Android 14 the dialog offers a single app by default, which would miss the browser.
    return if (Build.VERSION.SDK_INT >= 34) {
      manager.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
    } else {
      manager.createScreenCaptureIntent()
    }
  }

  private fun uri(file: File) = Uri.fromFile(file).toString()

  private companion object {
    const val CONSENT_REQUEST = 7302
  }
}
