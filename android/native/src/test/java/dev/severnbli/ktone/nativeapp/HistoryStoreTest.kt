package dev.severnbli.ktone.nativeapp

import java.io.File
import java.io.RandomAccessFile
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class HistoryStoreTest {
    @get:Rule val temp = TemporaryFolder()
    private val base get() = File(temp.root, "archive")
    private val reference = HistoryReference(null, 0, PhraseExercise.DURATION_MS, -3, null, emptyList())
    private val points = listOf(PitchPoint(0.1f, null), PitchPoint(0.5f, 62.05f, null), PitchPoint(0.53f, 61.95f, 62.01f))
    private val performance = HistoryPerformance(SongClip(ShortArray(44100 * 32 / 10) { it.toShort() }, 44100), points)

    @Test fun reopenOrdersDaysAndKeepsRecordedAudioAndGapsUnchanged() {
        val first = HistoryTakeInfo(UUID.randomUUID().toString(), 1_700_000_000_000L)
        val nextDay = HistoryTakeInfo(UUID.randomUUID().toString(), first.recordedAtMs + 86_400_000L)
        val store = HistoryStore(base)
        val id = store.save(reference, first, performance)
        assertEquals(id, store.save(reference, nextDay, performance))
        assertEquals(id, store.save(reference, first, performance))

        val reopened = HistoryStore(base)
        val group = reopened.groups().single()
        assertEquals(listOf(nextDay, first), group.takes)
        assertEquals(reference, reopened.reference(group.id))
        val actual = reopened.performance(group.id, first.id)
        assertEquals(points, actual.points)
        assertEquals(44100, actual.audio.sampleRate)
        assertArrayEquals(performance.audio.samples, actual.audio.samples)
        reopened.delete(id, first.id)
        reopened.delete(id, first.id)
        assertEquals(listOf(nextDay), store.groups().single().takes)
        reopened.delete(id, nextDay.id)
        assertTrue(store.groups().isEmpty())
        assertFalse(File(base, id).exists())
    }

    @Test fun failedWriteLeavesNoEntryAndCanBeRetried() {
        val store = HistoryStore(base)
        val take = HistoryTakeInfo(UUID.randomUUID().toString(), 12)
        val invalid = performance.copy(audio = SongClip(ShortArray(0), 16000))
        assertTrue(runCatching { store.save(reference, take, invalid) }.isFailure)
        assertTrue(store.groups().isEmpty())
        val key = store.save(reference, take, performance)
        val second = HistoryTakeInfo(UUID.randomUUID().toString(), 20)
        assertTrue(runCatching { store.save(reference, second, invalid) }.isFailure)
        assertEquals(listOf(take), HistoryStore(base).groups().single().takes)
        store.save(reference, second, performance)
        assertEquals(2, store.groups().single().takes.size)
        assertArrayEquals(performance.audio.samples, store.performance(key, take.id).audio.samples)
    }

    @Test fun malformedGroupIsIsolatedAndNeverRemoved() {
        val store = HistoryStore(base)
        val take = HistoryTakeInfo(UUID.randomUUID().toString(), 50)
        val good = store.save(reference, take, performance)
        val bad = store.save(reference.copy(semitones = 3), take.copy(id = UUID.randomUUID().toString()), performance)
        val file = File(File(base, bad), "reference")
        val original = file.readBytes()
        fun checkInvalid(write: RandomAccessFile.() -> Unit) {
            file.writeBytes(original)
            RandomAccessFile(file, "rw").use(write)
            assertEquals(listOf(good), store.groups().map { it.id })
            assertTrue(runCatching { store.reference(bad) }.isFailure)
            assertTrue(file.exists())
        }
        checkInvalid { seek(5); writeLong(Long.MAX_VALUE) }
        checkInvalid { seek(13); writeLong(Long.MAX_VALUE) }
        checkInvalid { seek(21); writeInt(255) }
        checkInvalid { setLength(1) }
        file.delete()
        assertEquals(listOf(good), store.groups().map { it.id })
        assertArrayEquals(performance.audio.samples, store.performance(good, take.id).audio.samples)
    }

    @Test fun savingIntoACorruptGroupFailsWithoutHidingAnotherTake() {
        val store = HistoryStore(base)
        val first = HistoryTakeInfo(UUID.randomUUID().toString(), 10)
        val second = HistoryTakeInfo(UUID.randomUUID().toString(), 20)
        val group = File(base, store.save(reference, first, performance))
        val ref = group.resolve("reference")
        val original = ref.readBytes()
        ref.writeBytes(original.copyOf(3))
        assertTrue(runCatching { store.save(reference, second, performance) }.isFailure)
        assertTrue(runCatching { store.save(reference, first, performance) }.isFailure)
        assertEquals(1, group.listFiles()!!.count { it.name.endsWith(".take") })
        assertArrayEquals(original.copyOf(3), ref.readBytes())
        ref.writeBytes(original)
        store.save(reference, second, performance)
        assertEquals(listOf(second, first), store.groups().single().takes)
    }

    @Test fun legacyAudioAndContourRemainAccessibleWithoutInventingStableCenters() {
        val take = HistoryTakeInfo(UUID.randomUUID().toString(), 50)
        val store = HistoryStore(base)
        val id = store.save(reference, take, performance)
        val group = File(base, id)
        RandomAccessFile(File(group, "reference"), "rw").use { it.writeInt(0x4b485201) }
        File(group, "${take.recordedAtMs}.${take.id}.take").outputStream().buffered().let { java.io.DataOutputStream(it) }.use { out ->
            out.writeInt(0x4b485401)
            out.writeInt(44100)
            out.writeInt(performance.audio.samples.size)
            performance.audio.samples.forEach { out.writeShort(it.toInt()) }
            out.writeInt(points.size)
            points.forEach { out.writeFloat(it.seconds); out.writeFloat(it.midi ?: Float.NaN) }
        }
        assertEquals(listOf(id), store.groups().map { it.id })
        val restored = store.performance(id, take.id)
        assertArrayEquals(performance.audio.samples, restored.audio.samples)
        assertEquals(points.map { it.copy(centerMidi = null) }, restored.points)
    }

    @Test fun corruptedContourCannotReachTheHistoryGraph() {
        val store = HistoryStore(base)
        val take = HistoryTakeInfo(UUID.randomUUID().toString(), 50)
        val id = store.save(reference, take, performance)
        val file = File(File(base, id), "${take.recordedAtMs}.${take.id}.take")
        val original = file.readBytes()
        val firstPoint = 16L + performance.audio.samples.size * 2
        for ((offset, value) in listOf(0L to Float.NaN, 0L to 32f, 4L to Float.POSITIVE_INFINITY)) {
            file.writeBytes(original)
            RandomAccessFile(file, "rw").use { it.seek(firstPoint + offset); it.writeFloat(value) }
            assertTrue(runCatching { store.performance(id, take.id) }.isFailure)
        }
    }

    @Test fun separateWritersPublishACompleteFirstGroup() {
        val pool = Executors.newFixedThreadPool(3)
        try {
            val tasks = (1..6).map {
                Callable {
                    HistoryStore(base).save(reference, HistoryTakeInfo(UUID.randomUUID().toString(), it.toLong()), performance)
                }
            }
            val ids = pool.invokeAll(tasks).map { it.get() }.toSet()
            assertEquals(1, ids.size)
            assertEquals(6, HistoryStore(base).groups().single().takes.size)
        } finally {
            pool.shutdownNow()
        }
    }
}
