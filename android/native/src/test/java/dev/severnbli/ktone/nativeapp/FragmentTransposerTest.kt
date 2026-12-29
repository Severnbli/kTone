package dev.severnbli.ktone.nativeapp

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.pow
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class FragmentTransposerTest {
    @Test fun pitchChangesAcrossTheRangeWithoutMovingNoteOrRestBoundaries() {
        for (rate in listOf(8000, 44100, 48000)) {
            val input = ShortArray(2 * rate) { i ->
                val hz = when {
                    i < rate / 2 -> 220.0
                    i < rate -> 0.0
                    else -> 330.0
                }
                (12000 * sin(i * 2 * PI * hz / rate)).toInt().toShort()
            }
            for (shift in listOf(-12, -5, 1, 7, 12)) {
                val result = FragmentTransposer.transpose(input, rate, shift) { true }
                val ratio = 2.0.pow(shift / 12.0)
                assertEquals(input.size, result.size)
                for ((from, to, hz) in listOf(Triple(0.06, 0.46, 220.0), Triple(1.05, 1.95, 330.0))) {
                    val first = (from * rate).toInt()
                    val last = (to * rate).toInt()
                    val crossings = (first until last).count { result[it] <= 0 && result[it + 1] > 0 }
                    assertEquals("rate=$rate, shift=$shift", hz * ratio, crossings * rate.toDouble() / (last - first), 4.0)
                }
                assertTrue("rest retained at $rate/$shift", ((rate * .55).toInt() until (rate * .96).toInt()).all { result[it] == 0.toShort() })
                val lastSound = result.indexOfLast { abs(it.toInt()) > 500 }
                assertTrue("end retained at $rate/$shift: $lastSound", lastSound > result.size - rate / 40)
            }
        }
    }

    @Test fun zeroSemitonesUsesTheOriginalAndShortClipsKeepTheirLength() {
        val samples = ShortArray(4000) { (9000 * sin(it * 2 * PI * 220.0 / 8000)).toInt().toShort() }
        assertSame(samples, FragmentTransposer.transpose(samples, 8000, 0) { true })
        for (length in listOf(1, 80, 800, 4000)) {
            for (shift in listOf(-12, 12)) {
                val shifted = FragmentTransposer.transpose(samples.copyOf(length), 8000, shift) { true }
                assertEquals(length, shifted.size)
                if (length >= 800) assertTrue(shifted.any { abs(it.toInt()) > 500 })
            }
        }
    }

    @Test fun sustainedBassRemainsAudibleThroughTheLastMillisecondOfALoop() {
        val rate = 8000
        val input = ShortArray(rate * 2) { (11000 * sin(it * 2 * PI * 83.0 / rate)).toInt().toShort() }
        for (shift in -PhraseExercise.MAX_TRANSPOSE..PhraseExercise.MAX_TRANSPOSE) {
            val shifted = FragmentTransposer.transpose(input, rate, shift) { true }
            assertTrue("end of loop, shift=$shift", shifted.takeLast(rate / 1000).any { abs(it.toInt()) > 200 })
        }
    }

    @Test(expected = java.util.concurrent.CancellationException::class)
    fun supersededRenderStopsBetweenBlocks() {
        var checks = 0
        FragmentTransposer.transpose(ShortArray(48000), 48000, 3) { ++checks < 3 }
    }
}
