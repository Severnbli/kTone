package dev.severnbli.ktone.nativeapp

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal val StudioInk = Color(0xFF19343E)
internal val StudioPhosphor = Color(0xFFA5E9C7)
internal val StudioRecordColor = Color(0xFFAE452F)

private val paper = lightColorScheme(
    primary = Color(0xFF205568), onPrimary = Color.White,
    primaryContainer = Color(0xFFD9E8EC), onPrimaryContainer = StudioInk,
    secondary = Color(0xFF13765B), onSecondary = Color.White,
    secondaryContainer = Color(0xFFDDEBE3), onSecondaryContainer = Color(0xFF174B3D),
    tertiary = Color(0xFF9A531B), onTertiary = Color.White,
    tertiaryContainer = Color(0xFFF9E1C9), onTertiaryContainer = Color(0xFF673207),
    background = Color(0xFFF7F5EF), onBackground = Color(0xFF182E35),
    surface = Color(0xFFFFFDF8), onSurface = Color(0xFF182E35),
    surfaceVariant = Color(0xFFE6E9E2), onSurfaceVariant = Color(0xFF526265),
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color(0xFFF2F1EA),
    surfaceContainer = Color(0xFFEBECE6), surfaceContainerHigh = Color(0xFFE2E7E1),
    surfaceContainerHighest = Color(0xFFDBE1DB), surfaceTint = Color(0xFF205568),
    outline = Color(0xFF6D7A7A), outlineVariant = Color(0xFFC5CEC8),
    error = Color(0xFFA73729), errorContainer = Color(0xFFFFDAD2), onErrorContainer = Color(0xFF612018),
)
private val dusk = darkColorScheme(
    primary = Color(0xFF96CEE1), onPrimary = Color(0xFF0B3544),
    primaryContainer = Color(0xFF264955), onPrimaryContainer = Color(0xFFD6EEF6),
    secondary = Color(0xFF8DDABE), onSecondary = Color(0xFF073A2B),
    secondaryContainer = Color(0xFF25493B), onSecondaryContainer = Color(0xFFBCEFD6),
    tertiary = Color(0xFFF0B784), onTertiary = Color(0xFF472A13),
    tertiaryContainer = Color(0xFF583C2B), onTertiaryContainer = Color(0xFFFFE1C8),
    background = Color(0xFF101C21), onBackground = Color(0xFFE8EEE8),
    surface = Color(0xFF1A2B30), onSurface = Color(0xFFE8EEE8),
    surfaceVariant = Color(0xFF293C40), onSurfaceVariant = Color(0xFFB2C2C1),
    surfaceContainerLowest = Color(0xFF0C171C), surfaceContainerLow = Color(0xFF172529),
    surfaceContainer = Color(0xFF213338), surfaceContainerHigh = Color(0xFF293E43),
    surfaceContainerHighest = Color(0xFF34494C), surfaceTint = Color(0xFF96CEE1),
    outline = Color(0xFF8A9C9C), outlineVariant = Color(0xFF43595D),
)

private val studioType = Typography(
    headlineMedium = TextStyle(fontFamily = FontFamily.Serif, fontWeight = FontWeight.Medium,
        fontSize = 34.sp, lineHeight = 39.sp, letterSpacing = (-1.2).sp),
    titleLarge = TextStyle(fontFamily = FontFamily.Serif, fontWeight = FontWeight.Medium,
        fontSize = 24.sp, lineHeight = 29.sp, letterSpacing = (-0.6).sp),
    titleMedium = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 17.sp, lineHeight = 22.sp),
    labelLarge = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 18.sp),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp),
)
@Composable
internal fun StudioTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) dusk else paper, typography = studioType,
        shapes = Shapes(small = RoundedCornerShape(8.dp), medium = RoundedCornerShape(14.dp),
            large = RoundedCornerShape(20.dp))) {
        CompositionLocalProvider(LocalContentColor provides MaterialTheme.colorScheme.onBackground, content = content)
    }
}

internal enum class StudioGlyph { Play, Stop, Record, Loop, Tuner, Practice, History, Mic, Back, Folder, Check, Wave, Chevron }

/** The icons share a 24-unit stroke grid with the dial and transport. Labels live on the controls. */
@Composable
internal fun StudioIcon(kind: StudioGlyph, modifier: Modifier = Modifier, tint: Color = LocalContentColor.current) {
    Canvas(modifier.size(22.dp)) {
        val u = size.minDimension / 24f
        fun p(x: Float, y: Float) = Offset((size.width - 24 * u) / 2 + x * u, (size.height - 24 * u) / 2 + y * u)
        fun line(x: Int, y: Int, a: Int, b: Int) =
            drawLine(tint, p(x.toFloat(), y.toFloat()), p(a.toFloat(), b.toFloat()), 1.8f * u, StrokeCap.Round)
        fun arc(x: Int, y: Int, w: Int, h: Int, start: Float, sweep: Float) =
            drawArc(tint, start, sweep, false, p(x.toFloat(), y.toFloat()), Size(w * u, h * u),
                style = Stroke(1.8f * u, cap = StrokeCap.Round))
        when (kind) {
            StudioGlyph.Tuner -> {
                line(7, 3, 7, 10); line(17, 3, 17, 10)
                arc(7, 5, 10, 10, 0f, 180f); line(12, 15, 12, 21)
            }
            StudioGlyph.Play -> {
                val triangle = Path().apply {
                    val a = p(7f, 4f); val b = p(20f, 12f); val c = p(7f, 20f)
                    moveTo(a.x, a.y); lineTo(b.x, b.y); lineTo(c.x, c.y); close()
                }
                drawPath(triangle, tint)
            }
            StudioGlyph.Stop -> drawRoundRect(tint, p(5f, 5f), Size(14 * u, 14 * u),
                androidx.compose.ui.geometry.CornerRadius(2 * u))
            StudioGlyph.Record -> drawCircle(tint, 7 * u, p(12f, 12f))
            StudioGlyph.Loop -> {
                line(4, 14, 4, 8); line(4, 8, 19, 8); line(16, 5, 19, 8); line(16, 11, 19, 8)
                line(20, 11, 20, 17); line(20, 17, 5, 17); line(8, 14, 5, 17); line(8, 20, 5, 17)
            }
            StudioGlyph.Practice, StudioGlyph.Wave -> {
                line(3, 11, 3, 14); line(7, 7, 7, 17); line(12, 3, 12, 21)
                line(17, 6, 17, 17); line(21, 10, 21, 13)
            }
            StudioGlyph.History -> {
                arc(4, 4, 16, 16, 200f, 320f); line(3, 4, 3, 9); line(3, 9, 8, 9)
                line(12, 7, 12, 12); line(12, 12, 16, 14)
            }
            StudioGlyph.Mic -> {
                arc(9, 2, 6, 6, 180f, 180f); line(9, 5, 9, 11); line(15, 5, 15, 11)
                arc(9, 8, 6, 6, 0f, 180f); arc(5, 4, 14, 14, 0f, 180f)
                line(12, 18, 12, 22); line(9, 22, 15, 22)
            }
            StudioGlyph.Back -> { line(4, 12, 20, 12); line(4, 12, 10, 6); line(4, 12, 10, 18) }
            StudioGlyph.Folder -> {
                line(3, 6, 9, 6); line(9, 6, 12, 9); line(12, 9, 21, 9)
                line(21, 9, 21, 19); line(21, 19, 3, 19); line(3, 19, 3, 6)
            }
            StudioGlyph.Check -> { line(4, 12, 9, 17); line(9, 17, 20, 6) }
            StudioGlyph.Chevron -> { line(9, 6, 15, 12); line(15, 12, 9, 18) }
        }
    }
}

@Composable
internal fun StudioHeading(title: String, trailing: (@Composable () -> Unit)? = null) {
    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            StudioIcon(StudioGlyph.Wave, Modifier.size(21.dp), colors.primary)
            Text(stringResource(R.string.app_name), color = colors.onBackground, fontSize = 16.sp,
                letterSpacing = (-0.5).sp, fontWeight = FontWeight.ExtraBold)
            Spacer(Modifier.weight(1f))
            trailing?.invoke()
        }
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineMedium,
            color = colors.onBackground)
    }
}
