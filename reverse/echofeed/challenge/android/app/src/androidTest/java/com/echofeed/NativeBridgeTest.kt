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
            "c34bb39061b67939fcd7f45e41f5f74181c1dbda62f59c9787911ecbcd294a34",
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
        assertEquals(
            "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
            proof,
        )
    }
}
