package com.echofeed.ui

import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier

private enum class Tab { Feed, Search, Messages, Settings }

@Composable
fun MainScreen(onLoggedOut: () -> Unit) {
    var tab by remember { mutableStateOf(Tab.Feed) }
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                NavigationBarItem(
                    selected = tab == Tab.Feed,
                    onClick = { tab = Tab.Feed },
                    icon = { Icon(Icons.Default.Home, contentDescription = null) },
                    label = { Text("Feed") },
                )
                NavigationBarItem(
                    selected = tab == Tab.Search,
                    onClick = { tab = Tab.Search },
                    icon = { Icon(Icons.Default.Search, contentDescription = null) },
                    label = { Text("Search") },
                )
                NavigationBarItem(
                    selected = tab == Tab.Messages,
                    onClick = { tab = Tab.Messages },
                    icon = { Icon(Icons.Default.Email, contentDescription = null) },
                    label = { Text("Messages") },
                )
                NavigationBarItem(
                    selected = tab == Tab.Settings,
                    onClick = { tab = Tab.Settings },
                    icon = { Icon(Icons.Default.Settings, contentDescription = null) },
                    label = { Text("Settings") },
                )
            }
        },
    ) { padding ->
        when (tab) {
            Tab.Feed -> FeedScreen(Modifier.padding(padding))
            Tab.Search -> SearchScreen(Modifier.padding(padding))
            Tab.Messages -> MessagesScreen(Modifier.padding(padding))
            Tab.Settings -> SettingsScreen(Modifier.padding(padding), onLoggedOut)
        }
    }
}
