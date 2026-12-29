package dev.severnbli.ktone.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FragmentTimeTest {
    @Test fun readsSongClockAndSecondsWithoutLosingPrecision() {
        assertEquals(83_405L, parseTimestamp("1:23,405"))
        assertEquals(83_405L, parseTimestamp("83.405"))
        for (ms in listOf(0L, 90L, 405L, 65_000L, 3_651_024L)) {
            assertEquals(ms, parseTimestamp(timestamp(ms)))
        }
    }

    @Test fun incompleteInvalidOrOversizedTimestampsCannotBeApplied() {
        for (text in listOf("", "0:", "2:73", "4.z", "-0.5", "3.2222", "9223372036854775807:01")) {
            assertNull(text, parseTimestamp(text))
        }
    }
}
