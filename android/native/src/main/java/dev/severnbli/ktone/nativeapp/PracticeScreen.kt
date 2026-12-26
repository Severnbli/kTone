package dev.severnbli.ktone.nativeapp

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringArrayResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun PracticeScreen(state: AudioUiState, controller: AudioController) {
    val colors = MaterialTheme.colorScheme
    Text(stringResource(R.string.phrase_instruction), color = colors.onSurfaceVariant)
    PracticeChart(state)
    val active = state.phase
    val idle = active == AudioPhase.IDLE
    if (state.takes.isNotEmpty()) {
        Text(stringResource(R.string.recorded_takes), Modifier.semantics { heading() },
            color = colors.onBackground, style = MaterialTheme.typography.titleMedium)
        state.takes.asReversed().forEach { take ->
            val playing = active == AudioPhase.REPLAY && state.playingTake == take.number
            Panel {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(stringResource(R.string.take_number, take.number), fontWeight = FontWeight.SemiBold)
                        if (take.points.none { it.midi != null }) {
                            Text(stringResource(R.string.no_pitch), style = MaterialTheme.typography.bodySmall,
                                color = colors.onSurfaceVariant)
                        }
                    }
                    TextButton(
                        onClick = { if (playing) controller.stop() else controller.playTake(take.number) },
                        enabled = idle || playing, modifier = Modifier.testTag("practice_replay_${take.number}"),
                    ) {
                        Text(stringResource(if (playing) R.string.stop_replay else R.string.replay_take, take.number))
                    }
                }
            }
        }
    }
    Text(stringResource(R.string.practice_privacy), color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
}

@Composable
internal fun PracticeActions(state: AudioUiState, controller: AudioController, record: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val active = state.phase
    val idle = active == AudioPhase.IDLE
    val capturing = active == AudioPhase.LEAD_IN || active == AudioPhase.RECORDING
    val referencePlaying = active == AudioPhase.REFERENCE
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val narrow = maxWidth < 290.dp || LocalDensity.current.fontScale > 1.4f
        val listenButton: @Composable (Modifier) -> Unit = { modifier ->
            OutlinedButton(
                onClick = { if (referencePlaying) controller.stop() else controller.playReference() },
                enabled = idle || referencePlaying, modifier = modifier.heightIn(min = 48.dp).testTag("practice_reference"),
            ) {
                Text(stringResource(if (referencePlaying) R.string.stop_reference else R.string.play_reference))
            }
        }
        val recordButton: @Composable (Modifier) -> Unit = { modifier ->
            Button(
                onClick = { if (capturing) controller.stop() else record() }, enabled = idle || capturing,
                modifier = modifier.heightIn(min = 48.dp).testTag("practice_record"),
            ) {
                Text(stringResource(when {
                    capturing -> R.string.cancel_take
                    state.takes.isEmpty() -> R.string.record_take
                    else -> R.string.record_again
                }))
            }
        }
        if (narrow) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                listenButton(Modifier.fillMaxWidth())
                recordButton(Modifier.fillMaxWidth())
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listenButton(Modifier.weight(1f))
                recordButton(Modifier.weight(1f))
            }
        }
    }
    val status = when (active) {
        AudioPhase.LEAD_IN -> stringResource(R.string.prepare_voice)
        AudioPhase.RECORDING -> stringResource(R.string.sing_now)
        AudioPhase.ANALYZING -> stringResource(R.string.plotting_take)
        AudioPhase.REFERENCE -> stringResource(R.string.reference_playing)
        AudioPhase.REPLAY -> stringResource(R.string.take_playing, state.playingTake ?: 0)
        else -> ""
    }
    if (status.isNotEmpty()) {
        Text(status, Modifier.testTag("practice_status").semantics { liveRegion = LiveRegionMode.Polite },
            color = colors.primary, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun PracticeChart(state: AudioUiState) {
    val colors = MaterialTheme.colorScheme
    val notes = stringArrayResource(R.array.pitch_names)
    val referenceLabel = stringResource(R.string.reference_legend) + " · " +
        PhraseExercise.notes.joinToString(" · ") { notes[Math.floorMod(it.midi, 12)] }
    val title = stringResource(R.string.phrase_chart)
    val traces = state.takes.map { take ->
        val old = take.number != state.takes.last().number
        ChartTrace(take.points, if (old) colors.tertiary else colors.secondary, dashed = old)
    }
    val cursor = when (state.phase) {
        AudioPhase.REFERENCE, AudioPhase.REPLAY, AudioPhase.RECORDING -> state.progressSeconds
        else -> null
    }
    Panel {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.phrase_time, PhraseExercise.durationSeconds), color = colors.onSurfaceVariant)
        }
        PitchChart(
            traces = traces, start = 0f, end = PhraseExercise.durationSeconds,
            reference = PhraseExercise.notes, cursor = cursor, description = "$title. $referenceLabel",
            modifier = Modifier.fillMaxWidth().height(160.dp).testTag("practice_chart"),
        )
        ChartKey(referenceLabel, colors.primary, thick = true)
        if (state.takes.isNotEmpty()) {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                for ((index, take) in state.takes.withIndex()) {
                    ChartKey(stringResource(R.string.take_number, take.number), traces[index].color, dashed = traces[index].dashed)
                }
            }
        }
    }
}

@Composable
private fun ChartKey(label: String, color: Color, dashed: Boolean = false, thick: Boolean = false) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Canvas(Modifier.size(18.dp, 8.dp)) {
            drawLine(color, Offset(2.dp.toPx(), center.y), Offset(size.width - 2.dp.toPx(), center.y),
                if (thick) 5.dp.toPx() else 2.dp.toPx(), StrokeCap.Round,
                if (dashed) PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 3.dp.toPx())) else null)
        }
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
