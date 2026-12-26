package dev.severnbli.ktone.nativeapp

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlin.math.roundToLong

private object OpenLocalAudio : ActivityResultContracts.OpenDocument() {
    override fun createIntent(context: Context, input: Array<String>): Intent =
        super.createIntent(context, input).putExtra(Intent.EXTRA_LOCAL_ONLY, true)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun SongSource(state: AudioUiState, controller: AudioController) {
    val context = LocalContext.current
    val picker = rememberLauncherForActivityResult(OpenLocalAudio) { uri ->
        if (uri != null) controller.importSong(context, uri)
    }
    val song = state.song
    var editing by rememberSaveable(song?.uri?.toString()) { mutableStateOf(false) }
    val canChoose = state.phase == AudioPhase.IDLE || state.phase == AudioPhase.REFERENCE
    FlowRow(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        if (song != null) {
            FilledTonalButton(
                onClick = { controller.stop(); editing = true }, enabled = canChoose,
                modifier = Modifier.heightIn(min = 48.dp).testTag("practice_edit_fragment"),
                shape = RoundedCornerShape(12.dp), contentPadding = PaddingValues(horizontal = 12.dp),
            ) { Text(stringResource(R.string.edit_fragment)) }
        }
        TextButton(
            onClick = { picker.launch(arrayOf("audio/*")) }, enabled = canChoose,
            modifier = Modifier.heightIn(min = 48.dp).testTag("practice_pick_song"),
            contentPadding = PaddingValues(horizontal = 6.dp),
        ) {
            StudioIcon(StudioGlyph.Folder, Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text(stringResource(if (song == null) R.string.choose_song else R.string.replace_song))
        }
        TextButton(
            onClick = {
                val openCatalog = Intent(Intent.ACTION_VIEW, Uri.parse("https://x-minus.pro/"))
                    .addCategory(Intent.CATEGORY_BROWSABLE)
                try {
                    context.startActivity(openCatalog)
                } catch (_: ActivityNotFoundException) {
                    Toast.makeText(context, R.string.no_catalog_browser, Toast.LENGTH_LONG).show()
                }
            },
            enabled = canChoose, modifier = Modifier.testTag("practice_open_xminus"),
            contentPadding = PaddingValues(horizontal = 8.dp),
        ) { Text(stringResource(R.string.open_xminus)) }
        if (song != null) {
            TextButton(
                onClick = controller::useBuiltIn, enabled = canChoose,
                modifier = Modifier.heightIn(min = 48.dp).testTag("practice_builtin"),
                contentPadding = PaddingValues(horizontal = 6.dp),
            ) { Text(stringResource(R.string.use_exercise)) }
        }
    }
    if (editing && song != null) {
        FragmentDialog(state.startMs, state.endMs, song.durationMs,
            hasTakes = state.takes.isNotEmpty(), dismiss = { editing = false },
            apply = { start, end ->
                editing = false
                if (start != state.startMs || end != state.endMs) controller.selectSegment(context, start, end)
            })
    }
}

internal fun timestamp(ms: Long): String {
    val seconds = ms / 1000 % 60
    val fraction = (ms % 1000).toString().padStart(3, '0').trimEnd('0').ifEmpty { "0" }
    return "${ms / 60_000}:${seconds.toString().padStart(2, '0')}.${fraction}"
}

private val timePattern = Regex("""(?:(\d+):)?(\d+)(?:[.,](\d{1,3}))?""")

// Accept both a position on the song clock and a number of seconds.
internal fun parseTimestamp(text: String): Long? {
    val parts = timePattern.matchEntire(text.trim())?.groupValues ?: return null
    val minutes = (parts[1].ifEmpty { "0" }).toLongOrNull() ?: return null
    val seconds = parts[2].toLongOrNull() ?: return null
    if (parts[1].isNotEmpty() && seconds >= 60) return null
    return try {
        Math.addExact(Math.addExact(Math.multiplyExact(minutes, 60_000L), Math.multiplyExact(seconds, 1000L)),
            parts[3].padEnd(3, '0').toLong())
    } catch (_: ArithmeticException) {
        null
    }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun FragmentDialog(
    initialStart: Long, initialEnd: Long, duration: Long, hasTakes: Boolean,
    dismiss: () -> Unit, apply: (Long, Long) -> Unit,
) {
    var startText by rememberSaveable { mutableStateOf(timestamp(initialStart)) }
    var endText by rememberSaveable { mutableStateOf(timestamp(initialEnd)) }
    val minLength = minOf(duration, PhraseExercise.MIN_SEGMENT_MS)
    val maxLength = minOf(duration, PhraseExercise.MAX_SEGMENT_MS)
    val lastStart = duration - minLength
    val start = parseTimestamp(startText)?.takeIf { it in 0L..lastStart }
    val lower = (start ?: initialStart) + minLength
    val upper = minOf(duration, (start ?: initialStart) + maxLength)
    val end = parseTimestamp(endText)?.takeIf { it in lower..upper }
    val changeStart = { ms: Long ->
        val previousLength = (end ?: initialEnd) - (start ?: initialStart)
        startText = timestamp(ms)
        val oldEnd = parseTimestamp(endText)
        if (oldEnd == null || oldEnd !in (ms + minLength)..minOf(duration, ms + maxLength)) {
            endText = timestamp((ms + previousLength.coerceIn(minLength, maxLength)).coerceAtMost(duration))
        }
    }
    AlertDialog(
        onDismissRequest = dismiss,
        modifier = Modifier.semantics { testTagsAsResourceId = true },
        title = { Text(stringResource(R.string.edit_fragment)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(stringResource(R.string.fragment_limits, timestamp(duration)),
                    style = MaterialTheme.typography.bodySmall)
                TimeControl("fragment_start", stringResource(R.string.fragment_start), startText,
                    { startText = it }, start ?: initialStart, 0L, lastStart, start == null, changeStart)
                TimeControl("fragment_end", stringResource(R.string.fragment_end), endText,
                    { endText = it }, end ?: initialEnd.coerceIn(lower, upper), lower, upper, end == null,
                    { endText = timestamp(it) })
                if (hasTakes && (start != initialStart || end != initialEnd)) {
                    Text(stringResource(R.string.fragment_new_takes), style = MaterialTheme.typography.bodySmall)
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { if (start != null && end != null) apply(start, end) },
                enabled = start != null && end != null, modifier = Modifier.testTag("fragment_apply")) {
                Text(stringResource(R.string.fragment_apply))
            }
        },
        dismissButton = { TextButton(onClick = dismiss) { Text(stringResource(android.R.string.cancel)) } },
    )
}

@Composable
private fun TimeControl(
    tag: String, label: String, text: String, editText: (String) -> Unit, ms: Long,
    low: Long, high: Long, error: Boolean, move: (Long) -> Unit,
) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        val minus = stringResource(R.string.time_earlier, label)
        val plus = stringResource(R.string.time_later, label)
        OutlinedTextField(value = text, onValueChange = editText, label = { Text(label) }, singleLine = true,
            isError = error, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
            modifier = Modifier.weight(1f).testTag(tag + "_time"))
        IconButton(onClick = { move((ms - 100).coerceIn(low, high)) }, enabled = ms > low,
            modifier = Modifier.testTag(tag + "_minus").semantics { contentDescription = minus }) { Text("−") }
        IconButton(onClick = { move((ms + 100).coerceIn(low, high)) }, enabled = ms < high,
            modifier = Modifier.testTag(tag + "_plus").semantics { contentDescription = plus }) { Text("+") }
    }
    val span = high - low
    Slider(
        value = if (span > 0) ((ms - low).toFloat() / span).coerceIn(0f, 1f) else 0f,
        onValueChange = { fraction ->
            val rawMs = low + (fraction.toDouble() * span).roundToLong()
            move((100 * (rawMs / 100.0).roundToLong()).coerceIn(low, high))
        },
        enabled = span > 0,
        modifier = Modifier.fillMaxWidth().testTag(tag + "_slider").semantics { contentDescription = label },
    )
}
