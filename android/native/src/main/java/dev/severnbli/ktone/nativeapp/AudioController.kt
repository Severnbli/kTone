package dev.severnbli.ktone.nativeapp

import android.app.Application
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import java.io.File
import java.util.UUID
import java.util.ArrayDeque
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.min
import kotlin.math.roundToInt

enum class AudioPhase { IDLE, TUNER, LOADING, REFERENCE, LEAD_IN, RECORDING, ANALYZING, REPLAY }
enum class AudioFailure { PERMISSION, INPUT, OUTPUT, SONG, TRANSPOSE }

data class AudioUiState(
    val phase: AudioPhase = AudioPhase.IDLE,
    val reading: PitchReading? = null,
    val trace: List<PitchPoint> = emptyList(),
    val takes: List<PracticeTake> = emptyList(),
    val progressSeconds: Float = 0f,
    val playingTake: Int? = null,
    val playingHistoryId: String? = null,
    val error: AudioFailure? = null,
    val song: SongInfo? = null,
    val waveform: FloatArray? = null,
    val waveformFailed: Boolean = false,
    val startMs: Long = 0,
    val endMs: Long = PhraseExercise.DURATION_MS,
    val pendingStartMs: Long? = null,
    val pendingEndMs: Long? = null,
    val referencePoints: List<PitchPoint> = emptyList(),
    val semitones: Int = 0,
    val pendingSemitones: Int? = null,
    val isLooping: Boolean = false,
) {
    val durationSeconds: Float get() = (endMs - startMs) / 1000f
}

/** All public actions and observable state belong to the main thread. */
class AudioController(application: Application) : AndroidViewModel(application) {
    private data class OriginalFragment(
        val song: SongInfo,
        val bounds: SegmentBounds,
        val audio: SongClip,
        val pitch: List<PitchPoint>,
    )

    private val main = Handler(Looper.getMainLooper())
    private val jobs = AudioJobs({ action -> main.post { action() } })
    private val waveformJobs = AudioJobs({ action -> main.post { action() } })
    private var waveformActive = true
    private var pendingWaveform: SongInfo? = null
    private var archivedSourceToCheck: OriginalFragment? = null
    private val archive = PracticeHistory(main) { HistoryStore(File(application.noBackupFilesDir, "practice-history")) }
    val history: HistoryUiState get() = archive.state
    private val recordings = mutableMapOf<Int, TakeBuffer>()
    private var originalFragment: OriginalFragment? = null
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
                        trace.addLast(PitchPoint.fromDetector(time, values))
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
        // A saved exercise may need its full source again after the temporary picker grant expires.
        if (uri.scheme == ContentResolver.SCHEME_CONTENT) {
            try {
                context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            } catch (_: SecurityException) {
                // Some providers grant access only for this session.
            }
        }
        val app = context.applicationContext
        val previous = originalFragment?.takeIf { it.song.uri == uri }
        begin(AudioPhase.LOADING, AudioFailure.SONG) { job ->
            val song = SongDecoder.inspect(app, uri)
            if (previous != null && matchesSource(app, previous, song, job)) {
                job.publish {
                    resetWaveform()
                    requestWaveform()
                }
                return@begin
            }
            val bounds = PhraseExercise.segment(song.durationMs, 0, PhraseExercise.DEFAULT_SEGMENT_MS)
            loadSegment(job, app, song, bounds, 0, onReady = { resetWaveform() })
        }
    }

    fun selectSegment(context: Context, startMs: Long, endMs: Long) =
        changeSegment(context, startMs, endMs, loop = false)

    fun loopSegment(context: Context, startMs: Long, endMs: Long) {
        if (history.open || state.phase !in listOf(AudioPhase.IDLE, AudioPhase.REFERENCE, AudioPhase.REPLAY) &&
            state.pendingStartMs == null) return
        changeSegment(context, startMs, endMs, loop = true)
    }

    private fun changeSegment(context: Context, startMs: Long, endMs: Long, loop: Boolean) {
        val song = state.song ?: return
        val bounds = PhraseExercise.segment(song.durationMs, startMs, endMs)
        if (bounds.startMs == state.startMs && bounds.endMs == state.endMs) {
            if (loop) playReference(loop = true) else stop()
            return
        }
        val app = context.applicationContext
        val semitones = state.semitones
        val archived = archivedSourceToCheck
        begin(AudioPhase.LOADING, AudioFailure.SONG, loop = loop, pendingSegment = bounds.takeIf { loop }) { job ->
            if (archived != null) check(matchesSource(app, archived, SongDecoder.inspect(app, song.uri), job))
            loadSegment(job, app, song, bounds, semitones, loop)
        }
    }

    private fun loadSegment(job: AudioJobs.Job, context: Context, song: SongInfo, bounds: SegmentBounds,
        semitones: Int, loop: Boolean = false, onReady: () -> Unit = {}) {
        if (!job.active()) return
        val clip = SongDecoder.decode(context, song, bounds.startMs, bounds.endMs, job::active)
        val points = analyze(job, clip.samples, clip.sampleRate)
        renderReference(job, OriginalFragment(song, bounds, clip, points), semitones, resumeLoop = loop, onReady = onReady)
    }

    private fun matchesSource(context: Context, saved: OriginalFragment, actual: SongInfo, job: AudioJobs.Job): Boolean {
        if (actual.durationMs != saved.song.durationMs) return false
        val clip = SongDecoder.decode(context, actual, saved.bounds.startMs, saved.bounds.endMs, job::active)
        return clip.sampleRate == saved.audio.sampleRate && clip.samples.contentEquals(saved.audio.samples)
    }

    fun setWaveformActive(active: Boolean) {
        waveformActive = active
        if (active) requestWaveform() else cancelWaveform()
    }

    private fun cancelWaveform() {
        waveformJobs.cancel()
        pendingWaveform = null
    }

    private fun resetWaveform(verifySource: OriginalFragment? = null) {
        cancelWaveform()
        archivedSourceToCheck = verifySource
        state = state.copy(waveform = null, waveformFailed = false)
    }

    private fun requestWaveform() {
        val song = state.song ?: return
        if (!waveformActive || state.waveform != null || state.waveformFailed || pendingWaveform == song) return
        pendingWaveform = song
        val archived = archivedSourceToCheck
        waveformJobs.run { job ->
            val peaks = try {
                val app = getApplication<Application>()
                if (archived != null) check(matchesSource(app, archived, SongDecoder.inspect(app, song.uri), job))
                SongDecoder.waveform(app, song, job::active)
            } catch (_: Exception) {
                null
            }
            job.publish {
                pendingWaveform = null
                if (peaks != null) archivedSourceToCheck = null
                state = state.copy(waveform = peaks, waveformFailed = peaks == null)
            }
        }
    }

    fun setTranspose(semitones: Int) {
        val pending = state.pendingSemitones
        if (state.phase != AudioPhase.IDLE && state.phase != AudioPhase.REFERENCE && pending == null) return
        val target = semitones.coerceIn(-PhraseExercise.MAX_TRANSPOSE, PhraseExercise.MAX_TRANSPOSE)
        if (target == (pending ?: state.semitones)) return
        val resumeLoop = state.isLooping
        if (target == state.semitones) {
            // Returning to the committed key before the render finishes keeps its recordings.
            stop()
            if (resumeLoop) playReference(loop = true)
            return
        }
        val source = originalFragment
        begin(AudioPhase.LOADING, AudioFailure.TRANSPOSE, loop = resumeLoop, pendingSemitones = target) { job ->
            renderReference(job, source, target, resumeLoop)
        }
    }

    private fun renderReference(
        job: AudioJobs.Job, source: OriginalFragment?, semitones: Int, resumeLoop: Boolean,
        onReady: () -> Unit = {},
    ) {
        if (!job.active()) return
        val original = source?.audio
        val clip = if (original == null || semitones == 0) original else {
            val samples = FragmentTransposer.transpose(original.samples, original.sampleRate, semitones, job::active)
            SongClip(samples, original.sampleRate)
        }
        val contour = source?.pitch.orEmpty()
        val shifted = if (semitones == 0) contour else contour.map { it.transposed(semitones) }
        // Commit the playable samples, target and attempts in the same main-thread callback.
        job.publish {
            originalFragment = source
            songClip = clip
            recordings.clear()
            state = idleState().copy(song = source?.song, startMs = source?.bounds?.startMs ?: 0L,
                endMs = source?.bounds?.endMs ?: PhraseExercise.DURATION_MS, referencePoints = shifted,
                semitones = semitones, takes = emptyList())
            onReady()
            requestWaveform()
            if (resumeLoop) playReference(loop = true)
        }
    }

    fun useBuiltIn() {
        if (state.song == null) stop() else clearPractice()
    }

    fun playReference(loop: Boolean = false) {
        val clip = songClip
        val semitones = state.semitones
        begin(AudioPhase.REFERENCE, AudioFailure.OUTPUT, loop = loop) { job ->
            val rate = clip?.sampleRate ?: 48000
            playback(job, clip?.samples ?: PhraseExercise.reference(rate, semitones), rate, loop)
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
        val recordedAtMs = System.currentTimeMillis()
        job.publish { state = state.copy(phase = AudioPhase.ANALYZING) }
        val points = analyze(job, buffer.samples, buffer.sampleRate)
        job.publish { saveTake(buffer, points, recordedAtMs) }
    }

    private fun analyze(job: AudioJobs.Job, samples: ShortArray, sampleRate: Int): List<PitchPoint> {
        val points = ArrayList<PitchPoint>(samples.size / PitchWindows.HOP)
        if (!job.active()) return points
        RustPitch(sampleRate).use { pitch ->
            val windows = PitchWindows(sampleRate, pitch::process) { time, values ->
                points.add(PitchPoint.fromDetector(time, values))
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

    internal fun saveTake(buffer: TakeBuffer, points: List<PitchPoint>, recordedAtMs: Long = System.currentTimeMillis()) {
        val number = (state.takes.lastOrNull()?.number ?: 0) + 1
        val take = PracticeTake(number, points, UUID.randomUUID().toString(), recordedAtMs)
        val takes = (state.takes + take).takeLast(2)
        recordings[number] = buffer
        recordings.keys.retainAll(takes.map { it.number }.toSet())
        state = state.copy(takes = takes)
    }

    private fun currentReference() = HistoryReference(
        state.song, state.startMs, state.endMs, state.semitones, originalFragment?.audio, originalFragment?.pitch.orEmpty(),
    )

    fun persistTake(number: Int) {
        val take = state.takes.find { it.number == number } ?: return
        if (take.saveStatus == TakeSaveStatus.SAVED || take.saveStatus == TakeSaveStatus.SAVING) return
        val buffer = recordings[number] ?: return
        val performance = HistoryPerformance(SongClip(buffer.samples, buffer.sampleRate), take.points)
        setSaveStatus(take.id, TakeSaveStatus.SAVING)
        archive.save(currentReference(), HistoryTakeInfo(take.id, take.recordedAtMs), performance) { saved ->
            setSaveStatus(take.id, if (saved) TakeSaveStatus.SAVED else TakeSaveStatus.FAILED)
        }
    }

    private fun setSaveStatus(id: String, status: TakeSaveStatus) {
        state = state.copy(takes = state.takes.map { if (it.id == id) it.copy(saveStatus = status) else it })
    }

    fun openHistory() { stop(); archive.show() }
    fun closeHistory() { stop(); archive.close() }
    fun openHistoryGroup(id: String) { stop(); archive.show(id) }
    fun historyBack() { if (history.groupId == null) closeHistory() else openHistory() }
    fun refreshHistory() { stop(); archive.show(history.groupId) }
    fun toggleHistoryTake(id: String) { stop(); archive.toggle(id) }
    fun deleteHistoryTake(id: String) {
        stop()
        archive.delete(id) { setSaveStatus(id, TakeSaveStatus.UNSAVED) }
    }

    fun playHistoryTake(id: String) {
        val group = history.group ?: return
        if (history.loading || group.takes.none { it.id == id }) return
        if (state.playingHistoryId == id) { stop(); return }
        val cached = archive.selectedAudio(id)
        archive.error(null)
        begin(AudioPhase.REPLAY, AudioFailure.OUTPUT, historyId = id, onError = { archive.error(HistoryError.PLAY) }) { job ->
            val clip = cached ?: archive.store.performance(group.id, id).audio
            playback(job, clip.samples, clip.sampleRate)
        }
    }

    fun resumeHistoryGroup() {
        if (history.loading) return
        val ref = archive.reference ?: return
        val current = currentReference()
        archive.error(null)
        begin(AudioPhase.LOADING, AudioFailure.SONG, onError = { archive.error(HistoryError.RESUME) }) { job ->
            val same = current.song == ref.song && current.startMs == ref.startMs && current.endMs == ref.endMs &&
                current.semitones == ref.semitones && current.originalClip?.sampleRate == ref.originalClip?.sampleRate &&
                current.originalClip?.samples.contentEquals(ref.originalClip?.samples)
            if (same) {
                job.publish {
                    resetWaveform(originalFragment)
                    requestWaveform()
                    archive.close()
                }
            } else {
                val source = ref.song?.let {
                    OriginalFragment(it, SegmentBounds(ref.startMs, ref.endMs), requireNotNull(ref.originalClip), ref.originalPoints)
                }
                renderReference(job, source, ref.semitones, resumeLoop = false) {
                    resetWaveform(source)
                    archive.close()
                }
            }
        }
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
        pendingSemitones: Int? = null,
        pendingSegment: SegmentBounds? = null,
        historyId: String? = null,
        onError: (() -> Unit)? = null,
        work: (AudioJobs.Job) -> Unit,
    ) {
        if (jobs.closed) return
        state = idleState().copy(phase = phase, playingTake = take, playingHistoryId = historyId, isLooping = loop,
            pendingSemitones = pendingSemitones, pendingStartMs = pendingSegment?.startMs, pendingEndMs = pendingSegment?.endMs)
        jobs.run { job ->
            val error = try {
                work(job)
                null
            } catch (_: SecurityException) {
                if (failure == AudioFailure.INPUT) AudioFailure.PERMISSION else failure
            } catch (_: Exception) {
                failure
            }
            job.publish {
                if (error != null) onError?.invoke()
                state = idleState().copy(error = if (onError == null) error else null)
            }
        }
    }

    private fun idleState() = state.copy(phase = AudioPhase.IDLE, playingTake = null, playingHistoryId = null, progressSeconds = 0f,
        reading = null, trace = emptyList(), error = null, isLooping = false, pendingSemitones = null,
        pendingStartMs = null, pendingEndMs = null)

    fun stop() {
        jobs.cancel()
        state = idleState()
    }

    fun clearPractice() {
        jobs.cancel()
        cancelWaveform()
        archivedSourceToCheck = null
        archive.close()
        originalFragment = null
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
        waveformJobs.close()
        archive.dispose()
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
