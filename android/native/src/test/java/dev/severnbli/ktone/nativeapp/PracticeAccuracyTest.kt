package dev.severnbli.ktone.nativeapp

import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PracticeAccuracyTest {
    private fun contour(stepMs: Int, pitch: (Int) -> Float?): List<PitchPoint> =
        (stepMs / 2 until 1000 step stepMs).map { ms -> PitchPoint(ms / 1000f, pitch(ms)) }

    @Test fun comparesByTimeAndIgnoresSilentReferencePassages() {
        val reference = contour(20) { ms -> when {
            ms < 200 -> null
            ms < 600 -> 69f
            else -> 71f
        } }
        val performance = contour(10) { ms -> if (ms < 600) 69.25f else null }
        // The singer matches the first half of the target, despite different analysis rates.
        val percent = inTunePercent(reference, emptyList(), performance, 1f)
        assertEquals(50, percent)
        assertNull(inTunePercent(contour(20) { null }, emptyList(), performance, 1f))
    }

    @Test fun silenceAndWrongOctavesCountAsMissesAgainstTheActiveKey() {
        val notes = listOf(PhraseNote(73, 0f, 1f))
        assertEquals(100, inTunePercent(emptyList(), notes, contour(10) { 73.5f }, 1f))
        assertEquals(0, inTunePercent(emptyList(), notes, contour(10) { 73.51f }, 1f))
        assertEquals(0, inTunePercent(emptyList(), notes, contour(10) { 61f }, 1f))
        assertEquals(0, inTunePercent(emptyList(), notes, emptyList(), 1f))
    }

    @Test fun missingFramesDoNotExtendAPreviousSungNoteAcrossTheGap() {
        val notes = listOf(PhraseNote(60, 0f, 1f))
        val truncated = contour(10) { 60f }.filter { it.seconds < .5f }
        assertEquals(50, inTunePercent(emptyList(), notes, truncated, 1f))
    }

    @Test fun outOfPhaseVibratoIsScoredByItsCenter() {
        val reference = contour(20) { 69f }.map {
            val swing = (0.75 * sin(2 * PI * 5 * it.seconds)).toFloat()
            PitchPoint(it.seconds, 69f + swing, 69f)
        }
        val take = reference.map { PitchPoint(it.seconds, 138f - it.midi!!, 69f) }
        assertEquals(100, inTunePercent(reference, emptyList(), take, 1f))
        assertEquals(0, inTunePercent(reference, emptyList(), take.map { it.copy(centerMidi = 69.75f) }, 1f))
    }

    @Test fun settlingTimeIsExcludedWhileSilentAndMissingSungFramesCountAsMisses() {
        val reference = contour(20) { 69f }.map { if (it.seconds < .2f) it.copy(centerMidi = null) else it }
        val take = contour(20) { 69f }.mapNotNull {
            when {
                it.seconds < .4f -> it.copy(centerMidi = null)
                it.seconds < .8f -> it
                it.seconds < .9f -> PitchPoint(it.seconds, null)
                else -> null
            }
        }
        assertEquals(67, inTunePercent(reference, emptyList(), take, 1f))
    }

    @Test fun legacyVoicedCurvesCannotScoreEvenWhenTheyHaveSilentEdges() {
        val notes = listOf(PhraseNote(69, 0f, 1f))
        val oldTake = contour(20) { if (it in 250..750) 69f else null }.map { it.copy(centerMidi = null) }
        assertNull(inTunePercent(emptyList(), notes, oldTake, 1f))
        assertNull(inTunePercent(oldTake, emptyList(), contour(20) { 69f }, 1f))
        assertEquals(0, inTunePercent(emptyList(), notes, contour(20) { null }, 1f))
    }

    @Test fun anInvalidDurationCannotProduceAScore() {
        val notes = listOf(PhraseNote(60, 0f, 1f))
        for (seconds in listOf(0f, -1f, 31f, Float.NaN, Float.POSITIVE_INFINITY)) {
            assertNull(inTunePercent(emptyList(), notes, emptyList(), seconds))
        }
    }
}
