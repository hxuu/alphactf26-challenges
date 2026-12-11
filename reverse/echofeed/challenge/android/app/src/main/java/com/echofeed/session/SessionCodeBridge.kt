package com.echofeed.session

object SessionCodeBridge {
    init {
        System.loadLibrary("echofeed_legacy")
    }

    external fun deriveSessionCode(username: String): String

    fun warmUp() {
        // Loads the native library during normal application startup.
    }
}
