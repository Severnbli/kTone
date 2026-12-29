package dev.severnbli.ktone.nativeapp

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringArrayResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

@Composable
internal fun PracticeScreen(state: AudioUiState, controller: AudioController) {
    val colors = MaterialTheme.colorScheme
    val song = state.song
    if (song == null) {
        PracticeChart(state)
    } else {
        val context = LocalContext.current
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(song.name, Modifier.testTag("practice_song_name").semantics { heading() },
                style = MaterialTheme.typography.titleLarge, color = colors.onSurface)
            WaveformEditor(
                song = song, peaks = state.waveform, failed = state.waveformFailed,
                bounds = SegmentBounds(state.pendingStartMs ?: state.startMs, state.pendingEndMs ?: state.endMs),
                enabled = state.phase == AudioPhase.IDLE || state.phase == AudioPhase.REFERENCE ||
                    state.pendingStartMs != null,
                playheadMs = if (state.phase == AudioPhase.REFERENCE)
                    state.startMs + (state.progressSeconds * 1000).toLong() else null,
                onLoop = { controller.loopSegment(context, it.startMs, it.endMs) },
            )
        }
    }
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        if (maxWidth >= 680.dp * LocalDensity.current.fontScale) {
            Row(horizontalArrangement = Arrangement.spacedBy(28.dp)) {
                Column(Modifier.weight(1f)) { SongSource(state, controller) }
                Column(Modifier.weight(1f)) { TransposeControls(state, controller) }
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                SongSource(state, controller)
                HorizontalDivider(color = colors.outlineVariant)
                TransposeControls(state, controller)
            }
        }
    }
    if (song != null) PracticeChart(state)
    if (state.takes.isEmpty()) {
        if (state.song == null) {
            Text(stringResource(R.string.phrase_instruction), style = MaterialTheme.typography.bodyMedium,
                color = colors.onSurfaceVariant)
        }
    } else {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(stringResource(R.string.recorded_takes), Modifier.semantics { heading() },
                style = MaterialTheme.typography.titleLarge, color = colors.onSurface)
            state.takes.asReversed().forEach { take ->
                val latest = take.number == state.takes.last().number
                TakeRow(take, latest, state, controller)
                HorizontalDivider(color = colors.outlineVariant)
            }
            Text(stringResource(R.string.practice_privacy), color = colors.onSurfaceVariant,
                style = MaterialTheme.typography.bodySmall)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TakeRow(take: PracticeTake, latest: Boolean, state: AudioUiState, controller: AudioController) {
    val colors = MaterialTheme.colorScheme
    val playing = state.phase == AudioPhase.REPLAY && state.playingTake == take.number
    val canSave = take.saveStatus == TakeSaveStatus.UNSAVED || take.saveStatus == TakeSaveStatus.FAILED
    val replayLabel = stringResource(if (playing) R.string.stop_replay else R.string.replay_take, take.number)
    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
        FlowRow(
            Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.heightIn(min = 48.dp), contentAlignment = Alignment.CenterStart) {
                ChartKey(stringResource(R.string.take_number, take.number),
                    if (latest) colors.secondary else colors.tertiary, dashed = !latest)
            }
            TextButton(
                onClick = { if (playing) controller.stop() else controller.playTake(take.number) },
                enabled = state.phase == AudioPhase.IDLE || playing,
                modifier = Modifier.testTag("practice_replay_${take.number}").semantics { contentDescription = replayLabel },
                contentPadding = PaddingValues(horizontal = 6.dp),
            ) {
                ActionLabel(if (playing) StudioGlyph.Stop else StudioGlyph.Play,
                    stringResource(if (playing) R.string.stop_playback else R.string.listen_fragment))
            }
            TextButton(onClick = { controller.persistTake(take.number) }, enabled = canSave,
                modifier = Modifier.testTag("practice_save_${take.number}"),
                contentPadding = PaddingValues(horizontal = 6.dp)) {
                val label = stringResource(when (take.saveStatus) {
                    TakeSaveStatus.UNSAVED -> R.string.history_save
                    TakeSaveStatus.SAVING -> R.string.history_saving
                    TakeSaveStatus.SAVED -> R.string.history_saved
                    TakeSaveStatus.FAILED -> R.string.history_save_again
                })
                if (take.saveStatus == TakeSaveStatus.SAVED) ActionLabel(StudioGlyph.Check, label) else Text(label)
            }
        }
        if (take.points.none { it.midi != null }) {
            Text(stringResource(R.string.no_pitch), color = colors.onSurfaceVariant,
                style = MaterialTheme.typography.bodySmall)
        }
        if (take.saveStatus == TakeSaveStatus.FAILED) {
            Text(stringResource(R.string.history_save_failed), color = colors.error,
                style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
internal fun PracticeActions(state: AudioUiState, controller: AudioController, record: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val active = state.phase
    val idle = active == AudioPhase.IDLE
    val capturing = active == AudioPhase.LEAD_IN || active == AudioPhase.RECORDING
    val referencePlaying = active == AudioPhase.REFERENCE
    val imported = state.song != null
    val status = when (active) {
        AudioPhase.LEAD_IN -> stringResource(R.string.prepare_voice)
        AudioPhase.RECORDING -> stringResource(R.string.sing_now)
        AudioPhase.ANALYZING -> stringResource(R.string.plotting_take)
        AudioPhase.LOADING -> stringResource(if (state.pendingSemitones != null) R.string.changing_key else R.string.loading_fragment)
        AudioPhase.REFERENCE -> stringResource(if (state.isLooping) R.string.loop_playing else R.string.reference_playing)
        AudioPhase.REPLAY -> stringResource(R.string.take_playing, state.playingTake ?: 0)
        else -> ""
    }
    if (status.isNotEmpty()) {
        Text(status, Modifier.testTag("practice_status").semantics { liveRegion = LiveRegionMode.Polite },
            color = if (capturing) colors.error else colors.primary, style = MaterialTheme.typography.labelLarge)
    }
    val listen: @Composable (Modifier) -> Unit = { modifier ->
        val description = stringResource(if (referencePlaying) R.string.stop_playback else R.string.play_reference)
        FilledTonalButton(
            onClick = { if (referencePlaying) controller.stop() else controller.playReference() },
            enabled = idle || referencePlaying,
            modifier = modifier.heightIn(min = 48.dp).testTag("practice_reference")
                .semantics { contentDescription = description },
            shape = RoundedCornerShape(14.dp), contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp),
        ) {
            ActionLabel(if (referencePlaying) StudioGlyph.Stop else StudioGlyph.Play,
                stringResource(if (referencePlaying) R.string.stop_playback else R.string.listen_fragment))
        }
    }
    val loop: @Composable (Modifier) -> Unit = { modifier ->
        OutlinedButton(
            onClick = { if (state.isLooping) controller.stop() else controller.playReference(loop = true) },
            enabled = idle || referencePlaying || state.isLooping,
            modifier = modifier.heightIn(min = 48.dp).testTag("practice_loop"),
            shape = RoundedCornerShape(14.dp), contentPadding = PaddingValues(horizontal = 6.dp, vertical = 8.dp),
        ) {
            ActionLabel(StudioGlyph.Loop, stringResource(if (state.isLooping) R.string.stop_loop else R.string.loop_fragment))
        }
    }
    val capture: @Composable (Modifier) -> Unit = { modifier ->
        val description = stringResource(when {
            capturing -> R.string.cancel_take
            state.takes.isEmpty() || imported -> R.string.record_take
            else -> R.string.record_again
        })
        Button(
            onClick = {
                if (capturing) controller.stop() else {
                    if (referencePlaying) controller.stop()
                    record()
                }
            },
            enabled = idle || capturing || referencePlaying,
            modifier = modifier.heightIn(min = 48.dp).testTag("practice_record").semantics { contentDescription = description },
            colors = ButtonDefaults.buttonColors(containerColor = StudioRecordColor, contentColor = Color.White),
            shape = RoundedCornerShape(14.dp), contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp),
        ) {
            ActionLabel(if (capturing) StudioGlyph.Stop else StudioGlyph.Record,
                stringResource(if (capturing) android.R.string.cancel else R.string.record_take))
        }
    }
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val scale = LocalDensity.current.fontScale
        if (imported && maxWidth < 340.dp * scale) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listen(Modifier.weight(1f))
                    loop(Modifier.weight(1f))
                }
                capture(Modifier.fillMaxWidth())
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listen(Modifier.weight(1f))
                if (imported) loop(Modifier.weight(1f))
                capture(Modifier.weight(if (imported) 1.2f else 1f))
            }
        }
    }
}

@Composable
private fun ActionLabel(glyph: StudioGlyph, label: String) {
    StudioIcon(glyph, Modifier.size(16.dp))
    Spacer(Modifier.width(6.dp))
    Text(label, textAlign = TextAlign.Center)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PracticeChart(state: AudioUiState) {
    val colors = MaterialTheme.colorScheme
    val notes = stringArrayResource(R.array.pitch_names)
    val song = state.song
    val referenceNotes = if (song == null) PhraseExercise.notesAt(state.semitones) else emptyList()
    val referenceName = if (song != null) stringResource(R.string.song_pitch) else
        stringResource(R.string.reference_legend) + " · " +
            referenceNotes.joinToString(" · ") { notes[Math.floorMod(it.midi, 12)] }
    val referenceLabel = if (state.semitones == 0) referenceName else "$referenceName · ${semitoneLabel(state.semitones)}"
    val title = stringResource(R.string.phrase_chart)
    val traces = state.takes.map { take ->
        val old = take.number != state.takes.last().number
        ChartTrace(take.points, if (old) colors.tertiary else colors.secondary, dashed = old)
    }
    val referenceTrace = if (song == null) emptyList() else listOf(ChartTrace(state.referencePoints, colors.primary, isReference = true))
    val cursor = when (state.phase) {
        AudioPhase.REFERENCE, AudioPhase.REPLAY, AudioPhase.RECORDING -> state.progressSeconds
        else -> null
    }
    Surface(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(20.dp), color = colors.surface) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val wide = maxWidth >= 550.dp
            Column(Modifier.fillMaxWidth().padding(if (wide) 22.dp else 14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Text(if (song == null) stringResource(R.string.builtin_exercise) else title,
                        Modifier.weight(1f).then(if (song == null) Modifier.testTag("practice_song_name") else Modifier)
                            .semantics { heading() },
                        style = MaterialTheme.typography.titleLarge, color = colors.onSurface)
                    Text(stringResource(R.string.phrase_time, state.durationSeconds), color = colors.primary,
                        style = MaterialTheme.typography.labelLarge, fontFamily = FontFamily.Monospace)
                }
                PitchChart(
                    traces = referenceTrace + traces, start = 0f, end = state.durationSeconds,
                    reference = referenceNotes, cursor = cursor, description = "$title. $referenceLabel",
                    modifier = Modifier.fillMaxWidth().height(if (wide) 210.dp else 164.dp).testTag("practice_chart"),
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    ChartKey(referenceLabel, colors.primary, thick = true)
                    state.takes.forEachIndexed { index, take ->
                        ChartKey(stringResource(R.string.take_number, take.number), traces[index].color, dashed = traces[index].dashed)
                    }
                }
            }
        }
    }
    if (song != null) {
        val message = if (state.referencePoints.none { it.midi != null }) R.string.no_reference_pitch else R.string.song_mix_hint
        Text(stringResource(message), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
    }
}

@Composable
internal fun ChartKey(label: String, color: Color, dashed: Boolean = false, thick: Boolean = false) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Canvas(Modifier.size(18.dp, 8.dp)) {
            drawLine(color, Offset(2.dp.toPx(), center.y), Offset(size.width - 2.dp.toPx(), center.y),
                if (thick) 5.dp.toPx() else 2.dp.toPx(), StrokeCap.Round,
                if (dashed) PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 3.dp.toPx())) else null)
        }
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
