package dev.severnbli.ktone.nativeapp

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SongPracticeTest {
    @Test fun trimsSelectionToSongAndCaptureLimits() {
        assertEquals(SegmentBounds(0, 340), PhraseExercise.segment(340, 0, 5000))
        assertEquals(SegmentBounds(1000, 31000), PhraseExercise.segment(65000, 1000, 64000))
        assertEquals(SegmentBounds(64500, 65000), PhraseExercise.segment(65000, 65000, 70000))
        assertEquals(SegmentBounds(1420, 1920), PhraseExercise.segment(65000, 1420, 1390))
        assertEquals(SegmentBounds(0, 500), PhraseExercise.segment(65000, -200, -100))
        assertEquals(SegmentBounds(5300, 9777), PhraseExercise.segment(65000, 5300, 9777))
    }

    @Test fun takeCapturesExactlyTheSelectedDurationAtTheMicrophoneRate() {
        val take = TakeBuffer(44100, 731)
        val referenceFrames = 35088 // 731 ms at the file's 48 kHz
        val capturedFrames = (referenceFrames * 44100L + 24000) / 48000
        val block = ShortArray(44100 + capturedFrames.toInt() + 20) { (it % 10000).toShort() }
        take.append(block, block.size)
        assertTrue(take.complete)
        assertEquals(capturedFrames, take.samples.size.toLong())
        assertArrayEquals(block.copyOfRange(44100, 44100 + capturedFrames.toInt()), take.samples)
    }
}
