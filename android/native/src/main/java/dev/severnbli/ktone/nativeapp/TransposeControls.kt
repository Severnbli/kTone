package dev.severnbli.ktone.nativeapp

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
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
    val colors = MaterialTheme.colorScheme
    val shown = state.pendingSemitones ?: state.semitones
    val editable = state.phase == AudioPhase.IDLE || state.phase == AudioPhase.REFERENCE || state.pendingSemitones != null
    val step = { delta: Int ->
        val latest = controller.state
        controller.setTranspose((latest.pendingSemitones ?: latest.semitones) + delta)
    }
    val label: @Composable () -> Unit = {
        Column {
            Text(stringResource(R.string.transpose_title), style = MaterialTheme.typography.titleMedium, color = colors.onSurface)
            Text(semitoneLabel(shown), Modifier.testTag("transpose_value").semantics { liveRegion = LiveRegionMode.Polite },
                color = colors.primary, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
        }
    }
    val adjust: @Composable () -> Unit = {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(
                onClick = { controller.setTranspose(0) }, enabled = editable && shown != 0,
                modifier = Modifier.heightIn(min = 48.dp).testTag("transpose_reset"),
                contentPadding = PaddingValues(horizontal = 4.dp),
            ) { Text(stringResource(R.string.transpose_reset)) }
            Surface(shape = RoundedCornerShape(14.dp), color = colors.surfaceVariant) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TransposeStep("−", stringResource(R.string.transpose_down), "transpose_down",
                        editable && shown > -PhraseExercise.MAX_TRANSPOSE) { step(-1) }
                    VerticalDivider(Modifier.height(20.dp), color = colors.outlineVariant)
                    TransposeStep("+", stringResource(R.string.transpose_up), "transpose_up",
                        editable && shown < PhraseExercise.MAX_TRANSPOSE) { step(1) }
                }
            }
        }
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            if (maxWidth >= 300.dp * LocalDensity.current.fontScale) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(Modifier.weight(1f)) { label() }
                    adjust()
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    label()
                    adjust()
                }
            }
        }
        if (state.takes.isNotEmpty()) {
            Text(stringResource(R.string.transpose_new_takes), style = MaterialTheme.typography.bodySmall,
                color = colors.onSurfaceVariant)
        }
    }
}

@Composable
private fun TransposeStep(symbol: String, label: String, tag: String, enabled: Boolean, onClick: () -> Unit) {
    IconButton(
        onClick = onClick, enabled = enabled,
        modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp).testTag(tag).semantics { contentDescription = label },
    ) { Text(symbol, style = MaterialTheme.typography.titleLarge) }
}
