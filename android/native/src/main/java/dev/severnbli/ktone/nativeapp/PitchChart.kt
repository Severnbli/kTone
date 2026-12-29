package dev.severnbli.ktone.nativeapp

import androidx.compose.foundation.Canvas
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.ceil
import kotlin.math.floor

internal data class ChartTrace(val points: List<PitchPoint>, val color: Color, val dashed: Boolean = false, val isReference: Boolean = false)

private val pitchNames = listOf("C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "G♯", "A", "B♭", "B")

private fun scientificName(midi: Int): String =
    pitchNames[Math.floorMod(midi, 12)] + (Math.floorDiv(midi, 12) - 1)

/** Reference and performances share both axes. Silent or missing frames break the sung line. */
@Composable
internal fun PitchChart(
    traces: List<ChartTrace>,
    start: Float,
    end: Float,
    description: String,
    modifier: Modifier = Modifier,
    reference: List<PhraseNote> = emptyList(),
    cursor: Float? = null,
    relativeTime: Boolean = false,
) {
    val measurer = rememberTextMeasurer()
    val colors = MaterialTheme.colorScheme
    val unit = stringResource(R.string.time_unit)
    val labels = TextStyle(fontSize = 11.sp, color = colors.onSurfaceVariant)
    Canvas(modifier.semantics { contentDescription = description }) {
        var minPitch = Float.POSITIVE_INFINITY
        var maxPitch = Float.NEGATIVE_INFINITY
        fun include(midi: Float) {
            if (midi.isFinite()) {
                minPitch = minOf(minPitch, midi)
                maxPitch = maxOf(maxPitch, midi)
            }
        }
        reference.forEach { include(it.midi.toFloat()) }
        traces.forEach { trace -> trace.points.forEach { point -> point.midi?.let(::include) } }
        val low = if (minPitch.isFinite()) floor(minPitch).toInt() - 2 else 62
        val high = if (maxPitch.isFinite()) ceil(maxPitch).toInt() + 2 else 74
        val textHeight = measurer.measure("A4", labels).size.height.toFloat()
        val left = measurer.measure("C♯4", labels).size.width + 8.dp.toPx()
        val right = size.width - 10.dp.toPx()
        val top = textHeight / 2
        val bottom = size.height - textHeight - 8.dp.toPx()
        if (right <= left || bottom <= top || end <= start) return@Canvas
        fun x(seconds: Float) = left + (seconds - start) / (end - start) * (right - left)
        fun y(midi: Float) = bottom - (midi - low) / (high - low) * (bottom - top)
        val maxLabels = ((bottom - top) / (textHeight + 5.dp.toPx())).toInt().coerceIn(2, 6)
        val pitchStep = ceil((high - low).toFloat() / maxLabels).toInt().coerceAtLeast(1)
        for (midi in low..high step pitchStep) {
            val row = y(midi.toFloat())
            drawLine(colors.outlineVariant, Offset(left, row), Offset(right, row))
            val label = measurer.measure(scientificName(midi), labels)
            drawText(label, topLeft = Offset(left - 5.dp.toPx() - label.size.width, row - label.size.height / 2f))
        }
        val timeStep = ceil((end - start) / 5f).toInt().coerceAtLeast(1)
        val timeTicks = if (relativeTime) listOf(-6, -4, -2, 0) else (0..floor(end).toInt() step timeStep).toList()
        for (tick in timeTicks) {
            val seconds = if (relativeTime) end + tick else tick.toFloat()
            val column = x(seconds)
            drawLine(colors.outlineVariant.copy(alpha = .65f), Offset(column, top), Offset(column, bottom),
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(2.dp.toPx(), 4.dp.toPx())))
            val label = measurer.measure("$tick $unit", labels)
            drawText(label, topLeft = Offset((column - label.size.width / 2f).coerceIn(0f, (size.width - label.size.width).coerceAtLeast(0f)), bottom + 4.dp.toPx()))
        }
        clipRect(left, top, right, bottom) {
            for (note in reference) {
                val height = y(note.midi.toFloat())
                drawLine(colors.primary.copy(alpha = 0.7f), Offset(x(note.startSeconds), height),
                    Offset(x(note.startSeconds + note.durationSeconds), height), 7.dp.toPx(), StrokeCap.Round)
            }
            for (trace in traces) {
                val path = Path()
                var previousTime: Float? = null
                for (point in trace.points) {
                    val midi = point.midi
                    if (midi == null || !midi.isFinite()) {
                        previousTime = null
                        continue
                    }
                    val offset = Offset(x(point.seconds), y(midi))
                    if (previousTime == null || point.seconds - previousTime > 0.12f) {
                        path.moveTo(offset.x, offset.y)
                        drawCircle(trace.color, 1.3.dp.toPx(), offset)
                    } else {
                        path.lineTo(offset.x, offset.y)
                    }
                    previousTime = point.seconds
                }
                val dash = if (trace.dashed) PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 5.dp.toPx())) else null
                drawPath(path, trace.color, style = Stroke(
                    width = if (trace.dashed || trace.isReference) 4.dp.toPx() else 2.dp.toPx(),
                    cap = StrokeCap.Round, join = StrokeJoin.Round, pathEffect = dash,
                ))
            }
            if (cursor != null) {
                val now = x(cursor.coerceIn(start, end))
                drawLine(colors.onSurface, Offset(now, top), Offset(now, bottom), 2.dp.toPx())
            }
        }
    }
}
