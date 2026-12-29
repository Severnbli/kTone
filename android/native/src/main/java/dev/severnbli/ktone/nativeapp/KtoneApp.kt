package dev.severnbli.ktone.nativeapp

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

private enum class Page(val label: Int, val icon: StudioGlyph, val tag: String) {
    Tuner(R.string.nav_tuner, StudioGlyph.Tuner, "practice_exit"),
    Phrase(R.string.nav_phrase, StudioGlyph.Practice, "open_practice"),
    History(R.string.practice_history, StudioGlyph.History, "practice_history"),
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun KtoneApp(controller: AudioController, withMicrophone: (() -> Unit) -> Unit, openAppSettings: () -> Unit) {
    var practice by rememberSaveable { mutableStateOf(false) }
    val page = when {
        controller.history.open -> Page.History
        practice -> Page.Phrase
        else -> Page.Tuner
    }
    val navigate: (Page) -> Unit = { target ->
        when {
            target == Page.History && !controller.history.open -> {
                practice = true
                controller.openHistory()
            }
            target != Page.History && (controller.history.open || (target == Page.Phrase) != practice) -> {
                if (controller.history.open) controller.closeHistory() else controller.stop()
                practice = target == Page.Phrase
            }
        }
    }
    BackHandler(enabled = page != Page.Tuner) {
        if (controller.history.open) controller.historyBack() else navigate(Page.Tuner)
    }
    StudioTheme {
        val colors = MaterialTheme.colorScheme
        BoxWithConstraints(Modifier.fillMaxSize().background(colors.background)
            .safeDrawingPadding().semantics { testTagsAsResourceId = true }) {
            val rail = maxWidth >= 640.dp || (maxWidth > maxHeight && maxHeight < 460.dp)
            val navigation: @Composable () -> Unit = {
                ModeNavigation(page, rail, navigate)
            }
            Row(Modifier.fillMaxSize()) {
                if (rail) navigation()
                Column(Modifier.weight(1f).fillMaxHeight(), horizontalAlignment = Alignment.CenterHorizontally) {
                    Box(Modifier.weight(1f).widthIn(max = 900.dp).fillMaxWidth()) {
                        if (page == Page.History) {
                            HistoryScreen(controller)
                        } else {
                            key(page) {
                                val state = controller.state
                                Column(Modifier.fillMaxSize()) {
                                    Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())
                                        .padding(horizontal = 18.dp, vertical = 12.dp),
                                        verticalArrangement = Arrangement.spacedBy(14.dp)) {
                                        StudioHeading(stringResource(if (practice) R.string.repeat_phrase else R.string.voice_tuner))
                                        state.error?.let { AudioError(it, openAppSettings) }
                                        if (practice) PracticeScreen(state, controller) else TunerScreen(state)
                                    }
                                    Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 6.dp)) {
                                        if (practice) {
                                            PracticeActions(state, controller) {
                                                withMicrophone {
                                                    if (practice && !controller.history.open && controller.state.phase == AudioPhase.IDLE) {
                                                        controller.recordTake()
                                                    }
                                                }
                                            }
                                        } else {
                                            val active = state.phase == AudioPhase.TUNER
                                            Button(onClick = {
                                                if (active) controller.stop() else withMicrophone {
                                                    if (!practice && controller.state.phase == AudioPhase.IDLE) controller.startTuner()
                                                }
                                            }, modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp).testTag("tuner_toggle"),
                                                shape = RoundedCornerShape(14.dp),
                                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF245CF8),
                                                    contentColor = Color.White)) {
                                                StudioIcon(if (active) StudioGlyph.Stop else StudioGlyph.Mic, Modifier.size(20.dp))
                                                Spacer(Modifier.width(10.dp))
                                                Text(stringResource(if (active) R.string.tuner_stop else R.string.tuner_start))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if (!rail) navigation()
                }
            }
        }
    }
}

@Composable
private fun ModeNavigation(page: Page, rail: Boolean, navigate: (Page) -> Unit) {
    val colors = MaterialTheme.colorScheme
    val item: @Composable (Page, Modifier) -> Unit = { option, modifier ->
        val selected = page == option
        val ink = if (selected) colors.onPrimaryContainer else colors.onSurfaceVariant
        Column(modifier.clip(RoundedCornerShape(12.dp)).testTag(option.tag)
            .selectable(selected = selected, role = Role.Tab, onClick = { navigate(option) })
            .padding(vertical = 3.dp), horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center) {
            Box(Modifier.size(54.dp, 27.dp).background(if (selected) colors.primaryContainer
                else androidx.compose.ui.graphics.Color.Transparent, RoundedCornerShape(9.dp)),
                contentAlignment = Alignment.Center) {
                StudioIcon(option.icon, Modifier.size(21.dp), ink)
            }
            Text(stringResource(option.label), color = ink, style = MaterialTheme.typography.labelMedium,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium)
        }
    }
    if (rail) {
        val railWidth = if (LocalDensity.current.fontScale > 1.3f) 104.dp else 86.dp
        Column(Modifier.fillMaxHeight().width(railWidth).background(colors.surface)
            .verticalScroll(rememberScrollState()).selectableGroup().padding(horizontal = 4.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Page.entries.forEach { option -> item(option, Modifier.fillMaxWidth().heightIn(min = 60.dp)) }
        }
        VerticalDivider(color = colors.outlineVariant)
    } else {
        HorizontalDivider(color = colors.outlineVariant)
        Row(Modifier.fillMaxWidth().background(colors.surface).selectableGroup().padding(vertical = 3.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Page.entries.forEach { option -> item(option, Modifier.weight(1f).heightIn(min = 52.dp)) }
        }
    }
}

@Composable
private fun AudioError(failure: AudioFailure, openAppSettings: () -> Unit) {
    Surface(color = MaterialTheme.colorScheme.errorContainer, shape = RoundedCornerShape(16.dp)) {
        Column(Modifier.fillMaxWidth().padding(12.dp)) {
            val message = when (failure) {
                AudioFailure.PERMISSION -> R.string.mic_denied
                AudioFailure.INPUT -> R.string.input_failed
                AudioFailure.OUTPUT -> R.string.output_failed
                AudioFailure.SONG -> R.string.song_failed
                AudioFailure.TRANSPOSE -> R.string.transpose_failed
            }
            Text(stringResource(message), Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            if (failure == AudioFailure.PERMISSION) {
                TextButton(onClick = openAppSettings, modifier = Modifier.testTag("permission_settings")) {
                    Text(stringResource(R.string.app_settings))
                }
            }
        }
    }
}
