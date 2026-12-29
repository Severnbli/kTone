package dev.severnbli.ktone.nativeapp

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class WaveformSelectionTest {
    private val original = SegmentBounds(10_000, 20_000)

    @Test fun forwardAndBackwardGesturesAnchorWhereTheyStarted() {
        assertEquals(SegmentBounds(12_000, 15_000), waveSelection(WaveGrip.NEW, original, 15_000, 12_000, 120_000))
        assertEquals(SegmentBounds(40_000, 70_000), waveSelection(WaveGrip.NEW, original, 70_000, 1_000, 120_000))
        assertEquals(SegmentBounds(70_000, 100_000), waveSelection(WaveGrip.NEW, original, 70_000, 120_000, 120_000))
        assertEquals(SegmentBounds(119_500, 120_000), waveSelection(WaveGrip.NEW, original, 119_999, 120_000, 120_000))
        assertEquals(SegmentBounds(0, 320), waveSelection(WaveGrip.NEW, SegmentBounds(0, 320), 316, 318, 320))
    }

    @Test fun trimmingOneEdgeKeepsTheOtherFixed() {
        assertEquals(SegmentBounds(19_500, 20_000), waveSelection(WaveGrip.START, original, 10_000, 28_000, 120_000))
        assertEquals(SegmentBounds(10_000, 40_000), waveSelection(WaveGrip.END, original, 20_000, 100_000, 120_000))
        assertEquals(WaveGrip.START, chooseWaveGrip(20f, .1f, 18f, 21f, 12f))
        assertEquals(WaveGrip.END, chooseWaveGrip(20f, .9f, 18f, 21f, 12f))
        assertEquals(WaveGrip.NEW, chooseWaveGrip(40f, .5f, 18f, 21f, 12f))
    }

    @Test fun zoomSupportsShortClipsAtBothEndsOfLongSongs() {
        val front = waveDetail(SegmentBounds(0, 700), 3_600_000)
        val tail = waveDetail(SegmentBounds(3_599_500, 3_600_000), 3_600_000)
        assertEquals(SegmentBounds(0, 2000), front)
        assertEquals(SegmentBounds(3_598_000, 3_600_000), tail)
        assertEquals(3_599_200L, tail.timeAt(.6))
        assertEquals(.6, tail.fractionAt(3_599_200), .00001)
    }

    @Test fun compressingAndZoomingPreservesBriefPeaksAndSilence() {
        val peaks = floatArrayOf(0f, 0f, 0f, .9f, .2f, 0f, 0f, 0f)
        assertArrayEquals(floatArrayOf(.9f, .2f), waveBars(peaks, SegmentBounds(0, 8000), 8000, 2), 0f)
        assertArrayEquals(floatArrayOf(0f, .9f, .2f, 0f), waveBars(peaks, SegmentBounds(2000, 6000), 8000, 4), 0f)
    }
}
