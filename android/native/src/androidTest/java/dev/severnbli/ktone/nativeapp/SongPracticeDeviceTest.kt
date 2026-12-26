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
                val initial = idleState(screen)
                assertEquals(file.name, initial.song?.name)
                assertEquals(0L, initial.startMs)
                assertEquals(5000L, initial.endMs)
                assertTrue(initial.referencePoints.count { abs((it.midi ?: 0f) - 57f) < 0.15f } > 10)

                screen.onActivity {
                    it.audio.saveTake(TakeBuffer(rate, 5000), listOf(PitchPoint(1f, 57f)))
                    it.audio.selectSegment(context, initial.startMs, initial.endMs)
                    it.audio.importSong(context, Uri.fromFile(File(file.path + ".missing")))
                }
                val failed = idleState(screen)
                assertEquals(AudioFailure.SONG, failed.error)
                assertEquals(1, failed.takes.size)
                assertSame(initial.referencePoints, failed.referencePoints)

                screen.onActivity {
                    it.audio.selectSegment(context, 5000, 6000)
                    it.audio.stop()
                }
                assertSame(initial.referencePoints, idleState(screen).referencePoints)
                screen.onActivity { it.audio.selectSegment(context, 5000, 6000) }
                val selected = idleState(screen)
                assertEquals(5000L, selected.startMs)
                assertEquals(6000L, selected.endMs)
                assertTrue(selected.takes.isEmpty())
                assertTrue(selected.referencePoints.all { it.seconds in 0f..1f })
                assertTrue(selected.referencePoints.count { abs((it.midi ?: 0f) - 69f) < 0.15f } > 10)
                screen.recreate()
                assertEquals(selected, idleState(screen))
            }
        } finally {
            file.delete()
        }
    }

    private fun idleState(screen: ActivityScenario<MainActivity>): AudioUiState {
        val deadline = SystemClock.elapsedRealtime() + 15000
        do {
            lateinit var state: AudioUiState
            screen.onActivity { state = it.audio.state }
            if (state.phase == AudioPhase.IDLE) return state
            SystemClock.sleep(30)
        } while (SystemClock.elapsedRealtime() < deadline)
        throw AssertionError("Song selection did not finish")
    }
}
