package com.echofeed

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.echofeed.session.SessionCodeBridge
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NativeBridgeTest {
    @Test
    fun sessionCodeMatchesVector() {
        assertEquals(
            "2cd1f0c2e888aa4a98d72be19122a04f91e873c46a0856f5ab06f2370c783d07",
            SessionCodeBridge.deriveSessionCode("alice"),
        )
    }

    @Test
    fun sessionCodeIsCaseInsensitive() {
        assertEquals(
            SessionCodeBridge.deriveSessionCode("alice"),
            SessionCodeBridge.deriveSessionCode("ALICE"),
        )
    }
}
