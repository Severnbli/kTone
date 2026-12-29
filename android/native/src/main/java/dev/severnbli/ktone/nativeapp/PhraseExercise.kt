package dev.severnbli.ktone.nativeapp

import kotlin.math.PI
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

data class PitchPoint(val seconds: Float, val midi: Float?, val centerMidi: Float? = midi) {
    internal fun transposed(semitones: Int) = copy(midi = midi?.plus(semitones), centerMidi = centerMidi?.plus(semitones))

    internal companion object {
        fun fromDetector(seconds: Float, values: FloatArray?): PitchPoint {
            val center = if (values != null && values[4] != 0f) values[2] + values[3] / 100f else null
            return PitchPoint(seconds, values?.get(1), center)
        }
    }
}
data class PitchReading(val hz: Float, val midi: Float, val stableMidi: Int, val cents: Float, val centerReady: Boolean)
data class PhraseNote(val midi: Int, val startSeconds: Float, val durationSeconds: Float)
enum class TakeSaveStatus { UNSAVED, SAVING, SAVED, FAILED }
data class PracticeTake(
    val number: Int, val points: List<PitchPoint>, val id: String, val recordedAtMs: Long,
    val saveStatus: TakeSaveStatus = TakeSaveStatus.UNSAVED,
)
internal data class SegmentBounds(val startMs: Long, val endMs: Long)

object PhraseExercise {
    const val DURATION_MS = 3200L
    const val MIN_SEGMENT_MS = 500L
    const val MAX_SEGMENT_MS = 30000L
    const val DEFAULT_SEGMENT_MS = 5000L
    const val MAX_TRANSPOSE = 12
    const val durationSeconds = DURATION_MS / 1000f
    const val leadInSeconds = 1f
    val notes = listOf(62, 65, 64, 62).mapIndexed { index, midi ->
        PhraseNote(midi, index * 0.8f, 0.8f)
    }

    fun notesAt(semitones: Int): List<PhraseNote> =
        if (semitones == 0) notes else notes.map { it.copy(midi = it.midi + semitones) }

    internal fun segment(durationMs: Long, startMs: Long, endMs: Long): SegmentBounds {
        require(durationMs > 0)
        val shortest = minOf(durationMs, MIN_SEGMENT_MS)
        val start = startMs.coerceIn(0, durationMs - shortest)
        val duration = (endMs.coerceIn(start, durationMs) - start).coerceIn(shortest, MAX_SEGMENT_MS)
        return SegmentBounds(start, start + duration)
    }

    internal fun reference(sampleRate: Int, semitones: Int = 0): ShortArray {
        val samples = ShortArray((durationSeconds * sampleRate).roundToInt())
        for (note in notesAt(semitones)) {
            val start = (note.startSeconds * sampleRate).roundToInt()
            val end = ((note.startSeconds + note.durationSeconds) * sampleRate).roundToInt()
            val frequency = 440.0 * 2.0.pow((note.midi - 69) / 12.0)
            for (i in start until end) {
                val t = (i - start).toDouble() / sampleRate
                val remaining = (end - 1 - i).toDouble() / sampleRate
                val envelope = min(1.0, min(t / 0.015, remaining / 0.045))
                samples[i] = (9000 * envelope * sin(2 * PI * frequency * t)).roundToInt().toShort()
            }
        }
        return samples
    }
}

/** A sample-counted take. Lead-in and any samples beyond its end stay out of replay. */
internal class TakeBuffer(val sampleRate: Int, durationMs: Long = PhraseExercise.DURATION_MS) {
    val samples = ShortArray(((durationMs * sampleRate + 500) / 1000).toInt())
    private var skip = (PhraseExercise.leadInSeconds * sampleRate).roundToInt()
    private var written = 0
    val preparing get() = skip > 0
    val complete get() = written == samples.size
    val seconds get() = if (preparing) PhraseExercise.leadInSeconds - skip.toFloat() / sampleRate
        else written.toFloat() / sampleRate

    fun append(block: ShortArray, count: Int) {
        val offset = min(skip, count)
        skip -= offset
        val length = min(count - offset, samples.size - written)
        block.copyInto(samples, written, offset, offset + length)
        written += length
    }
}

/** Delivers every complete window without allocating on the capture path. */
internal class PitchWindows(
    private val sampleRate: Int,
    private val analyze: (ShortArray, FloatArray) -> Boolean,
    private val onFrame: (Float, FloatArray?) -> Unit,
) {
    companion object {
        const val SIZE = 2048
        const val HOP = 512
    }

    private val frame = ShortArray(SIZE)
    private val result = FloatArray(RustPitch.OUTPUT_SIZE)
    private var used = 0
    private var elapsed = 0L

    fun push(samples: ShortArray, count: Int, offset: Int = 0) {
        var pos = offset
        val end = offset + count
        while (pos < end) {
            val n = min(SIZE - used, end - pos)
            samples.copyInto(frame, used, pos, pos + n)
            pos += n
            used += n
            elapsed += n
            if (used == SIZE) {
                val pitched = analyze(frame, result)
                onFrame((elapsed - SIZE / 2).toFloat() / sampleRate, if (pitched) result else null)
                frame.copyInto(frame, 0, HOP, SIZE)
                used = SIZE - HOP
            }
        }
    }
}
