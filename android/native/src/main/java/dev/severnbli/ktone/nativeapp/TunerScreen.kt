package dev.severnbli.ktone.nativeapp

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringArrayResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.*

private val dialText = Color(0xFFFCF9EF)
private val tickInk = Color(0xFFB2BFD1)

@Composable
internal fun TunerScreen(state: AudioUiState) {
    val active = state.phase == AudioPhase.TUNER
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        if (maxWidth >= 620.dp && LocalDensity.current.fontScale <= 1.4f) {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Box(Modifier.weight(1f)) { TunerReadout(state.reading, active) }
                Box(Modifier.weight(1f)) { LiveHistory(state) }
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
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
    val cents = reading?.takeIf { it.centerReady }?.cents
    val mark = when {
        cents == null -> tickInk
        abs(cents) <= 10f -> StudioPhosphor
        abs(cents) <= 25f -> Color(0xFFFFC94D)
        else -> Color(0xFFFF6B57)
    }
    Column(Modifier.fillMaxWidth().background(StudioInk, RoundedCornerShape(16.dp)).padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Canvas(Modifier.size(8.dp)) {
                if (active) drawCircle(StudioPhosphor) else drawCircle(tickInk, style = Stroke(1.4.dp.toPx()))
            }
            Text(stringResource(R.string.pitch_title), Modifier.weight(1f), color = dialText,
                style = MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.tuning_reference), color = tickInk,
                style = MaterialTheme.typography.labelLarge)
        }
        Spacer(Modifier.height(8.dp))
        BoxWithConstraints(Modifier.fillMaxWidth(), contentAlignment = Alignment.BottomCenter) {
            val dialHeight = (maxWidth * 0.42f).coerceIn(95.dp, 148.dp)
            CentsDial(cents, mark, Modifier.fillMaxWidth().height(dialHeight))
            val note = reading?.let { names[Math.floorMod(it.stableMidi, 12)] } ?: "–"
            Text(note, Modifier.testTag("note_name"), color = if (reading == null) tickInk else dialText,
                fontSize = 49.sp, lineHeight = 51.sp, fontFamily = FontFamily.SansSerif,
                fontWeight = FontWeight.ExtraBold, letterSpacing = (-1).sp)
        }
        if (reading == null) {
            Text(stringResource(if (active) R.string.waiting_pitch else R.string.ready_to_tune),
                color = tickInk, style = MaterialTheme.typography.bodyMedium,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        } else {
            val octave = Math.floorDiv(reading.stableMidi, 12) - 1
            Text(octaves.getOrNull(octave) ?: stringResource(R.string.generic_octave, octave),
                color = tickInk, style = MaterialTheme.typography.bodyMedium)
        }
        if (reading != null) {
            Spacer(Modifier.height(12.dp))
            HorizontalDivider(color = tickInk.copy(alpha = .28f))
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.pitch_hz, reading.hz), Modifier.weight(1f).testTag("frequency"),
                    style = MaterialTheme.typography.labelLarge, color = dialText)
                if (cents != null) {
                    val signed = cents.roundToInt()
                    val status = when {
                        abs(cents) <= 10f -> R.string.pitch_center
                        cents < 0 -> R.string.pitch_flat
                        else -> R.string.pitch_sharp
                    }
                    Text(stringResource(status), color = mark, style = MaterialTheme.typography.labelLarge)
                    Text(pluralStringResource(R.plurals.pitch_cents, abs(signed), signed), Modifier.testTag("cents"),
                        color = mark, style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

/** A radial scale with minor ticks every two cents. Only a settled note produces a needle. */
@Composable
private fun CentsDial(cents: Float?, mark: Color, modifier: Modifier) {
    val measure = rememberTextMeasurer()
    val label = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.Medium, color = tickInk)
    Canvas(modifier) {
        val margin = 11.dp.toPx()
        val radius = min((size.width / 2 - margin) / .90f, size.height * 1.17f)
        val center = Offset(size.width / 2, radius + 7.dp.toPx())
        fun point(angle: Float, r: Float): Offset {
            val a = angle * PI / 180.0
            return center + Offset(cos(a).toFloat() * r, sin(a).toFloat() * r)
        }
        fun arc(r: Float, start: Float, sweep: Float, color: Color, width: Float) {
            drawArc(color, start, sweep, false, center - Offset(r, r), Size(2*r, 2*r),
                style = Stroke(width, cap = StrokeCap.Round))
        }
        arc(radius, 207f, 126f, tickInk.copy(alpha = .55f), 1.dp.toPx())
        arc(radius, 257.4f, 25.2f, StudioPhosphor, 3.dp.toPx())
        for (tick in -50..50 step 2) {
            val angle = 270f + tick * 1.26f
            val major = tick % 10 == 0
            val length = (if (major) 12.dp else 6.dp).toPx()
            drawLine(if (abs(tick) <= 10) StudioPhosphor else tickInk,
                point(angle, radius - 3.dp.toPx()), point(angle, radius - length),
                (if (major) 1.6.dp else 1.dp).toPx(), StrokeCap.Round)
        }
        for ((value, text) in listOf(-50 to "−50", 0 to "0", 50 to "+50")) {
            val at = point(270f + value * 1.26f, radius - 24.dp.toPx())
            val measured = measure.measure(text, label)
            drawText(measured, topLeft = at - Offset(measured.size.width / 2f, measured.size.height / 2f))
        }
        if (cents != null) {
            val angle = 270f + cents.coerceIn(-50f, 50f) * 1.26f
            val tip = point(angle, radius + 3.dp.toPx())
            val l = point(angle - 2.4f, radius - 17.dp.toPx())
            val r = point(angle + 2.4f, radius - 17.dp.toPx())
            val needle = Path().apply { moveTo(tip.x, tip.y); lineTo(l.x, l.y); lineTo(r.x, r.y); close() }
            drawPath(needle, mark)
        }
    }
}

@Composable
private fun LiveHistory(state: AudioUiState) {
    val title = stringResource(R.string.live_pitch)
    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(9.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, color = colors.onBackground)
            Text(stringResource(R.string.live_pitch_duration), style = MaterialTheme.typography.labelMedium,
                color = colors.onSurfaceVariant)
        }
        val end = state.trace.lastOrNull()?.seconds ?: 0f
        PitchChart(traces = listOf(ChartTrace(state.trace, colors.secondary)), start = end - 6f, end = end,
            relativeTime = true, description = title, modifier = Modifier.fillMaxWidth()
                .background(colors.surface, RoundedCornerShape(12.dp)).padding(10.dp).height(130.dp).testTag("live_chart"))
    }
}
