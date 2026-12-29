package dev.severnbli.ktone.nativeapp

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import java.text.DateFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private class JournalDates(locale: Locale) {
    val full = DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.MEDIUM, locale)
    val date = DateFormat.getDateInstance(DateFormat.MEDIUM, locale)
    val clock = DateFormat.getTimeInstance(DateFormat.MEDIUM, locale)
    val monthYear = SimpleDateFormat("MMM yyyy", locale)
    val day = SimpleDateFormat("d", locale)
}

@Composable
internal fun HistoryScreen(controller: AudioController) {
    val history = controller.history
    val group = history.group
    val colors = MaterialTheme.colorScheme
    val locale = LocalConfiguration.current.locales[0]
    val dates = remember(locale) { JournalDates(locale) }
    val groupsScroll = rememberLazyListState()
    val busy = history.loading || controller.state.phase == AudioPhase.LOADING
    BoxWithConstraints(Modifier.widthIn(max = 840.dp).fillMaxSize().padding(horizontal = 18.dp)) {
        val scrollHeader = maxHeight < 380.dp || LocalDensity.current.fontScale > 1.5f
        val screenHeading: @Composable () -> Unit = {
            StudioHeading(stringResource(R.string.practice_history)) {
                TextButton(onClick = controller::historyBack, modifier = Modifier.testTag("history_back")) {
                    StudioIcon(StudioGlyph.Back, Modifier.size(17.dp))
                    Spacer(Modifier.width(5.dp))
                    Text(stringResource(if (history.groupId == null) R.string.history_back_practice else R.string.history_back_groups))
                }
            }
        }
        Column(Modifier.fillMaxSize()) {
            if (!scrollHeader) screenHeading()
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            history.error?.let { HistoryIssue(it, controller::refreshHistory) }
            if (group == null) {
                LazyColumn(state = groupsScroll, modifier = Modifier.weight(1f).testTag("history_list"),
                    contentPadding = PaddingValues(vertical = 10.dp)) {
                    if (scrollHeader) item { screenHeading() }
                    if (history.groups.isEmpty() && !busy && history.error == null) {
                        item { EmptyJournal() }
                    }
                    items(history.groups, key = { it.id }) { entry ->
                        GroupRow(entry, dates) { controller.openHistoryGroup(entry.id) }
                        HorizontalDivider(color = colors.outlineVariant)
                    }
                }
            } else key(group.id) {
                var removing by rememberSaveable { mutableStateOf<String?>(null) }
                val byDay = remember(group.takes, dates) {
                    group.takes.groupBy { dates.date.format(Date(it.recordedAtMs)) }
                }
                val resume: @Composable () -> Unit = {
                    Button(onClick = controller::resumeHistoryGroup, enabled = !busy,
                        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp)
                            .heightIn(min = 48.dp).testTag("history_resume"),
                        shape = MaterialTheme.shapes.medium) {
                        StudioIcon(StudioGlyph.Practice, Modifier.size(19.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(stringResource(R.string.history_resume))
                    }
                }
                LazyColumn(modifier = Modifier.weight(1f).fillMaxWidth().testTag("history_takes"),
                    contentPadding = PaddingValues(vertical = 10.dp)) {
                    if (scrollHeader) item { screenHeading() }
                    item { FragmentHeading(group, Modifier.padding(bottom = 12.dp)) }
                    item { HistoryChart(controller, group, dates) }
                    item {
                        Text(stringResource(R.string.history_pick_two), Modifier.padding(top = 14.dp, bottom = 4.dp),
                            color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
                    }
                    byDay.forEach { (day, takes) ->
                        item(key = "day:$day") {
                            Row(Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 3.dp),
                                verticalAlignment = Alignment.CenterVertically) {
                                Text(day, Modifier.semantics { heading() }, color = colors.onSurface,
                                    fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.labelLarge)
                                Spacer(Modifier.width(10.dp))
                                HorizontalDivider(Modifier.weight(1f), color = colors.outlineVariant)
                            }
                        }
                        items(takes, key = { it.id }) { take ->
                            val playing = controller.state.playingHistoryId == take.id
                            TakeRow(take, dates, history.selectedIds.indexOf(take.id), playing, !busy,
                                select = { controller.toggleHistoryTake(take.id) },
                                play = { if (playing) controller.stop() else controller.playHistoryTake(take.id) },
                                remove = { removing = take.id })
                        }
                    }
                    if (scrollHeader) item { resume() }
                }
                if (!scrollHeader) resume()
                group.takes.firstOrNull { it.id == removing }?.let { take ->
                    ConfirmRemoval(dates.full.format(Date(take.recordedAtMs)), onDismiss = { removing = null }) {
                        removing = null
                        controller.deleteHistoryTake(take.id)
                    }
                }
            }
        }
    }
}

@Composable
private fun GroupRow(group: HistoryGroup, dates: JournalDates, open: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val latest = group.takes.firstOrNull()?.let { Date(it.recordedAtMs) }
    val count = pluralStringResource(R.plurals.history_count, group.takes.size, group.takes.size)
    Surface(onClick = open, color = Color.Transparent,
        modifier = Modifier.fillMaxWidth().testTag("history_group_${group.id}")) {
        Row(Modifier.fillMaxWidth().padding(vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            if (latest != null && LocalDensity.current.fontScale <= 1.4f) {
                Column(Modifier.widthIn(min = 68.dp).padding(end = 12.dp), horizontalAlignment = Alignment.Start) {
                    Text(dates.day.format(latest), style = MaterialTheme.typography.headlineMedium, color = colors.primary)
                    Text(dates.monthYear.format(latest), color = colors.onSurfaceVariant,
                        style = MaterialTheme.typography.labelSmall)
                }
                Spacer(Modifier.width(1.dp).height(40.dp).background(colors.outlineVariant))
                Spacer(Modifier.width(12.dp))
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                FragmentHeading(group)
                val detail = if (latest != null && LocalDensity.current.fontScale > 1.4f) {
                    stringResource(R.string.history_group_activity, count, dates.date.format(latest))
                } else count
                Text(detail, color = colors.onSurfaceVariant, style = MaterialTheme.typography.labelMedium)
            }
            StudioIcon(StudioGlyph.Chevron, Modifier.padding(start = 6.dp).size(18.dp), colors.primary)
        }
    }
}

@Composable
private fun EmptyJournal() {
    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth().padding(top = 22.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Box(Modifier.size(112.dp, 68.dp).background(colors.primaryContainer, RoundedCornerShape(14.dp)),
            contentAlignment = Alignment.Center) {
            Canvas(Modifier.size(78.dp, 40.dp)) {
                fun drawTrace(y: Float, tint: Color) {
                    val curve = Path().apply {
                        moveTo(0f, size.height * (y - 0.04f))
                        cubicTo(size.width * 0.11f, size.height * (y + 0.12f), size.width * 0.19f, size.height * (y - 0.13f),
                            size.width * 0.30f, size.height * y)
                        lineTo(size.width * 0.40f, size.height * y)
                        cubicTo(size.width * 0.47f, size.height * y, size.width * 0.47f, size.height * (y - 0.39f),
                            size.width * 0.54f, size.height * (y - 0.39f))
                        lineTo(size.width * 0.71f, size.height * (y - 0.39f))
                        cubicTo(size.width * 0.81f, size.height * (y - 0.39f), size.width * 0.79f, size.height * (y - 0.12f),
                            size.width * 0.88f, size.height * (y - 0.12f))
                        lineTo(size.width, size.height * (y - 0.12f))
                    }
                    drawPath(curve, tint, style = Stroke(width = 2.2.dp.toPx(), cap = StrokeCap.Round))
                }
                drawTrace(0.66f, colors.onPrimaryContainer)
                drawTrace(0.92f, colors.tertiary)
            }
        }
        Text(stringResource(R.string.history_empty), Modifier.testTag("history_empty"),
            color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyLarge)
    }
}

@Composable
private fun HistoryIssue(error: HistoryError, refresh: () -> Unit) {
    val message = when (error) {
        HistoryError.READ -> R.string.history_read_failed
        HistoryError.DELETE -> R.string.history_delete_failed
        HistoryError.RESUME -> R.string.history_resume_failed
        HistoryError.PLAY -> R.string.history_play_failed
    }
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(message), Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
            color = MaterialTheme.colorScheme.error)
        if (error == HistoryError.READ) TextButton(onClick = refresh, modifier = Modifier.testTag("history_retry")) {
            Text(stringResource(R.string.history_retry))
        }
    }
}

@Composable
private fun FragmentHeading(group: HistoryGroup, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    Column(modifier, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(group.songName ?: stringResource(R.string.builtin_exercise),
            style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = colors.onSurface)
        Text(stringResource(R.string.history_fragment, timestamp(group.startMs), timestamp(group.endMs), semitoneLabel(group.semitones)),
            color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun TakeRow(take: HistoryTakeInfo, dates: JournalDates, slot: Int, playing: Boolean, enabled: Boolean,
    select: () -> Unit, play: () -> Unit, remove: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val instant = Date(take.recordedAtMs)
    val fullDate = dates.full.format(instant)
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.weight(1f).heightIn(min = 56.dp).testTag("history_select_${take.id}")
            .toggleable(value = slot >= 0, enabled = enabled, role = Role.Checkbox, onValueChange = { select() }),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            val fill = when (slot) {
                0 -> colors.tertiaryContainer
                1 -> colors.secondaryContainer
                else -> Color.Transparent
            }
            val border = when (slot) {
                0 -> colors.tertiary
                1 -> colors.secondary
                else -> colors.outline
            }
            Box(Modifier.sizeIn(minWidth = 28.dp, minHeight = 28.dp).background(fill, RoundedCornerShape(6.dp))
                .border(1.dp, border, RoundedCornerShape(6.dp)), contentAlignment = Alignment.Center) {
                if (slot >= 0) Text(if (slot == 0) "A" else "B",
                    color = if (slot == 0) colors.onTertiaryContainer else colors.onSecondaryContainer,
                    style = MaterialTheme.typography.labelLarge)
            }
            Text(dates.clock.format(instant), color = colors.onSurface, fontFamily = FontFamily.Monospace,
                style = MaterialTheme.typography.bodyMedium)
        }
        val action = stringResource(if (playing) R.string.stop_playback else R.string.listen_fragment)
        IconButton(onClick = play, enabled = enabled, modifier = Modifier.testTag("history_play_${take.id}")
            .semantics { contentDescription = "$action · $fullDate" }) {
            Box(Modifier.size(32.dp).background(colors.primaryContainer, CircleShape), contentAlignment = Alignment.Center) {
                StudioIcon(if (playing) StudioGlyph.Stop else StudioGlyph.Play, Modifier.size(17.dp), colors.onPrimaryContainer)
            }
        }
        val delete = stringResource(R.string.history_delete)
        IconButton(onClick = remove, enabled = enabled, modifier = Modifier.testTag("history_delete_${take.id}")
            .semantics { contentDescription = "$delete · $fullDate" }) {
            Canvas(Modifier.size(20.dp)) {
                fun p(x: Int, y: Int) = Offset(size.width * x / 24, size.height * y / 24)
                fun line(x1: Int, y1: Int, x2: Int, y2: Int) =
                    drawLine(colors.onSurfaceVariant, p(x1, y1), p(x2, y2), 1.5.dp.toPx(), StrokeCap.Round)
                line(4, 7, 20, 7)
                line(9, 4, 15, 4)
                line(6, 7, 7, 20)
                line(7, 20, 17, 20)
                line(17, 20, 18, 7)
                line(10, 10, 10, 17)
                line(14, 10, 14, 17)
            }
        }
    }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun ConfirmRemoval(date: String, onDismiss: () -> Unit, confirm: () -> Unit) {
    AlertDialog(onDismissRequest = onDismiss, modifier = Modifier.semantics { testTagsAsResourceId = true },
        title = { Text(stringResource(R.string.history_delete_title)) },
        text = { Text(date) },
        confirmButton = {
            TextButton(onClick = confirm, modifier = Modifier.testTag("history_confirm_delete")) {
                Text(stringResource(R.string.history_delete), color = MaterialTheme.colorScheme.error)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, modifier = Modifier.testTag("history_cancel_delete")) {
                Text(stringResource(android.R.string.cancel))
            }
        })
}

@Composable
private fun HistoryChart(controller: AudioController, group: HistoryGroup, dates: JournalDates) {
    val history = controller.history
    val colors = MaterialTheme.colorScheme
    val notes = remember(group.songName, group.semitones) {
        if (group.songName == null) PhraseExercise.notesAt(group.semitones) else emptyList()
    }
    val duration = (group.endMs - group.startMs) / 1000f
    val selected = remember(group.takes, history.selectedIds) {
        history.selectedIds.mapNotNull { id -> group.takes.firstOrNull { it.id == id } }
    }
    val traces = buildList {
        if (history.referencePoints.isNotEmpty()) add(ChartTrace(history.referencePoints, colors.primary, isReference = true))
        selected.forEachIndexed { index, take ->
            history.traces[take.id]?.let { add(ChartTrace(it, if (index == 0) colors.tertiary else colors.secondary, dashed = index == 0)) }
        }
    }
    val title = stringResource(R.string.history_comparison)
    val referenceLabel = stringResource(R.string.reference_legend) + " · " + semitoneLabel(group.semitones)
    val labels = selected.mapIndexed { index, take ->
        (if (index == 0) "A" else "B") + " · " + dates.full.format(Date(take.recordedAtMs))
    }
    val scores = remember(history.referencePoints, notes, history.traces, selected, duration) {
        selected.map { take -> history.traces[take.id]?.let { inTunePercent(history.referencePoints, notes, it, duration) } }
    }
    Surface(color = colors.surface, shape = MaterialTheme.shapes.medium) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(title, style = MaterialTheme.typography.titleLarge, color = colors.onSurface)
            ChartKey(referenceLabel, colors.primary, thick = true)
            PitchChart(traces = traces, start = 0f, end = duration, reference = notes,
                cursor = if (controller.state.playingHistoryId in history.selectedIds) controller.state.progressSeconds else null,
                description = (listOf(title, referenceLabel) + labels).joinToString(". "),
                modifier = Modifier.fillMaxWidth().height(146.dp).testTag("history_chart"))
            selected.forEachIndexed { index, take ->
                HorizontalDivider(color = colors.outlineVariant.copy(alpha = 0.65f))
                Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(Modifier.weight(1f)) {
                        ChartKey(labels[index], if (index == 0) colors.tertiary else colors.secondary, dashed = index == 0)
                    }
                    scores[index]?.let {
                        Text(stringResource(R.string.history_score, it), Modifier.testTag("history_accuracy_${take.id}"),
                            color = colors.onSurface, fontFamily = FontFamily.Monospace,
                            style = MaterialTheme.typography.titleMedium)
                    }
                }
            }
            if (scores.any { it != null }) {
                Text(stringResource(R.string.history_score_hint), style = MaterialTheme.typography.bodySmall,
                    color = colors.onSurfaceVariant)
            }
        }
    }
}
