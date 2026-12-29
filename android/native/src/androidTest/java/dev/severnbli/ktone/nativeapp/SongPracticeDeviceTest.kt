package dev.severnbli.ktone.nativeapp

import android.net.Uri
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SongPracticeDeviceTest {
    @Test fun transposeUsesOriginalContourAndKeepsOnlyTakesInTheCommittedKey() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val file = File.createTempFile("ktone-key-", ".wav", context.cacheDir)
        try {
            val rate = 24000
            writeStereoWav(file, rate, 2 * rate) { frame, _ ->
                if (frame < rate / 3) 0 else (10000 * sin(frame * 2 * PI * 220 / rate)).toInt().toShort()
            }
            ActivityScenario.launch(MainActivity::class.java).use { screen ->
                screen.onActivity { it.audio.importSong(context, Uri.fromFile(file)) }
                val original = awaitState(screen)
                assertTrue(original.referencePoints.any { it.midi == null })
                assertTrue(original.referencePoints.any { it.midi != null && it.centerMidi == null })
                assertTrue(original.referencePoints.any { it.centerMidi != null && abs(it.centerMidi - 57f) < 0.15f })
                screen.onActivity {
                    val audio = it.audio
                    audio.saveTake(TakeBuffer(rate, 2000), listOf(PitchPoint(0.8f, 57f)))
                    audio.setTranspose(4)
                    audio.setTranspose(0)
                }
                val cancelled = awaitState(screen)
                assertEquals(1, cancelled.takes.size)
                assertSame(original.referencePoints, cancelled.referencePoints)
                screen.onActivity {
                    it.audio.setTranspose(2)
                    it.audio.setTranspose(-5)
                }
                val shifted = awaitState(screen)
                assertEquals(-5, shifted.semitones)
                assertTrue(shifted.takes.isEmpty())
                assertEquals(original.referencePoints.map { PitchPoint(it.seconds, it.midi?.minus(5), it.centerMidi?.minus(5)) }, shifted.referencePoints)

                val sung = listOf(PitchPoint(0.8f, 52.3f))
                screen.onActivity {
                    val audio = it.audio
                    audio.saveTake(TakeBuffer(rate, 2000), sung)
                    audio.setTranspose(-5)
                    assertSame(sung, audio.state.takes.single().points)
                    audio.playTake(1)
                    assertEquals(AudioPhase.REPLAY, audio.state.phase)
                    audio.stop()
                }
                screen.recreate()
                assertEquals(-5, awaitState(screen).semitones)
                screen.onActivity { it.audio.setTranspose(0) }
                assertSame(original.referencePoints, awaitState(screen).referencePoints)

                screen.onActivity { it.audio.setTranspose(3) }
                awaitState(screen)
                screen.onActivity { it.audio.selectSegment(context, 1000, 1750) }
                val nextRange = awaitState(screen)
                assertEquals(3, nextRange.semitones)
                assertEquals(0.75f, nextRange.durationSeconds, 0f)
                assertTrue(nextRange.referencePoints.count { abs((it.midi ?: 0f) - 60f) < 0.15f } > 5)
                screen.onActivity { it.audio.playReference(loop = true) }
                awaitState(screen) { it.isLooping && it.progressSeconds > 0f }
                screen.onActivity { it.audio.setTranspose(-2) }
                awaitState(screen) { it.phase == AudioPhase.REFERENCE && it.isLooping &&
                    it.semitones == -2 && it.progressSeconds > 0f }
                screen.onActivity {
                    it.audio.stop()
                    it.audio.useBuiltIn()
                    assertEquals(0, it.audio.state.semitones)
                    it.audio.setTranspose(12)
                }
                assertEquals(12, awaitState(screen).semitones)
                screen.onActivity { it.audio.importSong(context, Uri.fromFile(file)) }
                assertEquals(0, awaitState(screen).semitones)
            }
        } finally {
            file.delete()
        }
    }

    @Test fun onlyACommittedReferenceChangeClearsThePreviousTakes() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val file = File.createTempFile("ktone-phrase-", ".wav", context.cacheDir)
        try {
            val rate = 24000
            writeStereoWav(file, rate, 6 * rate) { frame, _ ->
                val hz = if (frame < rate * 5) 220.0 else 440.0
                (10000 * sin(frame.toDouble() / rate * 2 * PI * hz)).toInt().toShort()
            }
            ActivityScenario.launch(MainActivity::class.java).use { screen ->
                screen.onActivity { it.audio.importSong(context, Uri.fromFile(file)) }
                val initial = awaitState(screen)
                assertEquals(file.name, initial.song?.name)
                assertEquals(0L, initial.startMs)
                assertEquals(5000L, initial.endMs)
                assertTrue(initial.referencePoints.count { abs((it.midi ?: 0f) - 57f) < 0.15f } > 10)

                screen.onActivity {
                    it.audio.saveTake(TakeBuffer(rate, 5000), listOf(PitchPoint(1f, 57f)))
                    it.audio.selectSegment(context, initial.startMs, initial.endMs)
                    it.audio.importSong(context, Uri.fromFile(File(file.path + ".missing")))
                }
                val failed = awaitState(screen)
                assertEquals(AudioFailure.SONG, failed.error)
                assertEquals(1, failed.takes.size)
                assertSame(initial.referencePoints, failed.referencePoints)

                screen.onActivity {
                    it.audio.selectSegment(context, 5000, 6000)
                    it.audio.stop()
                }
                assertSame(initial.referencePoints, awaitState(screen).referencePoints)
                screen.onActivity { it.audio.selectSegment(context, 5000, 6000) }
                val selected = awaitState(screen)
                assertEquals(5000L, selected.startMs)
                assertEquals(6000L, selected.endMs)
                assertTrue(selected.takes.isEmpty())
                assertTrue(selected.referencePoints.all { it.seconds in 0f..1f })
                assertTrue(selected.referencePoints.count { abs((it.midi ?: 0f) - 69f) < 0.15f } > 10)
                screen.recreate()
                assertEquals(selected, awaitState(screen))
            }
        } finally {
            file.delete()
        }
    }

    private fun awaitState(
        screen: ActivityScenario<MainActivity>,
        matches: (AudioUiState) -> Boolean = { it.phase == AudioPhase.IDLE },
    ): AudioUiState {
        val deadline = SystemClock.elapsedRealtime() + 15000
        do {
            lateinit var state: AudioUiState
            screen.onActivity { state = it.audio.state }
            if (matches(state)) return state
            SystemClock.sleep(30)
        } while (SystemClock.elapsedRealtime() < deadline)
        throw AssertionError("Timed out waiting for the expected practice state")
    }
}
