package dev.severnbli.ktone.nativeapp

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringArrayResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs
import kotlin.math.roundToInt

@Composable
internal fun TunerScreen(state: AudioUiState) {
    val active = state.phase == AudioPhase.TUNER
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        if (maxWidth >= 620.dp && LocalDensity.current.fontScale <= 1.4f) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.weight(1f)) { TunerReadout(state.reading, active) }
                Box(Modifier.weight(1f)) { LiveHistory(state) }
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                TunerReadout(state.reading, active)
                LiveHistory(state)
            }
        }
    }

}

@Composable
private fun TunerReadout(reading: PitchReading?, active: Boolean) {
    val names = stringArrayResource(R.array.pitch_names)
    val octaves = stringArrayResource(R.array.octave_names)
    val colors = MaterialTheme.colorScheme
    Panel {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(stringResource(R.string.pitch_title), style = MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.tuning_reference), color = colors.onSurfaceVariant, style = MaterialTheme.typography.labelLarge)
        }
        Column(Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            val note = reading?.let { names[Math.floorMod(it.stableMidi, 12)] } ?: "♪"
            Text(note, Modifier.testTag("note_name"), color = colors.primary,
                fontSize = 60.sp, lineHeight = 66.sp, fontWeight = FontWeight.Bold)
            if (reading == null) {
                Text(stringResource(if (active) R.string.waiting_pitch else R.string.ready_to_tune),
                    style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
            } else {
                val octave = Math.floorDiv(reading.stableMidi, 12) - 1
                Text(octaves.getOrNull(octave) ?: stringResource(R.string.generic_octave, octave),
                    style = MaterialTheme.typography.titleSmall)
                Text(stringResource(R.string.pitch_hz, reading.hz), Modifier.testTag("frequency"),
                    style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
            }
        }
        Deviation(reading?.takeIf { it.centerReady }?.cents)
    }
}

@Composable
private fun Deviation(cents: Float?) {
    val colors = MaterialTheme.colorScheme
    val accent = when {
        cents == null -> colors.onSurfaceVariant
        abs(cents) <= 10f -> colors.secondary
        abs(cents) <= 25f -> colors.tertiary
        else -> colors.error
    }
    if (cents != null) {
        val status = when {
            abs(cents) <= 10f -> R.string.pitch_center
            cents < 0 -> R.string.pitch_flat
            else -> R.string.pitch_sharp
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(stringResource(status), color = accent, fontWeight = FontWeight.SemiBold)
            val signedCents = cents.roundToInt()
            Text(
                pluralStringResource(R.plurals.pitch_cents, abs(signedCents), signedCents),
                Modifier.testTag("cents"), color = accent, fontWeight = FontWeight.SemiBold,
            )
        }
    }
    Canvas(Modifier.fillMaxWidth().height(22.dp)) {
        val margin = 6.dp.toPx()
        val span = size.width - 2 * margin
        fun x(value: Float) = margin + span * ((value.coerceIn(-50f, 50f) + 50f) / 100f)
        drawLine(colors.outlineVariant, Offset(margin, center.y), Offset(size.width - margin, center.y),
            5.dp.toPx(), StrokeCap.Round)
        drawLine(colors.secondary.copy(alpha = 0.45f), Offset(x(-10f), center.y), Offset(x(10f), center.y), 5.dp.toPx())
        for (value in listOf(-50f, -25f, 0f, 25f, 50f)) {
            val halfHeight = if (value == 0f) 6.dp.toPx() else 4.dp.toPx()
            drawLine(colors.onSurfaceVariant, Offset(x(value), center.y - halfHeight),
                Offset(x(value), center.y + halfHeight), 1.dp.toPx())
        }
        if (cents != null) drawCircle(accent, 5.dp.toPx(), Offset(x(cents), center.y))
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        listOf("−50", "0", "+50").forEach {
            Text(it, style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
        }
    }
}

@Composable
private fun LiveHistory(state: AudioUiState) {
    val title = stringResource(R.string.live_pitch)
    Panel {
        Text(title, style = MaterialTheme.typography.titleMedium)
        Text(stringResource(R.string.live_pitch_duration), color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.labelMedium)
        val end = state.trace.lastOrNull()?.seconds ?: 0f
        PitchChart(
            traces = listOf(ChartTrace(state.trace, MaterialTheme.colorScheme.primary)),
            start = end - 6f, end = end, relativeTime = true, description = title,
            modifier = Modifier.fillMaxWidth().height(146.dp).testTag("live_chart"),
        )
    }
}
