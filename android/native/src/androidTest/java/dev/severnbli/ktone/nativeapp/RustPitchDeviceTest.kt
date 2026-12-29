package dev.severnbli.ktone.nativeapp

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.math.PI
import kotlin.math.pow
import kotlin.math.sin

@RunWith(AndroidJUnit4::class)
class RustPitchDeviceTest {
    @Test
    fun packagedDetectorTracksSharpA4AndReleasesOnSilence() {
        val sampleRate = 48_000
        val hz = 440.0 * 2.0.pow(18.0 / 1200.0)
        val output = FloatArray(RustPitch.OUTPUT_SIZE)
        RustPitch(sampleRate).use { detector ->
            var voiced = false
            var sawVoicedOnset = false
            repeat(60) { hop ->
                val pcm = ShortArray(2048) { i ->
                    (9000 * sin(2 * PI * hz * (hop * 512 + i) / sampleRate)).toInt().toShort()
                }
                voiced = detector.process(pcm, output)
                if (voiced && !sawVoicedOnset) {
                    assertEquals(hz, output[0].toDouble(), 1.0)
                    assertEquals(69f, output[2], 0f)
                    assertEquals(0f, output[4], 0f)
                    sawVoicedOnset = true
                }
            }
            assertTrue(sawVoicedOnset)
            assertTrue(voiced)
            assertEquals(1f, output[4], 0f)
            assertEquals(hz, output[0].toDouble(), 1.0)
            assertEquals(69.18f, output[1], 0.04f)
            assertEquals(69f, output[2], 0f)
            assertEquals(18f, output[3], 3f)
            val silence = ShortArray(2048)
            repeat(40) { voiced = detector.process(silence, output) }
            assertFalse(voiced)
        }
    }
}
