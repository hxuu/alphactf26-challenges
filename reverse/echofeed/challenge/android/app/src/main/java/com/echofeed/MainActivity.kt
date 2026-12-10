package com.echofeed

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import com.echofeed.ui.EchoFeedApp
import com.echofeed.ui.EchoFeedTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            EchoFeedTheme {
                EchoFeedApp()
            }
        }
    }
}
