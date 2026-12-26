package dev.severnbli.ktone.nativeapp

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sqrt

@Composable
internal fun WaveformEditor(
    song: SongInfo, peaks: FloatArray?, failed: Boolean, bounds: SegmentBounds,
    enabled: Boolean, playheadMs: Long?, onLoop: (SegmentBounds) -> Unit,
) {
    val whole = SegmentBounds(0, song.durationMs)
    val identity = song.uri.toString()
    var viewStart by rememberSaveable(identity, song.durationMs) { mutableLongStateOf(0L) }
    var viewEnd by rememberSaveable(identity, song.durationMs) { mutableLongStateOf(song.durationMs) }
    // An edit in the numeric time dialog can place the selection outside a zoomed window.
    val window = if (bounds.startMs < viewStart || bounds.endMs > viewEnd) whole else SegmentBounds(viewStart, viewEnd)
    val zoomed = window != whole
    val detail = waveDetail(bounds, song.durationMs)
    var draft by remember(identity, window) { mutableStateOf<SegmentBounds?>(null) }
    val selection = draft ?: bounds
    val rangeText = stringResource(R.string.selected_range, timestamp(selection.startMs), timestamp(selection.endMs), timestamp(song.durationMs))
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(Modifier.fillMaxWidth().testTag("wave_selection"), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(rangeText, Modifier.weight(1f).testTag("practice_selected_range"),
                style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            if (peaks != null && (zoomed || detail != whole)) {
                TextButton(onClick = {
                    val next = if (zoomed) whole else detail
                    viewStart = next.startMs
                    viewEnd = next.endMs
                }, modifier = Modifier.testTag("wave_zoom"),
                    contentPadding = PaddingValues(horizontal = 8.dp)) {
                    Text(stringResource(if (zoomed) R.string.wave_overview else R.string.wave_zoom))
                }
            }
        }
        if (peaks == null) {
            Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).clip(MaterialTheme.shapes.medium)
                .background(MaterialTheme.colorScheme.surfaceContainer).padding(10.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (!failed) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                Text(stringResource(if (failed) R.string.wave_unavailable else R.string.wave_loading),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            WavePlot(peaks, window, song.durationMs, bounds, selection, enabled,
                playheadMs, onDraft = { draft = it }, onLoop = onLoop)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                for (time in listOf(window.startMs, window.endMs)) {
                    Text(timestamp(time), fontFamily = FontFamily.Monospace,
                        color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelSmall)
                }
            }
            Text(stringResource(R.string.wave_hint), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun WavePlot(
    peaks: FloatArray, window: SegmentBounds, duration: Long, bounds: SegmentBounds, selection: SegmentBounds,
    enabled: Boolean, playheadMs: Long?, onDraft: (SegmentBounds?) -> Unit, onLoop: (SegmentBounds) -> Unit,
) {
    var widthPx by remember { mutableIntStateOf(0) }
    val spacing = with(LocalDensity.current) { 2.8.dp.toPx() }
    val bins = remember(peaks, window, widthPx, spacing) {
        waveBars(peaks, window, duration, (widthPx / spacing).roundToInt().coerceIn(0, 1500))
    }
    val measurer = rememberTextMeasurer()
    val tabType = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioInk)
    val latestBounds by rememberUpdatedState(bounds)
    val commit by rememberUpdatedState(onLoop)
    val preview by rememberUpdatedState(onDraft)
    val description = stringResource(R.string.wave_description, timestamp(selection.startMs), timestamp(selection.endMs))
    val loop = stringResource(R.string.wave_play_selection)
    val changes = listOf(
        Triple(stringResource(R.string.time_earlier, stringResource(R.string.fragment_start)), WaveGrip.START, -100L),
        Triple(stringResource(R.string.time_later, stringResource(R.string.fragment_start)), WaveGrip.START, 100L),
        Triple(stringResource(R.string.time_earlier, stringResource(R.string.fragment_end)), WaveGrip.END, -100L),
        Triple(stringResource(R.string.time_later, stringResource(R.string.fragment_end)), WaveGrip.END, 100L),
    )
    val faded = Color(0xFF99B8B9)
    Canvas(Modifier.fillMaxWidth().height(96.dp).clip(RoundedCornerShape(12.dp)).background(StudioInk)
        .onSizeChanged { widthPx = it.width }
        .testTag("song_waveform").semantics {
            contentDescription = description
            if (enabled) {
                customActions = listOf(CustomAccessibilityAction(loop) { commit(latestBounds); true }) +
                    changes.map { (label, edge, delta) -> CustomAccessibilityAction(label) {
                        val old = latestBounds
                        val time = if (edge == WaveGrip.START) old.startMs else old.endMs
                        val next = waveSelection(edge, old, time, time + delta, duration)
                        if (next != old) commit(next)
                        next != old
                    } }
            } else disabled()
        }
        .pointerInput(window, duration, enabled) {
            if (!enabled) return@pointerInput
            val gripWidth = 14.dp.toPx()
            awaitEachGesture {
                val down = awaitFirstDown()
                if (size.width < 1) return@awaitEachGesture
                val original = latestBounds
                fun timeAt(x: Float) = window.timeAt(x.toDouble() / size.width)
                val anchor = timeAt(down.position.x)
                val grip = chooseWaveGrip(down.position.x, down.position.y / size.height,
                    (window.fractionAt(original.startMs) * size.width).toFloat(),
                    (window.fractionAt(original.endMs) * size.width).toFloat(), gripWidth)
                var dragging = false
                try {
                    while (true) {
                        val event = awaitPointerEvent()
                        val finger = event.changes.singleOrNull() ?: break
                        if (finger.id != down.id || finger.isConsumed) break
                        if (!dragging) {
                            val distance = finger.position - down.position
                            if (abs(distance.y) >= viewConfiguration.touchSlop && abs(distance.y) >= abs(distance.x)) break
                            if (abs(distance.x) < viewConfiguration.touchSlop) {
                                if (!finger.pressed) break
                                continue
                            }
                            dragging = true
                        }
                        val end = timeAt(finger.position.x)
                        // Pick up a handle without jumping if the finger landed inside its touch target.
                        val handleTime = when (grip) {
                            WaveGrip.START -> original.startMs + end - anchor
                            WaveGrip.END -> original.endMs + end - anchor
                            WaveGrip.NEW -> end
                        }
                        val next = waveSelection(grip, original, anchor, handleTime, duration)
                        finger.consume()
                        if (!finger.pressed) {
                            commit(next)
                            break
                        }
                        preview(next)
                    }
                } finally {
                    preview(null)
                }
            }
        }
    ) {
        val w = size.width
        val h = size.height
        fun x(ms: Long) = (window.fractionAt(ms) * w).toFloat().coerceIn(0f, w)
        val left = x(selection.startMs)
        val right = x(selection.endMs)
        drawRect(StudioPhosphor.copy(alpha = .15f), Offset(left, 0f), Size(right - left, h))
        for (i in 1..3) {
            val tick = w * i / 4
            drawLine(faded.copy(alpha = .2f), Offset(tick, 0f), Offset(tick, h), 1.dp.toPx())
        }
        drawLine(faded.copy(alpha = .48f), Offset(0f, center.y), Offset(w, center.y), 1.dp.toPx())
        for (i in bins.indices) {
            val px = (i + .5f) * w / bins.size
            val amplitude = sqrt(bins[i].coerceIn(0f, 1f)) * h * .39f
            if (amplitude < .35f) continue
            drawLine(if (px in left..right) StudioPhosphor else faded,
                Offset(px, center.y - amplitude), Offset(px, center.y + amplitude),
                (w / bins.size * .62f).coerceAtLeast(1f), StrokeCap.Round)
        }
        fun grip(at: Float, start: Boolean) {
            val letter = measurer.measure(if (start) "A" else "B", tabType)
            val tabWidth = letter.size.width + 12.dp.toPx()
            val tabHeight = letter.size.height + 4.dp.toPx()
            val tabX = (if (start) at else at - tabWidth).coerceIn(0f, maxOf(0f, w - tabWidth))
            val tabY = if (start) 0f else h - tabHeight
            drawLine(StudioPhosphor, Offset(at, 0f), Offset(at, h), 2.dp.toPx())
            drawRoundRect(StudioPhosphor, Offset(tabX, tabY), Size(tabWidth, tabHeight), CornerRadius(3.dp.toPx()))
            drawText(letter, topLeft = Offset(tabX + (tabWidth - letter.size.width) / 2f, tabY + 2.dp.toPx()))
        }
        grip(left, true)
        grip(right, false)
        if (playheadMs != null && playheadMs in window.startMs..window.endMs) {
            val px = x(playheadMs)
            drawLine(Color.White, Offset(px, 0f), Offset(px, h), 1.8.dp.toPx())
        }
    }
}
