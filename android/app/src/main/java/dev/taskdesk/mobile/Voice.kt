package dev.taskdesk.mobile

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.concurrent.thread

/** 16-bit mono PCM as a WAV file (what /api/voice and /api/dictate read). Pure, tested. */
object Wav {
    const val RATE = 16_000

    fun of(pcm: ByteArray, rate: Int = RATE): ByteArray {
        val b = ByteBuffer.allocate(44 + pcm.size).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(36 + pcm.size).put("WAVE".toByteArray())
        b.put("fmt ".toByteArray()).putInt(16).putShort(1).putShort(1).putInt(rate).putInt(rate * 2).putShort(2).putShort(16)
        b.put("data".toByteArray()).putInt(pcm.size).put(pcm)
        return b.array()
    }

    fun seconds(wav: ByteArray, rate: Int = RATE): Double = (wav.size - 44).coerceAtLeast(0) / (rate * 2.0)
}

/**
 * The mic for voice messages and dictation: 16 kHz mono 16-bit, like web/voice.ts. `level` gives the loudness of the
 * last chunk (0..1) for the recording bar. RECORD_AUDIO must be granted first.
 */
class Recorder(private val level: (Float) -> Unit = {}, private val pcm: ((ByteArray, Int) -> Unit)? = null) {
    private var rec: AudioRecord? = null
    private val out = ByteArrayOutputStream()
    @Volatile private var running = false
    private var worker: Thread? = null

    @SuppressLint("MissingPermission")
    fun start(): Boolean {
        val min = AudioRecord.getMinBufferSize(Wav.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (min <= 0) return false
        val r = runCatching { AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, Wav.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, min * 4) }.getOrNull()
        if (r == null || r.state != AudioRecord.STATE_INITIALIZED) { r?.release(); return false }
        rec = r
        out.reset()
        running = true
        r.startRecording()
        worker = thread(name = "recorder") {
            val buf = ByteArray(min)
            while (running) {
                val n = r.read(buf, 0, buf.size)
                if (n > 0) {
                    synchronized(out) { out.write(buf, 0, n) }
                    pcm?.invoke(buf, n)
                    var peak = 0
                    for (i in 0 until n - 1 step 2) peak = maxOf(peak, kotlin.math.abs((buf[i].toInt() and 0xff) or (buf[i + 1].toInt() shl 8)))
                    level(peak / 32768f)
                }
            }
        }
        return true
    }

    /** Stops and gives the recording as WAV; null when nothing was recorded. */
    fun stop(): ByteArray? {
        running = false
        worker?.join(1_000)
        rec?.runCatching { stop() }
        rec?.release()
        rec = null
        val data = synchronized(out) { out.toByteArray() }
        return if (data.size < Wav.RATE / 5) null else Wav.of(data)
    }

    fun cancel() { stop() }
}
