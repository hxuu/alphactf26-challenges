package club.alphactf.vault.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import club.alphactf.vault.VaultRepository

@Composable
fun VaultScreen() {
    val context = LocalContext.current
    var status by remember { mutableStateOf("") }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .padding(horizontal = 32.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            LockGlyph()
            Spacer(Modifier.height(30.dp))
            Text(
                text = "Vault",
                color = MaterialTheme.colorScheme.onBackground,
                fontSize = 34.sp,
                fontWeight = FontWeight.Light,
                letterSpacing = 1.sp,
            )
            Spacer(Modifier.height(12.dp))
            Text(
                text = "VAULT LOCKED",
                color = MaterialTheme.colorScheme.secondary,
                fontFamily = FontFamily.Monospace,
                fontSize = 12.sp,
                letterSpacing = 3.sp,
            )
            Spacer(Modifier.height(54.dp))
            Button(
                onClick = {
                    runCatching { VaultRepository.openVault(context) }
                    status = "Unable to open vault."
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
                shape = RoundedCornerShape(4.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = MaterialTheme.colorScheme.surface,
                    contentColor = MaterialTheme.colorScheme.primary,
                ),
            ) {
                Text(
                    text = "OPEN VAULT",
                    fontFamily = FontFamily.Monospace,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 2.sp,
                )
            }
            Spacer(Modifier.height(24.dp))
            Text(
                text = status,
                color = MaterialTheme.colorScheme.secondary,
                fontFamily = FontFamily.Monospace,
                fontSize = 12.sp,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
private fun LockGlyph() {
    val accent = MaterialTheme.colorScheme.primary
    Canvas(Modifier.size(76.dp)) {
        val width = size.width
        val height = size.height
        val stroke = 2.5.dp.toPx()

        drawRoundRect(
            color = accent,
            topLeft = Offset(width * 0.20f, height * 0.44f),
            size = Size(width * 0.60f, height * 0.44f),
            cornerRadius = CornerRadius(width * 0.08f),
            style = Stroke(width = stroke),
        )
        drawArc(
            color = accent,
            startAngle = 180f,
            sweepAngle = 180f,
            useCenter = false,
            topLeft = Offset(width * 0.31f, height * 0.13f),
            size = Size(width * 0.38f, height * 0.48f),
            style = Stroke(width = stroke),
        )
        drawCircle(
            color = accent,
            radius = width * 0.035f,
            center = Offset(width * 0.50f, height * 0.62f),
        )
        drawLine(
            color = accent,
            start = Offset(width * 0.50f, height * 0.66f),
            end = Offset(width * 0.50f, height * 0.76f),
            strokeWidth = stroke,
        )
    }
}
