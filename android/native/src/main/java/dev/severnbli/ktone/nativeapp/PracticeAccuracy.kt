package dev.severnbli.ktone.nativeapp

import kotlin.math.abs
import kotlin.math.roundToInt

/** Percentage of comparable reference time sung within half a semitone, using the vibrato centers. */
internal fun inTunePercent(
    referencePoints: List<PitchPoint>,
    referenceNotes: List<PhraseNote>,
    takePoints: List<PitchPoint>,
    durationSeconds: Float,
): Int? {
    if (!durationSeconds.isFinite() || durationSeconds <= 0f ||
        durationSeconds > PhraseExercise.MAX_SEGMENT_MS / 1000f) return null
    // Legacy contours have the pitch trace but no reliable centers. Silent edges cannot
    // turn a take with no comparable voiced frames into a zero-percent score.
    if (takePoints.none { it.centerMidi != null } && takePoints.any { it.midi != null }) return null
    val reference = ContourReader(referencePoints)
    val take = ContourReader(takePoints)
    val durationMs = (durationSeconds * 1000).roundToInt()
    var pitchedMs = 0
    var matchedMs = 0
    for (startMs in 0 until durationMs step 20) {
        val widthMs = minOf(20, durationMs - startMs)
        val time = (startMs + widthMs / 2f) / 1000f
        val target = if (referenceNotes.isEmpty()) reference.frameAt(time)?.centerMidi else referenceNotes.firstOrNull {
            time >= it.startSeconds && time < it.startSeconds + it.durationSeconds
        }?.midi?.toFloat()
        if (target == null) continue
        val frame = take.frameAt(time)
        val center = frame?.centerMidi
        if (center == null && frame?.midi != null) continue
        pitchedMs += widthMs
        if (center != null && abs(center - target) <= 0.5f) matchedMs += widthMs
    }
    return if (pitchedMs == 0) null else (matchedMs * 100.0 / pitchedMs).roundToInt()
}

/** Analyzer frames are uniformly spaced and include unvoiced frames. Read them in time order. */
private class ContourReader(private val points: List<PitchPoint>) {
    private var index = 0
    // Even the lowest supported sample rate (8 kHz) has a hop of only 64 ms.
    private val halfHop = if (points.size > 1)
        ((points[1].seconds - points[0].seconds) / 2).coerceIn(0f, 0.032f) else 0.01f

    fun frameAt(time: Float): PitchPoint? {
        if (points.isEmpty()) return null
        while (index < points.lastIndex && time > (points[index].seconds + points[index + 1].seconds) / 2) index++
        val nearest = points[index]
        return if (abs(time - nearest.seconds) <= halfHop + 0.00001f) nearest else null
    }
}
