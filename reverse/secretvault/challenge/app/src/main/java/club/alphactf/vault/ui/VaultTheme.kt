package club.alphactf.vault.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val VaultColors = darkColorScheme(
    primary = Color(0xFF7DD3FC),
    onPrimary = Color(0xFF06121B),
    secondary = Color(0xFF94A3B8),
    background = Color(0xFF070A0F),
    onBackground = Color(0xFFE2E8F0),
    surface = Color(0xFF0D131C),
    onSurface = Color(0xFFE2E8F0),
    error = Color(0xFFF87171),
)

@Composable
fun VaultTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = VaultColors, content = content)
}
