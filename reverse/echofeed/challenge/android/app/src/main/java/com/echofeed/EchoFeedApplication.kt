package com.echofeed

import android.app.Application
import com.echofeed.legacy.migration.LegacyMigrationBridge

class EchoFeedApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        LegacyMigrationBridge.warmUp()
    }
}
