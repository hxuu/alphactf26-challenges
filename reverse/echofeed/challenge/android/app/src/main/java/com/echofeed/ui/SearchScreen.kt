package com.echofeed.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.echofeed.data.Api
import com.echofeed.data.ProfileResponse
import com.echofeed.data.UserDto
import kotlinx.coroutines.launch

@Composable
fun SearchScreen(modifier: Modifier = Modifier) {
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<UserDto>>(emptyList()) }
    var selected by remember { mutableStateOf<ProfileResponse?>(null) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    fun search() {
        if (query.isBlank() || busy) return
        busy = true
        scope.launch {
            try {
                results = Api.service.search(query.trim()).users
                error = ""
            } catch (throwable: Throwable) {
                error = friendlyError(throwable)
            } finally {
                busy = false
            }
        }
    }

    fun openProfile(handle: String) {
        scope.launch {
            try {
                selected = Api.service.user(handle)
                error = ""
            } catch (throwable: Throwable) {
                error = friendlyError(throwable)
            }
        }
    }

    Column(modifier = modifier.fillMaxSize().padding(16.dp)) {
        Text(
            text = "Search",
            color = MaterialTheme.colorScheme.onBackground,
            fontSize = 26.sp,
            fontWeight = FontWeight.Light,
        )
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Find people") },
                singleLine = true,
                modifier = Modifier.weight(1f),
            )
            Button(onClick = { search() }, modifier = Modifier.padding(start = 8.dp)) {
                Text("Search")
            }
        }
        if (error.isNotBlank()) {
            Text(error, color = MaterialTheme.colorScheme.error, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
        }
        Spacer(Modifier.height(8.dp))

        val profile = selected
        if (profile != null) {
            ProfileView(
                profile = profile,
                onBack = { selected = null },
                onFollowToggle = {
                    scope.launch {
                        try {
                            if (profile.isFollowing) {
                                Api.service.unfollow(profile.user.id)
                            } else {
                                Api.service.follow(profile.user.id)
                            }
                            selected = Api.service.user(profile.user.username)
                        } catch (throwable: Throwable) {
                            error = friendlyError(throwable)
                        }
                    }
                },
            )
        } else {
            LazyColumn(modifier = Modifier.fillMaxSize()) {
                items(results, key = { it.id }) { user ->
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .clickable { openProfile(user.username) }
                            .padding(vertical = 12.dp),
                    ) {
                        Text(
                            text = "@${user.username}",
                            color = MaterialTheme.colorScheme.primary,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 13.sp,
                        )
                        Text(user.bio, color = MaterialTheme.colorScheme.secondary, fontSize = 13.sp)
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.surface)
                }
            }
        }
    }
}

@Composable
private fun ProfileView(
    profile: ProfileResponse,
    onBack: () -> Unit,
    onFollowToggle: () -> Unit,
) {
    Column(modifier = Modifier.fillMaxSize()) {
        TextButton(onClick = onBack) { Text("< Back") }
        Text(
            text = "@${profile.user.username}",
            color = MaterialTheme.colorScheme.onBackground,
            fontSize = 24.sp,
            fontWeight = FontWeight.Light,
        )
        Text(profile.user.bio, color = MaterialTheme.colorScheme.secondary, fontSize = 13.sp)
        Spacer(Modifier.height(4.dp))
        Text(
            text = "${profile.followers} followers  ·  ${profile.following} following",
            color = MaterialTheme.colorScheme.secondary,
            fontFamily = FontFamily.Monospace,
            fontSize = 11.sp,
        )
        Spacer(Modifier.height(10.dp))
        Button(onClick = onFollowToggle) {
            Text(if (profile.isFollowing) "Unfollow" else "Follow")
        }
        Spacer(Modifier.height(10.dp))
        LazyColumn(modifier = Modifier.fillMaxSize()) {
            items(profile.posts, key = { it.id }) { post ->
                Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
                    Text(post.body, color = MaterialTheme.colorScheme.onBackground, fontSize = 14.sp)
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.surface)
            }
        }
    }
}
