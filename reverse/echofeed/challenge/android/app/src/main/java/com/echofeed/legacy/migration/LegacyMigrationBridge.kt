package com.echofeed.legacy.migration

object LegacyMigrationBridge {
    init {
        System.loadLibrary("echofeed_legacy")
    }

    external fun deriveEnvelopeKey(): ByteArray

    external fun makeRecoveryProof(seed: ByteArray, accountUuid: String, utcDay: String): String

    fun warmUp() {
        // Loads the native library during normal application startup. The
        // legacy repository remains dormant and is not reachable from the UI.
    }
}
