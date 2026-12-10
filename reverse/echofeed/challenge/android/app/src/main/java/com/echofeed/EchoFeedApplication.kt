package com.echofeed

import android.app.Application
import com.echofeed.session.SessionCodeBridge

class EchoFeedApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        SessionCodeBridge.warmUp()
    }
}
