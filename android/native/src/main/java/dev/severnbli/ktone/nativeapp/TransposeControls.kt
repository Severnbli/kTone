package dev.severnbli.ktone.nativeapp

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlin.math.abs

@Composable
internal fun semitoneLabel(semitones: Int): String {
    val signed = if (semitones > 0) "+$semitones" else semitones.toString()
    return pluralStringResource(R.plurals.transpose_value, abs(semitones), signed)
}

@Composable
internal fun TransposeControls(state: AudioUiState, controller: AudioController) {
    val shown = state.pendingSemitones ?: state.semitones
    val editable = state.phase == AudioPhase.IDLE || state.phase == AudioPhase.REFERENCE || state.pendingSemitones != null
    val step = { delta: Int ->
        val latest = controller.state
        controller.setTranspose((latest.pendingSemitones ?: latest.semitones) + delta)
    }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(R.string.transpose_title), Modifier.weight(1f),
            style = MaterialTheme.typography.titleMedium)
        TextButton(onClick = { controller.setTranspose(0) }, enabled = editable && shown != 0,
            modifier = Modifier.testTag("transpose_reset")) {
            Text(stringResource(R.string.transpose_reset))
        }
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically) {
        TransposeStep("−", stringResource(R.string.transpose_down), "transpose_down",
            editable && shown > -PhraseExercise.MAX_TRANSPOSE) { step(-1) }
        Box(Modifier.weight(1f).padding(horizontal = 4.dp), contentAlignment = Alignment.Center) {
            Text(semitoneLabel(shown), Modifier.testTag("transpose_value").semantics { liveRegion = LiveRegionMode.Polite },
                fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
        }
        TransposeStep("+", stringResource(R.string.transpose_up), "transpose_up",
            editable && shown < PhraseExercise.MAX_TRANSPOSE) { step(1) }
    }
    if (state.takes.isNotEmpty()) {
        Text(stringResource(R.string.transpose_new_takes), style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun TransposeStep(symbol: String, label: String, tag: String, enabled: Boolean, onClick: () -> Unit) {
    OutlinedButton(
        onClick = onClick, enabled = enabled,
        modifier = Modifier.width(52.dp).heightIn(min = 48.dp).testTag(tag).semantics { contentDescription = label },
        contentPadding = PaddingValues(0.dp),
    ) { Text(symbol, style = MaterialTheme.typography.titleLarge) }
}
