package com.echofeed.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.echofeed.BuildConfig
import com.echofeed.data.Api
import com.echofeed.data.LoginRequest
import com.echofeed.data.RegisterRequest
import com.echofeed.data.Session
import kotlinx.coroutines.launch

@Composable
fun EchoFeedApp() {
    var loggedIn by remember { mutableStateOf(Session.isLoggedIn()) }
    if (loggedIn) {
        MainScreen(onLoggedOut = {
            Session.clear()
            loggedIn = false
        })
    } else {
        LoginScreen(onLoggedIn = { loggedIn = true })
    }
}

@Composable
private fun LoginScreen(onLoggedIn: () -> Unit) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("echofeed", 0) }
    var baseUrl by remember {
        mutableStateOf(prefs.getString("base_url", BuildConfig.DEFAULT_API_BASE) ?: BuildConfig.DEFAULT_API_BASE)
    }
    var teamToken by remember { mutableStateOf(prefs.getString("team_token", "") ?: "") }
    var username by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var registerMode by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                text = "EchoFeed",
                color = MaterialTheme.colorScheme.onBackground,
                fontSize = 38.sp,
                fontWeight = FontWeight.Light,
                letterSpacing = 1.sp,
            )
            Spacer(Modifier.height(8.dp))
            Text(
                text = "A small social feed for the team.",
                color = MaterialTheme.colorScheme.secondary,
                fontFamily = FontFamily.Monospace,
                fontSize = 12.sp,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(32.dp))

            OutlinedTextField(
                value = baseUrl,
                onValueChange = { baseUrl = it },
                label = { Text("API base URL") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = teamToken,
                onValueChange = { teamToken = it },
                label = { Text("Competition team token") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = username,
                onValueChange = { username = it },
                label = { Text("Username") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            if (registerMode) {
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("Email") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("Password") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                modifier = Modifier.fillMaxWidth(),
            )

            Spacer(Modifier.height(22.dp))
            Button(
                onClick = {
                    if (busy) return@Button
                    if (baseUrl.isBlank() || teamToken.isBlank() || username.isBlank() || password.isBlank()) {
                        error = "Fill in the server, team token, username, and password."
                        return@Button
                    }
                    if (registerMode && email.isBlank()) {
                        error = "Enter an email to create an account."
                        return@Button
                    }
                    busy = true
                    error = ""
                    scope.launch {
                        try {
                            Api.configure(baseUrl, teamToken)
                            val response = if (registerMode) {
                                Api.service.register(
                                    RegisterRequest(
                                        username = username.trim().lowercase(),
                                        email = email.trim().lowercase(),
                                        password = password,
                                    ),
                                )
                            } else {
                                Api.service.login(
                                    LoginRequest(
                                        username = username.trim().lowercase(),
                                        password = password,
                                    ),
                                )
                            }
                            Session.apply(response)
                            prefs.edit()
                                .putString("base_url", baseUrl.trim())
                                .putString("team_token", teamToken.trim())
                                .apply()
                            onLoggedIn()
                        } catch (throwable: Throwable) {
                            error = friendlyError(throwable)
                        } finally {
                            busy = false
                        }
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = MaterialTheme.colorScheme.primary,
                    contentColor = MaterialTheme.colorScheme.onPrimary,
                ),
            ) {
                Text(
                    text = if (busy) "WORKING..." else if (registerMode) "CREATE ACCOUNT" else "LOG IN",
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 2.sp,
                )
            }
            Spacer(Modifier.height(6.dp))
            TextButton(onClick = { registerMode = !registerMode; error = "" }) {
                Text(if (registerMode) "I already have an account" else "Create an account")
            }
            if (error.isNotBlank()) {
                Spacer(Modifier.height(10.dp))
                Text(
                    text = error,
                    color = MaterialTheme.colorScheme.error,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp,
                    textAlign = TextAlign.Center,
                )
            }
            Spacer(Modifier.height(20.dp))
            Text(
                text = "Paste the team token shown in your competition dashboard.",
                color = MaterialTheme.colorScheme.secondary,
                fontSize = 11.sp,
                textAlign = TextAlign.Center,
            )
        }
    }
}
