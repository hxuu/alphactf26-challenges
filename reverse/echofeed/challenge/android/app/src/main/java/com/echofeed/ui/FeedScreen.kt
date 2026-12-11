package com.echofeed.ui

import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import com.echofeed.data.CreatePostRequest
import com.echofeed.data.PostDto
import kotlinx.coroutines.launch

@Composable
fun FeedScreen(modifier: Modifier = Modifier) {
    var posts by remember { mutableStateOf<List<PostDto>>(emptyList()) }
    var body by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    fun refresh() {
        scope.launch {
            try {
                posts = Api.service.feed().posts
                error = ""
            } catch (throwable: Throwable) {
                error = friendlyError(throwable)
            }
        }
    }

    LaunchedEffect(Unit) { refresh() }

    Column(modifier = modifier.fillMaxSize().padding(16.dp)) {
        Text(
            text = "Feed",
            color = MaterialTheme.colorScheme.onBackground,
            fontSize = 26.sp,
            fontWeight = FontWeight.Light,
        )
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = body,
                onValueChange = { body = it },
                placeholder = { Text("What is happening?") },
                modifier = Modifier.weight(1f),
                singleLine = true,
            )
            Spacer(Modifier.height(0.dp))
            Button(
                onClick = {
                    if (busy || body.isBlank()) return@Button
                    busy = true
                    scope.launch {
                        try {
                            Api.service.createPost(CreatePostRequest(body.trim()))
                            body = ""
                            posts = Api.service.feed().posts
                            error = ""
                        } catch (throwable: Throwable) {
                            error = friendlyError(throwable)
                        } finally {
                            busy = false
                        }
                    }
                },
                modifier = Modifier.padding(start = 8.dp),
            ) {
                Text("Post")
            }
        }
        if (error.isNotBlank()) {
            Text(error, color = MaterialTheme.colorScheme.error, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
        }
        Spacer(Modifier.height(8.dp))
        LazyColumn(modifier = Modifier.fillMaxSize()) {
            items(posts, key = { it.id }) { post ->
                Column(Modifier.fillMaxWidth().padding(vertical = 10.dp)) {
                    Row(horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(
                            text = "@${post.author.username}",
                            color = MaterialTheme.colorScheme.primary,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 12.sp,
                        )
                    }
                    Spacer(Modifier.height(4.dp))
                    Text(post.body, color = MaterialTheme.colorScheme.onBackground, fontSize = 15.sp)
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.surface)
            }
        }
    }
}
