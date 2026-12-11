package com.echofeed.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import com.echofeed.data.ConversationDto
import com.echofeed.data.MessageDto
import com.echofeed.data.SendMessageRequest
import com.echofeed.data.Session
import kotlinx.coroutines.launch

@Composable
fun MessagesScreen(modifier: Modifier = Modifier) {
    var conversations by remember { mutableStateOf<List<ConversationDto>>(emptyList()) }
    var selected by remember { mutableStateOf<ConversationDto?>(null) }
    var messages by remember { mutableStateOf<List<MessageDto>>(emptyList()) }
    var body by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()

    fun loadConversations() {
        scope.launch {
            try {
                conversations = Api.service.conversations().conversations
                error = ""
            } catch (throwable: Throwable) {
                error = friendlyError(throwable)
            }
        }
    }

    fun openConversation(conversation: ConversationDto) {
        selected = conversation
        scope.launch {
            try {
                messages = Api.service.messages(conversation.id).messages
                error = ""
            } catch (throwable: Throwable) {
                error = friendlyError(throwable)
            }
        }
    }

    LaunchedEffect(Unit) { loadConversations() }
    LaunchedEffect(messages.size) {
        if (messages.isNotEmpty()) {
            listState.animateScrollToItem(messages.size - 1)
        }
    }

    Column(modifier = modifier.fillMaxSize().padding(16.dp)) {
        Text(
            text = "Messages",
            color = MaterialTheme.colorScheme.onBackground,
            fontSize = 26.sp,
            fontWeight = FontWeight.Light,
        )
        if (error.isNotBlank()) {
            Text(error, color = MaterialTheme.colorScheme.error, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
        }
        Spacer(Modifier.height(8.dp))
        val conversation = selected
        if (conversation == null) {
            LazyColumn(modifier = Modifier.fillMaxSize()) {
                items(conversations, key = { it.id }) { item ->
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .clickable { openConversation(item) }
                            .padding(vertical = 12.dp),
                    ) {
                        Text(
                            text = "@${item.otherUsername}",
                            color = MaterialTheme.colorScheme.primary,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 13.sp,
                        )
                        Text(
                            text = item.lastMessage,
                            color = MaterialTheme.colorScheme.secondary,
                            fontSize = 13.sp,
                            maxLines = 1,
                        )
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.surface)
                }
            }
        } else {
            TextButton(onClick = { selected = null; loadConversations() }) { Text("< Back") }
            Text(
                text = "@${conversation.otherUsername}",
                color = MaterialTheme.colorScheme.onBackground,
                fontFamily = FontFamily.Monospace,
                fontSize = 15.sp,
            )
            LazyColumn(state = listState, modifier = Modifier.weight(1f).fillMaxWidth()) {
                items(messages, key = { it.id }) { message ->
                    MessageBubble(message)
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = body,
                    onValueChange = { body = it },
                    placeholder = { Text("Message") },
                    modifier = Modifier.weight(1f),
                    singleLine = true,
                )
                Spacer(Modifier.width(8.dp))
                Button(
                    onClick = {
                        if (busy || body.isBlank()) return@Button
                        busy = true
                        scope.launch {
                            try {
                                Api.service.sendMessage(conversation.id, SendMessageRequest(body.trim()))
                                body = ""
                                messages = Api.service.messages(conversation.id).messages
                                error = ""
                            } catch (throwable: Throwable) {
                                error = friendlyError(throwable)
                            } finally {
                                busy = false
                            }
                        }
                    },
                ) {
                    Text("Send")
                }
            }
        }
    }
}

@Composable
private fun MessageBubble(message: MessageDto) {
    val mine = message.senderId == Session.user?.id
    Box(
        modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
        contentAlignment = if (mine) Alignment.CenterEnd else Alignment.CenterStart,
    ) {
        Text(
            text = message.body,
            color = if (mine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
            fontSize = 14.sp,
            modifier = Modifier
                .background(
                    color = if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface,
                    shape = RoundedCornerShape(8.dp),
                )
                .padding(horizontal = 10.dp, vertical = 7.dp),
        )
    }
}
