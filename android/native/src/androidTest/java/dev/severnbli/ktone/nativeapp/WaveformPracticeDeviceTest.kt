package dev.severnbli.ktone.nativeapp

import android.net.Uri
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class WaveformPracticeDeviceTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val rate = 16000

    private fun writeTone(file: File, hz: Int = 220, amplitude: Int = 10000) {
        writeStereoWav(file, rate, 6 * rate) { frame, _ ->
            (amplitude * sin(2 * PI * hz * frame / rate)).toInt().toShort()
        }
    }

    @Test fun replacingOrCancellingASelectionCommitsOnlyThePlayableLoop() {
        val file = File.createTempFile("ktone-loop-", ".wav", context.cacheDir)
        try {
            writeTone(file)
            ActivityScenario.launch(MainActivity::class.java).use { screen ->
                screen.onActivity { it.audio.importSong(context, Uri.fromFile(file)) }
                val original = await(screen) { it.phase == AudioPhase.IDLE && it.waveform != null }
                screen.onActivity { it.audio.setTranspose(2) }
                await(screen) { it.phase == AudioPhase.IDLE && it.semitones == 2 }
                screen.onActivity {
                    val audio = it.audio
                    audio.saveTake(TakeBuffer(rate, original.endMs), listOf(PitchPoint(1f, 59f)))
                    audio.loopSegment(context, 2000, 3000)
                    assertEquals(2000L, audio.state.pendingStartMs)
                    assertEquals(3000L, audio.state.pendingEndMs)
                    audio.stop()
                    assertNull(audio.state.pendingStartMs)
                    assertEquals(original.endMs, audio.state.endMs)
                    assertEquals(1, audio.state.takes.size)
                    audio.loopSegment(context, original.startMs, original.endMs)
                }
                val replayed = await(screen) { it.isLooping && it.progressSeconds > 0 }
                assertEquals(1, replayed.takes.size)
                screen.onActivity {
                    it.audio.loopSegment(context, 2000, 3000)
                    it.audio.loopSegment(context, 4000, 5500)
                }
                val selected = await(screen) { it.phase == AudioPhase.REFERENCE && it.isLooping && it.progressSeconds > 0 }
                assertSame(original.waveform, selected.waveform)
                assertEquals(4000L, selected.startMs)
                assertEquals(5500L, selected.endMs)
                assertEquals(2, selected.semitones)
                assertNull(selected.pendingEndMs)
                assertTrue(selected.takes.isEmpty())
                assertTrue(selected.referencePoints.any { p -> (p.midi ?: 0f) in 58.9f..59.1f })

                screen.onActivity {
                    it.audio.stop()
                    it.audio.saveTake(TakeBuffer(rate, 1500), listOf(PitchPoint(.5f, 59f)))
                }
                assertTrue(file.delete())
                screen.onActivity { it.audio.loopSegment(context, 1000, 1500) }
                val failed = await(screen) { it.error == AudioFailure.SONG }
                assertFalse(failed.isLooping)
                assertNull(failed.pendingStartMs)
                assertEquals(selected.startMs, failed.startMs)
                assertEquals(selected.endMs, failed.endMs)
                assertSame(selected.referencePoints, failed.referencePoints)
                assertEquals(1, failed.takes.size)
                screen.onActivity { it.audio.loopSegment(context, selected.startMs, selected.endMs) }
                await(screen) { it.isLooping && it.progressSeconds > 0 }
            }
        } finally {
            file.delete()
        }
    }

    @Test fun missingWaveformSourceCanBePickedAgainWithoutLosingTheExercise() {
        val file = File.createTempFile("ktone-wave-retry-", ".wav", context.cacheDir)
        val uri = Uri.fromFile(file)
        try {
            writeTone(file)
            ActivityScenario.launch(MainActivity::class.java).use { screen ->
                screen.onActivity {
                    it.audio.setWaveformActive(false)
                    it.audio.importSong(context, uri)
                }
                val original = await(screen) { it.phase == AudioPhase.IDLE && it.song?.uri == uri }
                assertNull(original.waveform)
                assertTrue(file.delete())
                screen.onActivity { it.audio.setWaveformActive(true) }
                val missing = await(screen) { it.waveformFailed }
                assertSame(original.referencePoints, missing.referencePoints)
                assertNull(missing.error)
                screen.onActivity {
                    it.audio.saveTake(TakeBuffer(rate, original.endMs), listOf(PitchPoint(1f, 57f)))
                    it.audio.playReference(loop = true)
                }
                await(screen) { it.isLooping && it.progressSeconds > 0 }
                writeTone(file)
                screen.onActivity { it.audio.importSong(context, uri) }
                val recovered = await(screen) { it.waveform != null }
                assertEquals(1, recovered.takes.size)
                assertSame(original.referencePoints, recovered.referencePoints)
                assertFalse(recovered.waveformFailed)
                screen.recreate()
                screen.onActivity {
                    assertSame(recovered.waveform, it.audio.state.waveform)
                    it.audio.useBuiltIn()
                    assertNull(it.audio.state.waveform)
                }
            }
        } finally {
            file.delete()
        }
    }

    @Test fun archivedAudioDoesNotUseTheWaveformOfAReplacementAtTheSameUri() {
        val file = File.createTempFile("ktone-wave-replaced-", ".wav", context.cacheDir)
        val uri = Uri.fromFile(file)
        val store = HistoryStore(File(context.noBackupFilesDir, "practice-history"))
        try {
            writeTone(file)
            ActivityScenario.launch(MainActivity::class.java).use { screen ->
                screen.onActivity { it.audio.importSong(context, uri) }
                await(screen) { it.phase == AudioPhase.IDLE && it.waveform != null }
                screen.onActivity {
                    it.audio.saveTake(TakeBuffer(rate, 5000), listOf(PitchPoint(1f, 57f)))
                    it.audio.persistTake(1)
                }
                await(screen) { it.takes.single().saveStatus == TakeSaveStatus.SAVED }
                val group = store.groups().single { it.songName == file.name }
                writeTone(file, hz = 440, amplitude = 25000)

                // First restore with the cached original live, then with the replacement live.
                repeat(2) { pass ->
                    screen.onActivity { it.audio.openHistoryGroup(group.id) }
                    val deadline = SystemClock.elapsedRealtime() + 10000
                    var ready = false
                    while (!ready && SystemClock.elapsedRealtime() < deadline) {
                        screen.onActivity { ready = it.audio.history.group?.id == group.id && !it.audio.history.loading }
                        if (!ready) SystemClock.sleep(25)
                    }
                    assertTrue(ready)
                    screen.onActivity { it.audio.resumeHistoryGroup() }
                    val archived = await(screen) { it.waveformFailed && it.phase == AudioPhase.IDLE }
                    assertNull(archived.waveform)
                    assertTrue(archived.referencePoints.any { (it.midi ?: 0f) in 56.9f..57.1f })
                    if (pass == 0) assertEquals(1, archived.takes.size)
                    screen.onActivity { it.audio.loopSegment(context, archived.startMs, archived.endMs) }
                    await(screen) { it.isLooping && it.progressSeconds > 0 }
                    screen.onActivity { it.audio.importSong(context, uri) }
                    val replacement = await(screen) { it.phase == AudioPhase.IDLE && it.waveform != null }
                    assertTrue(replacement.referencePoints.any { (it.midi ?: 0f) in 68.9f..69.1f })
                    assertTrue(replacement.waveform!!.max() > .7f)
                    assertTrue(replacement.takes.isEmpty())
                }
            }
        } finally {
            file.delete()
            store.groups().filter { it.songName == file.name }.forEach { group ->
                group.takes.forEach { store.delete(group.id, it.id) }
            }
        }
    }

    private fun await(screen: ActivityScenario<MainActivity>, ready: (AudioUiState) -> Boolean): AudioUiState {
        val deadline = SystemClock.elapsedRealtime() + 15000
        do {
            lateinit var state: AudioUiState
            screen.onActivity { state = it.audio.state }
            if (ready(state)) return state
            SystemClock.sleep(25)
        } while (SystemClock.elapsedRealtime() < deadline)
        throw AssertionError("Timed out waiting for the selected waveform or loop")
    }
}
