package dev.severnbli.ktone.nativeapp

import android.content.Context
import android.net.Uri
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

enum class AudioPhase { IDLE, TUNER, LOADING, REFERENCE, LEAD_IN, RECORDING, ANALYZING, REPLAY }
enum class AudioFailure { PERMISSION, INPUT, OUTPUT, SONG }

data class AudioUiState(
    val phase: AudioPhase = AudioPhase.IDLE,
    val reading: PitchReading? = null,
    val trace: List<PitchPoint> = emptyList(),
    val takes: List<PracticeTake> = emptyList(),
    val progressSeconds: Float = 0f,
    val playingTake: Int? = null,
    val error: AudioFailure? = null,
    val song: SongInfo? = null,
    val startMs: Long = 0,
    val endMs: Long = PhraseExercise.DURATION_MS,
    val referencePoints: List<PitchPoint> = emptyList(),
    val isLooping: Boolean = false,
) {
    val durationSeconds: Float get() = (endMs - startMs) / 1000f
}

/** All public actions and observable state belong to the main thread. */
class AudioController : ViewModel() {
    private val main = Handler(Looper.getMainLooper())
    private val jobs = AudioJobs({ action -> main.post { action() } })
    private val recordings = mutableMapOf<Int, TakeBuffer>()
    private var songClip: SongClip? = null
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

    fun importSong(context: Context, uri: Uri) {
        if (state.song?.uri == uri) {
            stop()
            return
        }
        val app = context.applicationContext
        begin(AudioPhase.LOADING, AudioFailure.SONG) { job ->
            val song = SongDecoder.inspect(app, uri)
            val bounds = PhraseExercise.segment(song.durationMs, 0, PhraseExercise.DEFAULT_SEGMENT_MS)
            loadSegment(job, app, song, bounds)
        }
    }

    fun selectSegment(context: Context, startMs: Long, endMs: Long) {
        val song = state.song ?: return
        val bounds = PhraseExercise.segment(song.durationMs, startMs, endMs)
        if (bounds.startMs == state.startMs && bounds.endMs == state.endMs) {
            stop()
            return
        }
        val app = context.applicationContext
        begin(AudioPhase.LOADING, AudioFailure.SONG) { job -> loadSegment(job, app, song, bounds) }
    }

    private fun loadSegment(job: AudioJobs.Job, context: Context, song: SongInfo, bounds: SegmentBounds) {
        if (!job.active()) return
        val clip = SongDecoder.decode(context, song, bounds.startMs, bounds.endMs, job::active)
        val points = analyze(job, clip.samples, clip.sampleRate)
        // Swap audio and curves together. A cancelled or unreadable file preserves the last exercise.
        job.publish {
            songClip = clip
            recordings.clear()
            state = state.copy(song = song, startMs = bounds.startMs, endMs = bounds.endMs,
                referencePoints = points, takes = emptyList())
        }
    }

    fun useBuiltIn() {
        if (state.song == null) stop() else clearPractice()
    }

    fun playReference(loop: Boolean = false) {
        val clip = songClip
        begin(AudioPhase.REFERENCE, AudioFailure.OUTPUT, loop = loop) { job ->
            val rate = clip?.sampleRate ?: 48000
            playback(job, clip?.samples ?: PhraseExercise.reference(rate), rate, loop)
        }
    }

    fun recordTake() {
        val durationMs = state.endMs - state.startMs
        begin(AudioPhase.LEAD_IN, AudioFailure.INPUT) { job -> recordTake(job, durationMs) }
    }

    private fun recordTake(job: AudioJobs.Job, durationMs: Long) {
        lateinit var buffer: TakeBuffer
        var nextUpdate = 0f
        AndroidAudio.record(job::active, { rate -> buffer = TakeBuffer(rate, durationMs) }, { pcm, count ->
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
        if (!job.active()) return
        job.publish { state = state.copy(phase = AudioPhase.ANALYZING) }
        val points = analyze(job, buffer.samples, buffer.sampleRate)
        job.publish { saveTake(buffer, points) }
    }

    private fun analyze(job: AudioJobs.Job, samples: ShortArray, sampleRate: Int): List<PitchPoint> {
        val points = ArrayList<PitchPoint>(samples.size / PitchWindows.HOP)
        if (!job.active()) return points
        RustPitch(sampleRate).use { pitch ->
            val windows = PitchWindows(sampleRate, pitch::process) { time, values ->
                points.add(PitchPoint(time, values?.get(1)))
            }
            var offset = 0
            while (offset < samples.size && job.active()) {
                val count = min(PitchWindows.HOP, samples.size - offset)
                windows.push(samples, count, offset)
                offset += count
            }
        }
        return points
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

    private fun playback(job: AudioJobs.Job, samples: ShortArray, rate: Int, loop: Boolean = false) {
        AndroidAudio.play(samples, rate, loop, job::active) { seconds ->
            job.publish { state = state.copy(progressSeconds = seconds) }
        }
    }

    private fun begin(
        phase: AudioPhase,
        failure: AudioFailure,
        take: Int? = null,
        loop: Boolean = false,
        work: (AudioJobs.Job) -> Unit,
    ) {
        if (jobs.closed) return
        state = idleState().copy(phase = phase, playingTake = take, isLooping = loop)
        jobs.run { job ->
            val error = try {
                work(job)
                null
            } catch (_: SecurityException) {
                if (failure == AudioFailure.INPUT) AudioFailure.PERMISSION else failure
            } catch (_: Exception) {
                failure
            }
            job.publish { state = idleState().copy(error = error) }
        }
    }

    private fun idleState() = state.copy(phase = AudioPhase.IDLE, playingTake = null, progressSeconds = 0f,
        reading = null, trace = emptyList(), error = null, isLooping = false)

    fun stop() {
        jobs.cancel()
        state = idleState()
    }

    fun clearPractice() {
        jobs.cancel()
        songClip = null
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
