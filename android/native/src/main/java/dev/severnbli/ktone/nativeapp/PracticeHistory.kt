package dev.severnbli.ktone.nativeapp

import android.os.Handler
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.Instant
import java.time.ZoneId
import java.util.concurrent.Executors

enum class HistoryError { READ, DELETE, RESUME, PLAY }

data class HistoryUiState(
    val open: Boolean = false,
    val groups: List<HistoryGroup> = emptyList(),
    val groupId: String? = null,
    val selectedIds: List<String> = emptyList(),
    val traces: Map<String, List<PitchPoint>> = emptyMap(),
    val referencePoints: List<PitchPoint> = emptyList(),
    val loading: Boolean = false,
    val error: HistoryError? = null,
) {
    val group: HistoryGroup? get() = groups.find { it.id == groupId }
}

/** Archive writes finish even when the user switches exercises or leaves the screen. */
internal class PracticeHistory(main: Handler, makeStore: () -> HistoryStore) {
    private companion object {
        // Preserve write/read order even if a new activity reopens the library immediately.
        val worker = Executors.newSingleThreadExecutor()
    }
    private val mainHandler = main
    val store by lazy(makeStore)
    var state by mutableStateOf(HistoryUiState())
        private set
    var reference: HistoryReference? = null
        private set
    private var selections = emptyMap<String, HistoryPerformance>()
    @Volatile private var revision = 0L
    private var disposed = false

    fun selectedAudio(id: String): SongClip? = selections[id]?.audio

    private fun <T> execute(action: () -> T, complete: (Result<T>) -> Unit) {
        if (disposed) return
        worker.execute {
            val result = try { Result.success(action()) } catch (e: Exception) { Result.failure(e) }
            mainHandler.post { if (!disposed) complete(result) }
        }
    }

    fun save(ref: HistoryReference, info: HistoryTakeInfo, take: HistoryPerformance, complete: (Boolean) -> Unit) {
        execute({ store.save(ref, info, take) }) { complete(it.isSuccess) }
    }

    fun show(groupId: String? = null, requested: List<String>? = null, groupsSnapshot: List<HistoryGroup>? = null) {
        val ticket = ++revision
        val sameGroup = groupId != null && state.groupId == groupId
        if (!sameGroup) {
            selections = emptyMap()
            reference = null
        }
        val oldReference = reference
        val oldSelections = selections
        state = if (sameGroup) state.copy(loading = true, error = null) else
            HistoryUiState(open = true, groups = state.groups, groupId = groupId, loading = true)
        execute({
            check(ticket == revision)
            val groups = groupsSnapshot ?: store.groups()
            val group = groups.find { it.id == groupId }
            val ref = group?.let { oldReference ?: store.reference(it.id) }
            val ids = if (group == null) emptyList() else
                requested?.filter { id -> group.takes.any { it.id == id } } ?: defaultPair(group.takes)
            val performances = ids.associateWith { id -> oldSelections[id] ?: store.performance(requireNotNull(groupId), id) }
            val semitones = ref?.semitones ?: 0
            val points = ref?.originalPoints.orEmpty()
            val target = if (semitones == 0) points else points.map { it.transposed(semitones) }
            val ui = HistoryUiState(open = true, groups = groups, groupId = group?.id, selectedIds = ids,
                traces = performances.mapValues { it.value.points }, referencePoints = target)
            Triple(ui, ref, performances)
        }) { result ->
            if (ticket != revision) return@execute
            result.onSuccess { (ui, ref, performances) ->
                reference = ref
                selections = performances
                state = ui
            }.onFailure { state = state.copy(loading = false, error = HistoryError.READ) }
        }
    }

    fun toggle(id: String) {
        val group = state.group ?: return
        if (state.loading || group.takes.none { it.id == id }) return
        val ids = state.selectedIds
        show(group.id, if (id in ids) ids - id else ids.takeLast(1) + id, state.groups)
    }

    fun delete(id: String, deleted: () -> Unit) {
        val group = state.group ?: return
        if (state.loading || group.takes.none { it.id == id }) return
        val ticket = ++revision
        state = state.copy(loading = true, error = null)
        execute({ store.delete(group.id, id) }) { result ->
            if (result.isSuccess) deleted()
            if (ticket != revision) return@execute
            if (result.isSuccess) show(group.id)
            else state = state.copy(loading = false, error = HistoryError.DELETE)
        }
    }

    fun error(value: HistoryError?) { state = state.copy(error = value) }

    fun close() {
        revision++
        selections = emptyMap()
        reference = null
        state = HistoryUiState()
    }

    fun dispose() {
        close()
        disposed = true
    }

    private fun defaultPair(newestFirst: List<HistoryTakeInfo>): List<String> {
        val latest = newestFirst.firstOrNull() ?: return emptyList()
        val zone = ZoneId.systemDefault()
        fun date(row: HistoryTakeInfo) = Instant.ofEpochMilli(row.recordedAtMs).atZone(zone).toLocalDate()
        val latestDay = date(latest)
        val earlier = newestFirst.firstOrNull { date(it) != latestDay } ?: newestFirst.getOrNull(1)
        return listOfNotNull(earlier?.id, latest.id)
    }
}
