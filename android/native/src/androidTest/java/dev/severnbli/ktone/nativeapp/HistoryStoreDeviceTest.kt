package dev.severnbli.ktone.nativeapp

import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.util.UUID
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class HistoryStoreDeviceTest {
    @Test fun fullClipSurvivesRestartAndDifferentSourcesAndKeysStaySeparate() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val directory = File(context.cacheDir, "history-test-${UUID.randomUUID()}")
        val song = SongInfo(Uri.parse("content://local/files/001"), "voice.wav", 120_000)
        val rate = 48000
        val pcm = ShortArray(30 * rate) { (it * 17).toShort() }
        val clip = SongClip(pcm, rate)
        val points = listOf(PitchPoint(0.1f, null), PitchPoint(0.5f, 57f))
        val reference = HistoryReference(song, 10_000, 40_000, -4, clip, points)
        val performance = HistoryPerformance(clip, listOf(PitchPoint(0.5f, 53f)))
        fun take() = HistoryTakeInfo(UUID.randomUUID().toString(), System.currentTimeMillis())
        try {
            val store = HistoryStore(directory)
            val saved = take()
            val id = store.save(reference, saved, performance)
            val reopened = HistoryStore(directory)
            val loaded = reopened.reference(id)
            assertEquals(reference.song, loaded.song)
            assertEquals(points, loaded.originalPoints)
            assertArrayEquals(pcm, loaded.originalClip!!.samples)
            assertArrayEquals(pcm, reopened.performance(id, saved.id).audio.samples)
            // The display name can change without changing the learned passage.
            assertEquals(id, store.save(reference.copy(song = song.copy(name = "renamed.wav")), take(), performance))
            val otherSong = song.copy(uri = Uri.parse("content://local/files/002"))
            assertNotEquals(id, store.save(reference.copy(song = otherSong), take(), performance))
            assertNotEquals(id, store.save(reference.copy(semitones = 3), take(), performance))
            val otherBounds = reference.copy(startMs = 20_000, endMs = 50_000)
            assertNotEquals(id, store.save(otherBounds, take(), performance))
            // A provider can replace a track under an existing URI.
            val changedPcm = pcm.clone().also { it[0] = 42 }
            assertNotEquals(id, store.save(reference.copy(originalClip = SongClip(changedPcm, rate)), take(), performance))
            assertEquals(5, reopened.groups().size)
        } finally {
            directory.deleteRecursively()
        }
    }
}
