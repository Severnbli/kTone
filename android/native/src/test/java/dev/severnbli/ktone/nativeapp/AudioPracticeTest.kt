package dev.severnbli.ktone.nativeapp

import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.pow
import kotlin.math.roundToInt
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AudioPracticeTest {
    @Test fun vibratoKeepsItsDrawnPitchAndSeparatelyTracksTheReadyNoteCenter() {
        val values = floatArrayOf(445f, 69.73f, 69f, -12.5f, 0f)
        val onset = PitchPoint.fromDetector(.1f, values)
        assertEquals(PitchPoint(.1f, 69.73f, null), onset)
        values[4] = 1f
        val held = PitchPoint.fromDetector(.5f, values)
        assertEquals(PitchPoint(.5f, 69.73f, 68.875f), held)
        assertEquals(PitchPoint(.5f, 72.73f, 71.875f), held.transposed(3))
        assertEquals(PitchPoint(.1f, 64.73f, null), onset.transposed(-5))
        assertEquals(PitchPoint(1f, null, null), PitchPoint.fromDetector(1f, null).transposed(7))
    }

    @Test fun capturesOnlyThePhraseAcrossLeadInAndEndBoundaries() {
        val take = TakeBuffer(10)
        take.append(shortArrayOf(9, 9, 9), 3)
        assertTrue(take.preparing)
        assertEquals(0.3f, take.seconds, 0.0001f)
        val block = ShortArray(48) { it.toShort() }
        take.append(block, 12)
        assertFalse(take.preparing)
        assertEquals(0.5f, take.seconds, 0.0001f)
        block.fill(42)
        take.append(block, block.size)
        assertTrue(take.complete)
        assertEquals(3.2f, take.seconds, 0.0001f)
        assertArrayEquals(shortArrayOf(7, 8, 9, 10, 11) + ShortArray(27) { 42 }, take.samples)
    }

    @Test fun analyzesEveryOverlappingWindowAndKeepsUnvoicedTime() {
        val source = ShortArray(3600) { it.toShort() }
        val starts = mutableListOf<Int>()
        val points = mutableListOf<PitchPoint>()
        val windows = PitchWindows(16000, { frame, output ->
            starts.add(frame.first().toInt())
            assertEquals(frame.first() + 2047, frame.last().toInt())
            output[1] = 69f
            starts.size % 2 == 1
        }, { time, values ->
            points.add(PitchPoint(time, values?.get(1)))
        })
        windows.push(source, 1500)
        windows.push(source, 300, 1500)
        windows.push(source, 1800, 1800)
        assertEquals(listOf(0, 512, 1024, 1536), starts)
        assertEquals(listOf(69f, null, 69f, null), points.map { it.midi })
        assertEquals(1024f / 16000, points.first().seconds, 0.00001f)
        assertEquals(2560f / 16000, points.last().seconds, 0.00001f)
    }

    @Test fun referenceMatchesEveryDrawnNoteAndHasSilentEdges() {
        val rate = 44100
        assertEquals(listOf(62, 65, 64, 62), PhraseExercise.notes.map { it.midi })
        for (shift in listOf(-12, 0, 7)) {
            val pcm = PhraseExercise.reference(rate, shift)
            val notes = PhraseExercise.notesAt(shift)
            assertEquals(141120, pcm.size)
            for ((original, note) in PhraseExercise.notes.zip(notes)) {
                assertEquals(original.copy(midi = original.midi + shift), note)
                val start = (note.startSeconds * rate).roundToInt()
                val end = ((note.startSeconds + note.durationSeconds) * rate).roundToInt()
                assertEquals(0, pcm[start].toInt())
                assertEquals(0, pcm[end - 1].toInt())
                val crossings = (start + 1 until end).count { pcm[it] > 0 && pcm[it - 1] <= 0 }
                val expectedHz = 440 * 2.0.pow((note.midi - 69) / 12.0)
                assertTrue(abs(crossings / note.durationSeconds - expectedHz) < 1.3)
            }
        }
    }

    @Test fun switchingOperationsRejectsStaleCallbacksAndReleasesTheOldJobBeforeTheNext() {
        val ui = LinkedBlockingQueue<() -> Unit>()
        val executor = Executors.newSingleThreadExecutor()
        val jobs = AudioJobs({ action -> ui.add(action) }, executor)
        val started = CountDownLatch(1)
        val finish = CountDownLatch(1)
        val events = mutableListOf<String>()
        val delivered = mutableListOf<String>()
        try {
            jobs.run { job ->
                events.add("first opened")
                job.publish { delivered.add("queued before cancellation") }
                started.countDown()
                finish.await()
                job.publish { delivered.add("posted after cancellation") }
                events.add("first released")
            }
            assertTrue(started.await(5, TimeUnit.SECONDS))
            jobs.cancel()
            jobs.run { job ->
                events.add("second opened")
                job.publish { delivered.add("second") }
            }
            finish.countDown()
            executor.submit {}.get(5, TimeUnit.SECONDS)
            while (true) (ui.poll() ?: break).invoke()
            assertEquals(listOf("first opened", "first released", "second opened"), events)
            assertEquals(listOf("second"), delivered)
        } finally {
            finish.countDown()
            jobs.close()
        }
        jobs.run { throw AssertionError("Job started after close") }
        assertTrue(executor.isShutdown)
    }
}
