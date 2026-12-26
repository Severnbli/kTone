package dev.severnbli.ktone.nativeapp

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin

internal fun writeStereoWav(file: File, sampleRate: Int, frames: Int, sample: (frame: Int, channel: Int) -> Short) {
    val size = frames * 4
    val data = ByteBuffer.allocate(44 + size).order(ByteOrder.LITTLE_ENDIAN)
    data.put("RIFF".toByteArray()).putInt(36 + size).put("WAVEfmt ".toByteArray()).putInt(16)
    data.putShort(1).putShort(2).putInt(sampleRate).putInt(sampleRate * 4).putShort(4).putShort(16)
    data.put("data".toByteArray()).putInt(size)
    repeat(frames) { frame ->
        data.putShort(sample(frame, 0))
        data.putShort(sample(frame, 1))
    }
    file.writeBytes(data.array())
}

@RunWith(AndroidJUnit4::class)
class SongDecoderDeviceTest {
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext

    @Test fun seeksDownmixesAndReducesStereoWavToExactlyTheMarkedFrames() {
        val file = File.createTempFile("ktone-precise-", ".wav", context.cacheDir)
        try {
            val rate = 96_000
            fun sample(frame: Int, channel: Int): Short = when (channel) {
                0 -> (frame % 101 * 32).toShort()
                else -> (1000 + frame % 101 * 4).toShort()
            }
            writeStereoWav(file, rate, 2 * rate, ::sample)
            val song = SongDecoder.inspect(context, Uri.fromFile(file))
            assertEquals(file.name, song.name)
            assertEquals(2000L, song.durationMs)
            val clip = SongDecoder.decode(context, song, 1013, 1327) { true }
            assertEquals(48_000, clip.sampleRate)
            assertEquals(314 * 48, clip.samples.size)
            for (i in clip.samples.indices) {
                val frame = 1013 * 96 + 2 * i
                val mean = (sample(frame, 0) + sample(frame, 1) + sample(frame + 1, 0) + sample(frame + 1, 1)) / 4
                assertEquals("frame $i", mean, clip.samples[i].toInt())
            }
        } finally {
            file.delete()
        }
    }

    @Test(timeout = 20_000) fun seeksAndDecodesOnlyTheSelectedAacTone() {
        val file = File.createTempFile("ktone-seek-", ".m4a", context.cacheDir)
        try {
            writeAac(file)
            val song = SongDecoder.inspect(context, Uri.fromFile(file))
            val clip = SongDecoder.decode(context, song, 1300, 1750) { true }
            assertEquals(48_000, clip.sampleRate)
            assertEquals(21_600, clip.samples.size)
            // Second half is 440 Hz, first half is 220 Hz. Ignore codec transients at the edges.
            val center = clip.samples.sliceArray(2400 until 19200)
            val crossings = (1 until center.size).count { center[it - 1] < 0 && center[it] >= 0 }
            assertTrue("expected 440 Hz; got $crossings cycles in 350 ms", abs(crossings - 154) <= 2)
        } finally {
            file.delete()
        }
    }

    /** Two seconds of generated mono PCM written through the platform AAC encoder. */
    private fun writeAac(file: File) {
        val rate = 48_000
        val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, 1).apply {
            setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
            setInteger(MediaFormat.KEY_BIT_RATE, 96_000)
        }
        val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        val muxer = MediaMuxer(file.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        try {
            codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            codec.start()
            var frames = 0
            var inputDone = false
            var track = -1
            val info = MediaCodec.BufferInfo()
            while (true) {
                val input = if (inputDone) -1 else codec.dequeueInputBuffer(0)
                if (input >= 0) {
                    val buffer = checkNotNull(codec.getInputBuffer(input)).order(ByteOrder.nativeOrder())
                    val count = minOf(1024, buffer.remaining() / 2, 2 * rate - frames)
                    val timeUs = frames * 1_000_000L / rate
                    repeat(count) {
                        val hz = if (frames < rate) 220 else 440
                        buffer.putShort((11_000 * sin(2 * PI * hz * frames++ / rate)).toInt().toShort())
                    }
                    inputDone = count == 0
                    codec.queueInputBuffer(input, 0, 2 * count, timeUs, if (inputDone) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
                }
                when (val out = codec.dequeueOutputBuffer(info, 10_000)) {
                    MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        track = muxer.addTrack(codec.outputFormat)
                        muxer.start()
                    }
                    else -> if (out >= 0) {
                        if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
                            muxer.writeSampleData(track, checkNotNull(codec.getOutputBuffer(out)), info)
                        }
                        codec.releaseOutputBuffer(out, false)
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
                    }
                }
            }
            muxer.stop()
        } finally {
            codec.release()
            muxer.release()
        }
    }
}
