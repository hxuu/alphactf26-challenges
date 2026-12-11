package com.echofeed.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val EchoColors = darkColorScheme(
    primary = Color(0xFF5EEAD4),
    onPrimary = Color(0xFF042F2E),
    secondary = Color(0xFF94A3B8),
    background = Color(0xFF061017),
    onBackground = Color(0xFFE2E8F0),
    surface = Color(0xFF0D1B24),
    onSurface = Color(0xFFE2E8F0),
    error = Color(0xFFF87171),
)

@Composable
fun EchoFeedTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = EchoColors, content = content)
}
