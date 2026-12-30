package sh.paseo.screenrecorder

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaRecorder
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.DisplayMetrics
import android.view.WindowManager
import java.io.File

/**
 * Records the screen and the microphone while you use other apps. A foreground service, because Android
 * only lets one capture the screen, and its notification is the way to stop from another app.
 */
class ScreenRecorderService : Service() {
  interface Listener {
    fun started(directory: File, startedAt: Long)
    /** The recording ended: by `stop`, by Android's own Stop, or by an error after which the parts so far are kept. */
    fun stopped(directory: File)
    fun failed(message: String)
  }

  private val main = Handler(Looper.getMainLooper())
  private var projection: MediaProjection? = null
  private var recorder: MediaRecorder? = null
  private var display: VirtualDisplay? = null
  private var directory: File? = null
  private var nextPart = 0

  private val projectionCallback = object : MediaProjection.Callback() {
    override fun onStop() = finish()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent == null || recorder != null) return START_NOT_STICKY
    running = this
    try {
      showNotification()
      @Suppress("DEPRECATION")
      val consent = intent.getParcelableExtra<Intent>(EXTRA_CONSENT)!!
      record(consent, intent.getLongExtra(EXTRA_PART_BYTES, 0))
    } catch (error: Exception) {
      release()
      directory?.deleteRecursively()
      directory = null
      listener?.failed(error.message ?: "Couldn't record the screen")
      end()
    }
    return START_NOT_STICKY
  }

  private fun record(consent: Intent, partBytes: Long) {
    val manager = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
    val projection = manager.getMediaProjection(Activity.RESULT_OK, consent) ?: error("Android didn't share the screen")
    this.projection = projection
    projection.registerCallback(projectionCallback, main)
    val directory = RecordingFiles.create(this)
    this.directory = directory
    val metrics = DisplayMetrics()
    @Suppress("DEPRECATION")
    (getSystemService(Context.WINDOW_SERVICE) as WindowManager).defaultDisplay.getRealMetrics(metrics)
    val scale = minOf(1f, SHORT_SIDE.toFloat() / minOf(metrics.widthPixels, metrics.heightPixels))
    val width = encodable(metrics.widthPixels * scale)
    val height = encodable(metrics.heightPixels * scale)

    @Suppress("DEPRECATION")
    val recorder = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(this) else MediaRecorder()
    this.recorder = recorder
    recorder.setAudioSource(MediaRecorder.AudioSource.MIC)
    recorder.setVideoSource(MediaRecorder.VideoSource.SURFACE)
    recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
    recorder.setVideoEncoder(MediaRecorder.VideoEncoder.H264)
    recorder.setVideoSize(width, height)
    recorder.setVideoFrameRate(FRAME_RATE)
    recorder.setVideoEncodingBitRate(VIDEO_BITS_PER_SECOND)
    recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
    recorder.setAudioChannels(1)
    recorder.setAudioSamplingRate(48_000)
    recorder.setAudioEncodingBitRate(AUDIO_BITS_PER_SECOND)
    recorder.setOutputFile(RecordingFiles.partFile(directory, nextPart++))
    recorder.setMaxFileSize(partBytes)
    recorder.setOnInfoListener { active, what, _ ->
      if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_FILESIZE_APPROACHING) {
        active.setNextOutputFile(RecordingFiles.partFile(directory, nextPart++))
      } else if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_FILESIZE_REACHED) {
        finish()
      }
    }
    recorder.setOnErrorListener { _, _, _ -> finish() }
    recorder.prepare()
    display = projection.createVirtualDisplay(
      "Paseo", width, height, (metrics.densityDpi * scale).toInt(),
      DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, recorder.surface, null, null,
    )
    recorder.start()
    listener?.started(directory, System.currentTimeMillis())
  }

  private fun finish() {
    val finished = directory ?: return
    directory = null
    release()
    listener?.stopped(finished)
    end()
  }

  private fun discard() {
    val dropped = directory ?: return
    directory = null
    release()
    dropped.deleteRecursively()
    end()
  }

  private fun release() {
    // `stop` throws when nothing was recorded yet; the unfinished part is then left out by RecordingFiles.parts.
    recorder?.runCatching { stop() }
    recorder?.release()
    recorder = null
    display?.release()
    display = null
    projection?.unregisterCallback(projectionCallback)
    projection?.stop()
    projection = null
  }

  private fun end() {
    if (running == this) running = null
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  override fun onTaskRemoved(rootIntent: Intent?) = finish()

  override fun onDestroy() {
    finish()
    super.onDestroy()
  }

  private fun showNotification() {
    val notifications = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    notifications.createNotificationChannel(
      NotificationChannel(CHANNEL, "Screen recording", NotificationManager.IMPORTANCE_LOW),
    )
    // Opens Paseo as well as stopping: the app sends the recording, and its timers sleep in the background.
    val stop = PendingIntent.getActivity(
      this, 0,
      packageManager.getLaunchIntentForPackage(packageName)!!.putExtra(EXTRA_STOP, true),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val notification = Notification.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.paseo_screen_recorder_dot)
      .setContentTitle("Recording your screen and voice")
      .setContentText("Tap to stop and go back to Paseo")
      .setUsesChronometer(true)
      .setOngoing(true)
      .setContentIntent(stop)
      .addAction(Notification.Action.Builder(null, "Stop", stop).build())
      .apply {
        if (Build.VERSION.SDK_INT >= 31) setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
      }
      .build()
    if (Build.VERSION.SDK_INT >= 30) {
      startForeground(
        NOTIFICATION, notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE,
      )
    } else {
      startForeground(NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
    }
  }

  companion object {
    const val EXTRA_STOP = "sh.paseo.screenrecorder.STOP"
    private const val EXTRA_CONSENT = "consent"
    private const val EXTRA_PART_BYTES = "partBytes"
    private const val CHANNEL = "screen-recording"
    private const val NOTIFICATION = 7301
    private const val SHORT_SIDE = 720
    private const val FRAME_RATE = 15
    private const val VIDEO_BITS_PER_SECOND = 1_000_000
    private const val AUDIO_BITS_PER_SECOND = 64_000

    private var running: ScreenRecorderService? = null
    var listener: Listener? = null

    val isRecording get() = running?.directory != null

    fun start(context: Context, consent: Intent, partBytes: Long) {
      context.startForegroundService(
        Intent(context, ScreenRecorderService::class.java)
          .putExtra(EXTRA_CONSENT, consent)
          .putExtra(EXTRA_PART_BYTES, partBytes),
      )
    }

    fun stop() {
      running?.finish()
    }

    fun cancel() {
      running?.discard()
    }

    /** H.264 encoders take sizes in blocks of 16. */
    private fun encodable(size: Float) = (size / 16).toInt() * 16
  }
}
