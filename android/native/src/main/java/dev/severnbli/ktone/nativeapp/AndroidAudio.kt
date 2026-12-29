package dev.severnbli.ktone.nativeapp

import android.annotation.SuppressLint
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.os.SystemClock

/** Used only by the controller's serial audio worker. The worker owns device cleanup. */
internal object AndroidAudio {
    private const val STALL_MS = 3000L

    @SuppressLint("MissingPermission") // The activity gates capture; the controller handles revocation.
    private fun openRecorder(): AudioRecord {
        for (rate in intArrayOf(48000, 44100, 16000)) {
            val minimum = AudioRecord.getMinBufferSize(
                rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT
            )
            if (minimum <= 0) continue
            val recorder = try {
                AudioRecord.Builder()
                    .setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
                    .setAudioFormat(format(rate, AudioFormat.CHANNEL_IN_MONO))
                    .setBufferSizeInBytes(maxOf(minimum, PitchWindows.SIZE * 2))
                    .build()
            } catch (_: UnsupportedOperationException) {
                continue
            } catch (_: IllegalArgumentException) {
                continue
            }
            if (recorder.state == AudioRecord.STATE_INITIALIZED) return recorder
            recorder.release()
        }
        throw IllegalStateException("No supported mono microphone format")
    }

    private fun format(rate: Int, channels: Int): AudioFormat = AudioFormat.Builder()
        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
        .setSampleRate(rate)
        .setChannelMask(channels)
        .build()

    fun record(
        active: () -> Boolean,
        onReady: (Int) -> Unit,
        onBlock: (ShortArray, Int) -> Boolean,
    ) {
        if (!active()) return
        val rec = openRecorder()
        try {
            if (!active()) return
            rec.startRecording()
            check(rec.recordingState == AudioRecord.RECORDSTATE_RECORDING)
            onReady(rec.sampleRate)
            val block = ShortArray(PitchWindows.HOP)
            var lastInput = SystemClock.elapsedRealtime()
            while (active()) {
                val n = rec.read(block, 0, block.size, AudioRecord.READ_NON_BLOCKING)
                if (n < 0) throw IllegalStateException("AudioRecord.read returned $n")
                if (n == 0) {
                    check(SystemClock.elapsedRealtime() - lastInput < STALL_MS) { "Microphone stalled" }
                    Thread.sleep(4)
                } else {
                    lastInput = SystemClock.elapsedRealtime()
                    if (!onBlock(block, n)) break
                }
            }
        } finally {
            try {
                if (rec.recordingState == AudioRecord.RECORDSTATE_RECORDING) rec.stop()
            } finally {
                rec.release()
            }
        }
    }

    fun play(samples: ShortArray, rate: Int, loop: Boolean, active: () -> Boolean, progress: (Float) -> Unit) {
        if (!active()) return
        val track = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setAudioFormat(format(rate, AudioFormat.CHANNEL_OUT_MONO))
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(samples.size * 2)
            .build()
        try {
            check(track.write(samples, 0, samples.size) == samples.size)
            if (loop) check(track.setLoopPoints(0, samples.size, -1) == AudioTrack.SUCCESS)
            if (!active()) return
            track.play()
            var previous = 0L
            var lastAdvance = SystemClock.elapsedRealtime()
            while (active()) {
                // Static tracks count the total frames played across native loop boundaries.
                val frames = Integer.toUnsignedLong(track.playbackHeadPosition)
                if (frames != previous) {
                    val position = if (loop) frames % samples.size else minOf(frames, samples.size.toLong())
                    progress(position.toFloat() / rate)
                    previous = frames
                    lastAdvance = SystemClock.elapsedRealtime()
                }
                if ((!loop && frames >= samples.size) || track.playState == AudioTrack.PLAYSTATE_STOPPED) return
                check(SystemClock.elapsedRealtime() - lastAdvance < STALL_MS) { "Playback stalled" }
                Thread.sleep(24)
            }
        } finally {
            try {
                if (track.playState == AudioTrack.PLAYSTATE_PLAYING) track.pause()
            } finally {
                track.release()
            }
        }
    }
}
