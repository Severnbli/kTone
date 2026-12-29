package dev.severnbli.ktone.nativeapp

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.SonicAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CancellationException
import kotlin.math.pow

/** Renders mono PCM on the audio worker, at the original rate and on the original timeline. */
@OptIn(UnstableApi::class)
internal object FragmentTransposer {
    private const val BLOCK_FRAMES = 2048

    fun transpose(samples: ShortArray, sampleRate: Int, semitones: Int, active: () -> Boolean): ShortArray {
        require(sampleRate > 0 && semitones in -PhraseExercise.MAX_TRANSPOSE..PhraseExercise.MAX_TRANSPOSE)
        if (!active()) throw CancellationException()
        if (semitones == 0 || samples.isEmpty()) return samples

        val processor = SonicAudioProcessor()
        processor.setPitch(2.0.pow(semitones / 12.0).toFloat())
        processor.setSpeed(1f)
        processor.configure(AudioProcessor.AudioFormat(sampleRate, 1, C.ENCODING_PCM_16BIT))
        processor.flush()

        val result = ShortArray(samples.size)
        val input = ByteBuffer.allocateDirect(BLOCK_FRAMES * Short.SIZE_BYTES).order(ByteOrder.nativeOrder())
        val shorts = input.asShortBuffer()
        var written = 0
        fun drain() {
            val output = processor.output.asShortBuffer()
            val count = minOf(output.remaining(), result.size - written)
            output.get(result, written, count)
            written += count
        }
        fun feed(data: ShortArray) {
            var start = 0
            while (start < data.size) {
                if (!active()) throw CancellationException()
                val count = minOf(BLOCK_FRAMES, data.size - start)
                shorts.clear()
                shorts.put(data, start, count)
                input.position(0).limit(count * Short.SIZE_BYTES)
                processor.queueInput(input)
                drain()
                start += count
            }
        }
        try {
            feed(samples)
            // Sonic needs pitch-period lookahead. Reflect the tail so its normal EOS
            // zero padding cannot mute the last part of a sustained note on every loop.
            val lookahead = minOf(samples.size, sampleRate / 20)
            feed(ShortArray(lookahead) { samples[samples.lastIndex - it] })
            processor.queueEndOfStream()
            drain()
            return result
        } finally {
            processor.reset()
        }
    }
}
