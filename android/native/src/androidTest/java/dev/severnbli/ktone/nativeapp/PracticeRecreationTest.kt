package dev.severnbli.ktone.nativeapp

import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PracticeRecreationTest {
    @Test fun recreatedActivityRetainsBothTakesAndTheirReplayBuffers() {
        lateinit var firstActivity: MainActivity
        lateinit var controller: AudioController
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                firstActivity = activity
                controller = activity.audio
                for (midi in listOf(62f, 65f)) {
                    val take = TakeBuffer(16000)
                    val silentPcm = ShortArray(16000 + take.samples.size)
                    take.append(silentPcm, silentPcm.size)
                    controller.saveTake(take, listOf(PitchPoint(0.5f, midi)))
                }
                controller.playTake(2)
            }
            scenario.recreate()
            scenario.onActivity { activity ->
                assertNotSame(firstActivity, activity)
                assertSame(controller, activity.audio)
                assertEquals(AudioPhase.IDLE, controller.state.phase)
                assertEquals(listOf(62f, 65f), controller.state.takes.map { it.points.single().midi })
                for (take in controller.state.takes) {
                    controller.playTake(take.number)
                    assertEquals(AudioPhase.REPLAY, controller.state.phase)
                    assertEquals(take.number, controller.state.playingTake)
                    controller.stop()
                }
            }
        }
        assertTrue(controller.state.takes.isEmpty())
    }
}
