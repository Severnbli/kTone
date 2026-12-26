package dev.severnbli.ktone.nativeapp

import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import java.util.ArrayDeque
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.min
import kotlin.math.roundToInt

enum class AudioPhase { IDLE, TUNER, REFERENCE, LEAD_IN, RECORDING, ANALYZING, REPLAY }
enum class AudioFailure { PERMISSION, INPUT, OUTPUT }

data class AudioUiState(
    val phase: AudioPhase = AudioPhase.IDLE,
    val reading: PitchReading? = null,
    val trace: List<PitchPoint> = emptyList(),
    val takes: List<PracticeTake> = emptyList(),
    val progressSeconds: Float = 0f,
    val playingTake: Int? = null,
    val error: AudioFailure? = null,
)

/** All public actions and observable state belong to the main thread. */
class AudioController : ViewModel() {
    private val main = Handler(Looper.getMainLooper())
    private val jobs = AudioJobs({ action -> main.post { action() } })
    private val recordings = mutableMapOf<Int, TakeBuffer>()
    var state by mutableStateOf(AudioUiState())
        private set

    fun startTuner() = begin(AudioPhase.TUNER, AudioFailure.INPUT) { job ->
        var analyzer: RustPitch? = null
        lateinit var windows: PitchWindows
        val trace = ArrayDeque<PitchPoint>()
        var nextUpdate = 0f
        try {
            AndroidAudio.record(job::active, { rate ->
                val pitch = RustPitch(rate)
                analyzer = pitch
                windows = PitchWindows(rate, pitch::process) { time, values ->
                    if (time >= nextUpdate) {
                        nextUpdate = time + 0.04f
                        val reading = values?.let { PitchReading(it[0], it[1], it[2].roundToInt(), it[3], it[4] != 0f) }
                        trace.addLast(PitchPoint(time, reading?.midi))
                        while (trace.first.seconds < time - 6f) trace.removeFirst()
                        val snapshot = trace.toList()
                        job.publish {
                            state = state.copy(reading = reading, trace = snapshot, progressSeconds = time)
                        }
                    }
                }
            }, { pcm, count ->
                windows.push(pcm, count)
                true
            })
        } finally {
            analyzer?.close()
        }
    }

    fun playReference() = begin(AudioPhase.REFERENCE, AudioFailure.OUTPUT) { job ->
        val rate = 48000
        playback(job, PhraseExercise.reference(rate), rate)
    }

    fun recordTake() = begin(AudioPhase.LEAD_IN, AudioFailure.INPUT) { job ->
        lateinit var buffer: TakeBuffer
        var nextUpdate = 0f
        AndroidAudio.record(job::active, { rate -> buffer = TakeBuffer(rate) }, { pcm, count ->
            val wasPreparing = buffer.preparing
            buffer.append(pcm, count)
            val seconds = buffer.seconds
            if (seconds >= nextUpdate || wasPreparing != buffer.preparing || buffer.complete) {
                val phase = if (buffer.preparing) AudioPhase.LEAD_IN else AudioPhase.RECORDING
                nextUpdate = seconds + 0.05f
                job.publish { state = state.copy(phase = phase, progressSeconds = seconds) }
            }
            !buffer.complete
        })
        if (!job.active()) return@begin
        job.publish { state = state.copy(phase = AudioPhase.ANALYZING) }
        val points = ArrayList<PitchPoint>(buffer.samples.size / PitchWindows.HOP)
        RustPitch(buffer.sampleRate).use { pitch ->
            val windows = PitchWindows(buffer.sampleRate, pitch::process) { time, values ->
                points.add(PitchPoint(time, values?.get(1)))
            }
            var offset = 0
            while (offset < buffer.samples.size && job.active()) {
                val count = min(PitchWindows.HOP, buffer.samples.size - offset)
                windows.push(buffer.samples, count, offset)
                offset += count
            }
        }
        job.publish { saveTake(buffer, points) }
    }

    internal fun saveTake(buffer: TakeBuffer, points: List<PitchPoint>) {
        val number = (state.takes.lastOrNull()?.number ?: 0) + 1
        val takes = (state.takes + PracticeTake(number, points)).takeLast(2)
        recordings[number] = buffer
        recordings.keys.retainAll(takes.map { it.number }.toSet())
        state = state.copy(takes = takes)
    }

    fun playTake(number: Int) {
        val buffer = recordings[number] ?: return
        begin(AudioPhase.REPLAY, AudioFailure.OUTPUT, number) { job ->
            playback(job, buffer.samples, buffer.sampleRate)
        }
    }

    private fun playback(job: AudioJobs.Job, samples: ShortArray, rate: Int) {
        AndroidAudio.play(samples, rate, job::active) { seconds ->
            job.publish { state = state.copy(progressSeconds = seconds) }
        }
    }

    private fun begin(
        phase: AudioPhase,
        failure: AudioFailure,
        take: Int? = null,
        work: (AudioJobs.Job) -> Unit,
    ) {
        if (jobs.closed) return
        state = AudioUiState(phase = phase, takes = state.takes, playingTake = take)
        jobs.run { job ->
            val error = try {
                work(job)
                null
            } catch (_: SecurityException) {
                AudioFailure.PERMISSION
            } catch (_: Exception) {
                failure
            }
            job.publish { state = AudioUiState(takes = state.takes, error = error) }
        }
    }

    fun stop() {
        jobs.cancel()
        state = AudioUiState(takes = state.takes)
    }

    fun clearPractice() {
        stop()
        recordings.clear()
        state = AudioUiState()
    }

    fun permissionDenied() {
        stop()
        state = state.copy(error = AudioFailure.PERMISSION)
    }

    override fun onCleared() {
        clearPractice()
        jobs.close()
    }
}

/** Input and output never overlap. Late worker results cannot restore a cancelled session. */
internal class AudioJobs(
    private val postToMain: (() -> Unit) -> Unit,
    private val executor: ExecutorService = Executors.newSingleThreadExecutor(),
) : AutoCloseable {
    @Volatile private var generation = 0L
    var closed = false
        private set

    inner class Job(private val id: Long) {
        fun active() = id == generation
        fun publish(action: () -> Unit) {
            if (active()) postToMain { if (active()) action() }
        }
    }

    fun run(action: (Job) -> Unit) {
        if (closed) return
        val job = Job(++generation)
        executor.execute { if (job.active()) action(job) }
    }

    fun cancel() { generation++ }

    override fun close() {
        cancel()
        closed = true
        executor.shutdownNow()
    }
}
