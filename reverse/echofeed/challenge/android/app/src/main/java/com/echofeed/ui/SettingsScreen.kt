package com.echofeed.ui

import android.widget.Toast
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.echofeed.data.Api
import com.echofeed.data.ChangePasswordRequest
import com.echofeed.data.RefreshRequest
import com.echofeed.data.Session
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(modifier: Modifier = Modifier, onLoggedOut: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val user = Session.user
    var currentPassword by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var status by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    Column(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
    ) {
        Text(
            text = "Settings",
            color = MaterialTheme.colorScheme.onBackground,
            fontSize = 26.sp,
            fontWeight = FontWeight.Light,
        )
        Spacer(Modifier.height(12.dp))
        Text(
            text = "@${user?.username ?: "unknown"}",
            color = MaterialTheme.colorScheme.primary,
            fontFamily = FontFamily.Monospace,
            fontSize = 15.sp,
        )
        Text(
            text = user?.email ?: "",
            color = MaterialTheme.colorScheme.secondary,
            fontFamily = FontFamily.Monospace,
            fontSize = 12.sp,
        )
        Spacer(Modifier.height(18.dp))
        HorizontalDivider(color = MaterialTheme.colorScheme.surface)
        Spacer(Modifier.height(14.dp))

        Text("Change password", color = MaterialTheme.colorScheme.onBackground, fontSize = 16.sp)
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = currentPassword,
            onValueChange = { currentPassword = it },
            label = { Text("Current password") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = newPassword,
            onValueChange = { newPassword = it },
            label = { Text("New password") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(8.dp))
        Button(
            onClick = {
                if (busy) return@Button
                busy = true
                scope.launch {
                    try {
                        Api.service.changePassword(ChangePasswordRequest(currentPassword, newPassword))
                        currentPassword = ""
                        newPassword = ""
                        status = "Password changed."
                        error = ""
                    } catch (throwable: Throwable) {
                        error = friendlyError(throwable)
                    } finally {
                        busy = false
                    }
                }
            },
        ) {
            Text("Update password")
        }

        Spacer(Modifier.height(20.dp))
        HorizontalDivider(color = MaterialTheme.colorScheme.surface)
        Spacer(Modifier.height(14.dp))
        Text("Session", color = MaterialTheme.colorScheme.onBackground, fontSize = 16.sp)
        Spacer(Modifier.height(8.dp))
        Button(
            onClick = {
                scope.launch {
                    try {
                        val refreshed = Api.service.refresh(RefreshRequest(Session.refreshToken))
                        Session.apply(refreshed)
                        status = "Session refreshed."
                        error = ""
                    } catch (throwable: Throwable) {
                        error = friendlyError(throwable)
                    }
                }
            },
        ) {
            Text("Refresh session")
        }
        Spacer(Modifier.height(6.dp))
        TextButton(
            onClick = {
                Toast.makeText(context, "The legacy archive import is retired.", Toast.LENGTH_SHORT).show()
            },
        ) {
            Text("Legacy migration (retired)")
        }

        if (status.isNotBlank()) {
            Text(status, color = MaterialTheme.colorScheme.primary, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
        }
        if (error.isNotBlank()) {
            Text(error, color = MaterialTheme.colorScheme.error, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
        }

        Spacer(Modifier.height(20.dp))
        HorizontalDivider(color = MaterialTheme.colorScheme.surface)
        Spacer(Modifier.height(14.dp))
        Text(
            text = "API: ${Api.baseUrl}",
            color = MaterialTheme.colorScheme.secondary,
            fontFamily = FontFamily.Monospace,
            fontSize = 10.sp,
        )
        Spacer(Modifier.height(12.dp))
        Button(
            onClick = {
                scope.launch {
                    runCatching { Api.service.logout(RefreshRequest(Session.refreshToken)) }
                    Session.clear()
                    onLoggedOut()
                }
            },
        ) {
            Text("Log out")
        }
    }
}
