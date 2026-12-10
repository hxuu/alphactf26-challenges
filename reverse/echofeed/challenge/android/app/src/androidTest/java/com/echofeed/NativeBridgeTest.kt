package com.echofeed

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.echofeed.legacy.migration.LegacyMigrationBridge
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NativeBridgeTest {
    @Test
    fun deriveEnvelopeKeyMatchesVector() {
        val key = LegacyMigrationBridge.deriveEnvelopeKey()
        assertEquals(
            "cdc7981a8670975510c8eb150ec49f84aa9691f4f91c834aa10231e4c28bd860",
            key.joinToString("") { "%02x".format(it) },
        )
    }

    @Test
    fun recoveryProofMatchesVector() {
        val seed = ByteArray(32) { it.toByte() }
        val proof = LegacyMigrationBridge.makeRecoveryProof(
            seed,
            "12345678-1234-4234-8234-123456789abc",
            "2026-12-10",
        )
        assertEquals("aDaKWVkhmXLFbjOwN6-KAHXaybw38Lf8XKpPnVyvIqk", proof)
    }
}
