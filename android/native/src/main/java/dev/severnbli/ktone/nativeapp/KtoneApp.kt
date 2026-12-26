package dev.severnbli.ktone.nativeapp

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val night = darkColorScheme(
    primary = Color(0xFFC8ADFF), onPrimary = Color(0xFF29124B),
    secondary = Color(0xFF57DDBE), tertiary = Color(0xFFFFBB6B),
    background = Color(0xFF0B0918), onBackground = Color(0xFFF5F3FF),
    surface = Color(0xFF17132B), onSurface = Color(0xFFF5F3FF),
    onSurfaceVariant = Color(0xFFBBB3D0), outlineVariant = Color(0xFF3C3451),
)
private val day = lightColorScheme(
    primary = Color(0xFF6237AC), onPrimary = Color.White,
    secondary = Color(0xFF00745D), tertiary = Color(0xFF985000),
    background = Color(0xFFF5F3FB), onBackground = Color(0xFF1D172B),
    surface = Color.White, onSurface = Color(0xFF1D172B),
    onSurfaceVariant = Color(0xFF605971), outlineVariant = Color(0xFFDBD5E6),
)

@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun KtoneApp(
    controller: AudioController,
    withMicrophone: (() -> Unit) -> Unit,
    openAppSettings: () -> Unit,
) {
    var practice by rememberSaveable { mutableStateOf(false) }
    val exitPractice = {
        controller.clearPractice()
        practice = false
    }
    BackHandler(enabled = practice, onBack = exitPractice)
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) night else day) {
        Box(
            Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)
                .safeDrawingPadding().semantics { testTagsAsResourceId = true },
            contentAlignment = Alignment.TopCenter,
        ) {
            // Each screen starts at the top and can scroll in landscape or with large text.
            key(practice) {
                val state = controller.state
                Column(Modifier.widthIn(max = 840.dp).fillMaxSize()) {
                    Column(
                        modifier = Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        Header(practice) {
                            if (practice) {
                                exitPractice()
                            } else {
                                controller.stop()
                                practice = true
                            }
                        }
                        Text(
                            stringResource(if (practice) R.string.repeat_phrase else R.string.voice_tuner),
                            modifier = Modifier.semantics { heading() },
                            color = MaterialTheme.colorScheme.onBackground,
                            style = MaterialTheme.typography.headlineMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        if (state.error != null) AudioError(state.error, openAppSettings)
                        if (practice) PracticeScreen(state, controller) else TunerScreen(state)
                    }
                    Column(
                        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        if (practice) {
                            PracticeActions(state, controller) {
                                withMicrophone {
                                    if (practice && controller.state.phase == AudioPhase.IDLE) controller.recordTake()
                                }
                            }
                        } else {
                            val active = state.phase == AudioPhase.TUNER
                            Button(
                                onClick = {
                                    if (active) {
                                        controller.stop()
                                    } else {
                                        withMicrophone {
                                            if (!practice && controller.state.phase == AudioPhase.IDLE) controller.startTuner()
                                        }
                                    }
                                },
                                modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).testTag("tuner_toggle"),
                            ) {
                                Text(stringResource(if (active) R.string.tuner_stop else R.string.tuner_start))
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Header(practice: Boolean, navigate: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(Color(0xFF1E0B49)),
            contentAlignment = Alignment.Center,
        ) {
            Image(
                painterResource(R.drawable.launcher_foreground), null,
                Modifier.fillMaxSize().scale(1.3f),
            )
        }
        Spacer(Modifier.width(10.dp))
        Text(
            stringResource(R.string.app_name), Modifier.weight(1f),
            color = MaterialTheme.colorScheme.onBackground, fontWeight = FontWeight.ExtraBold,
            fontSize = 24.sp, letterSpacing = (-1).sp,
        )
        OutlinedButton(
            onClick = navigate,
            modifier = Modifier.testTag(if (practice) "practice_exit" else "open_practice"),
        ) {
            Text(stringResource(if (practice) R.string.back_to_tuner else R.string.repeat_phrase))
        }
    }
}

@Composable
internal fun Panel(content: @Composable ColumnScope.() -> Unit) {
    Surface(
        modifier = Modifier.fillMaxWidth(), color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(22.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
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
