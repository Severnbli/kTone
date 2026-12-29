package dev.severnbli.ktone.nativeapp

import android.net.Uri
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PracticeHistoryDeviceTest {
    @Test fun savedTakesFromDifferentDaysCanBeComparedAndPracticedWithoutTheSourceFile() {
        val app = InstrumentationRegistry.getInstrumentation().targetContext
        val song = File.createTempFile("ktone-history-", ".wav", app.cacheDir)
        val store = HistoryStore(File(app.noBackupFilesDir, "practice-history"))
        val rate = 16000
        val earlier = LocalDate.of(2024, 2, 1).atTime(12, 0).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
        val later = earlier + 7 * 86400000L
        val sung = listOf(60f, 62f, 61f)
        try {
            writeStereoWav(song, rate, rate) { frame, _ ->
                (12000 * sin(frame * 2 * PI * 220 / rate)).toInt().toShort()
            }
            ActivityScenario.launch(MainActivity::class.java).use { screen ->
                screen.onActivity { it.audio.importSong(app, Uri.fromFile(song)) }
                await(screen) { it.state.phase == AudioPhase.IDLE && it.state.song?.name == song.name }
                screen.onActivity { it.audio.setTranspose(3) }
                await(screen) { it.state.phase == AudioPhase.IDLE && it.state.semitones == 3 }
                for ((i, instant) in listOf(earlier, later, later + 1000).withIndex()) {
                    screen.onActivity {
                        val take = TakeBuffer(rate, 1000)
                        take.samples.fill((i + 1).toShort())
                        it.audio.saveTake(take, listOf(PitchPoint(.5f, sung[i])), instant)
                        it.audio.persistTake(i + 1)
                        it.audio.persistTake(i + 1)
                    }
                    await(screen) { it.state.takes.last().saveStatus == TakeSaveStatus.SAVED }
                }
                screen.onActivity { it.audio.openHistory() }
                await(screen) { it.history.groups.any { group -> group.songName == song.name } }
                screen.onActivity {
                    it.audio.openHistoryGroup(it.audio.history.groups.single { group -> group.songName == song.name }.id)
                }
                await(screen) { it.history.group?.takes?.size == 3 && !it.history.loading }
                screen.onActivity { it.audio.deleteHistoryTake(it.audio.state.takes.last().id) }
                await(screen) { it.history.group?.takes?.size == 2 && !it.history.loading }
                screen.onActivity {
                    it.audio.closeHistory()
                    assertEquals(TakeSaveStatus.UNSAVED, it.audio.state.takes.last().saveStatus)
                    it.audio.persistTake(3)
                }
                await(screen) { it.state.takes.last().saveStatus == TakeSaveStatus.SAVED }
            }
            assertTrue(song.delete())
            ActivityScenario.launch(MainActivity::class.java).use { screen ->
                screen.onActivity { it.audio.openHistory() }
                await(screen) { it.history.groups.any { group -> group.songName == song.name } }
                screen.onActivity {
                    val group = it.audio.history.groups.single { g -> g.songName == song.name }
                    assertEquals(3, group.takes.size)
                    it.audio.openHistoryGroup(group.id)
                }
                await(screen) { !it.history.loading && it.history.traces.size == 2 }
                screen.onActivity {
                    val library = it.audio.history
                    val selected = library.selectedIds
                    val dates = library.group!!.takes.filter { row -> row.id in selected }.map { row -> row.recordedAtMs }
                    assertEquals(setOf(earlier, later + 1000), dates.toSet())
                    assertEquals(setOf(60f, 61f), library.traces.values.map { trace -> trace.single().midi }.toSet())
                    assertTrue(library.referencePoints.any { p -> p.midi != null && kotlin.math.abs(p.midi - 60) < .3f })
                    it.audio.playHistoryTake(selected.first())
                }
                await(screen) { it.state.phase == AudioPhase.REPLAY && it.state.progressSeconds > 0 }
                screen.onActivity { it.audio.resumeHistoryGroup() }
                await(screen) { !it.history.open && it.state.phase == AudioPhase.IDLE }
                screen.onActivity {
                    assertEquals(song.name, it.audio.state.song?.name)
                    assertEquals(3, it.audio.state.semitones)
                    assertTrue(it.audio.state.takes.isEmpty())
                    it.audio.playReference()
                }
                await(screen) { it.state.phase == AudioPhase.REFERENCE && it.state.progressSeconds > 0 }
            }
        } finally {
            song.delete()
            for (group in store.groups().filter { it.songName == song.name }) {
                group.takes.forEach { store.delete(group.id, it.id) }
            }
        }
    }

    private fun await(screen: ActivityScenario<MainActivity>, predicate: (AudioController) -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 10000
        var matches = false
        do {
            screen.onActivity { matches = predicate(it.audio) }
            if (matches) return
            SystemClock.sleep(25)
        } while (SystemClock.elapsedRealtime() < deadline)
        throw AssertionError("Timed out waiting for history state")
    }
}
