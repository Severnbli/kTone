package dev.severnbli.ktone.nativeapp

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToLong

internal enum class WaveGrip { START, END, NEW }

internal fun SegmentBounds.timeAt(fraction: Double): Long =
    startMs + ((endMs - startMs) * fraction.coerceIn(0.0, 1.0)).roundToLong()

internal fun SegmentBounds.fractionAt(ms: Long): Double = (ms - startMs).toDouble() / (endMs - startMs)

/** The top tab belongs to A and the bottom tab to B, even when both occupy one pixel. */
internal fun chooseWaveGrip(x: Float, yFraction: Float, left: Float, right: Float, tolerance: Float): WaveGrip {
    val nearLeft = abs(x - left) <= tolerance
    val nearRight = abs(x - right) <= tolerance
    return when {
        nearLeft && nearRight -> when {
            yFraction < .4f -> WaveGrip.START
            yFraction > .6f -> WaveGrip.END
            abs(x - left) <= abs(x - right) -> WaveGrip.START
            else -> WaveGrip.END
        }
        nearLeft -> WaveGrip.START
        nearRight -> WaveGrip.END
        else -> WaveGrip.NEW
    }
}

internal fun waveSelection(
    grip: WaveGrip, original: SegmentBounds, anchor: Long, finger: Long, duration: Long,
): SegmentBounds {
    val min = minOf(duration, PhraseExercise.MIN_SEGMENT_MS)
    val max = minOf(duration, PhraseExercise.MAX_SEGMENT_MS)
    return when (grip) {
        WaveGrip.START -> original.copy(startMs = finger.coerceIn(maxOf(0, original.endMs - max), original.endMs - min))
        WaveGrip.END -> original.copy(endMs = finger.coerceIn(original.startMs + min, minOf(duration, original.startMs + max)))
        WaveGrip.NEW -> {
            val length = abs(finger - anchor).coerceIn(min, max)
            val start = if (finger >= anchor) anchor else anchor - length
            val boundedStart = start.coerceIn(0, duration - length)
            SegmentBounds(boundedStart, boundedStart + length)
        }
    }
}

/** Keep context on both sides and enough time to grab either boundary on a short take. */
internal fun waveDetail(bounds: SegmentBounds, duration: Long): SegmentBounds {
    val span = duration.coerceAtMost(maxOf(2_000L, 2 * (bounds.endMs - bounds.startMs)))
    val start = (bounds.startMs + (bounds.endMs - bounds.startMs - span) / 2).coerceIn(0, duration - span)
    return SegmentBounds(start, start + span)
}

/** A displayed bar takes the loudest bin in its time interval so brief peaks survive scaling. */
internal fun waveBars(peaks: FloatArray, window: SegmentBounds, duration: Long, bars: Int): FloatArray {
    if (bars <= 0 || peaks.isEmpty()) return FloatArray(0)
    val start = window.startMs.toDouble() / duration * peaks.size
    val step = (window.endMs - window.startMs).toDouble() / duration * peaks.size / bars
    return FloatArray(bars) { i ->
        val first = floor(start + i * step).toInt().coerceIn(0, peaks.lastIndex)
        val end = ceil(start + (i + 1) * step).toInt().coerceIn(first + 1, peaks.size)
        var peak = 0f
        for (j in first until end) peak = maxOf(peak, peaks[j])
        peak
    }
}
