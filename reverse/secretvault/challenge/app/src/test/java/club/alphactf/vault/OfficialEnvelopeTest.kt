package club.alphactf.vault

import club.alphactf.vault.crypto.DecoderBank
import club.alphactf.vault.crypto.VaultRecord
import club.alphactf.vault.crypto.VaultRuntime
import org.junit.Before
import org.junit.Test
import java.io.File
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull

class OfficialEnvelopeTest {
    private lateinit var envelope: ByteArray

    @Before
    fun setUp() {
        VaultRuntime.initialize("club.alphactf.vault")
        envelope = File("src/main/assets/vault.dat").readBytes()
    }

    @Test
    fun releaseSurfaceHasExactlyOneHundredDecoders() {
        val methods = decoderMethods()
        assertEquals(100, methods.size)
        methods.forEachIndexed { index, method ->
            assertEquals("d%03d".format(index + 1), method.name)
            assertEquals(1, method.parameterCount)
            assertContentEquals(arrayOf(ByteArray::class.java), method.parameterTypes)
            assertEquals(ByteArray::class.java, method.returnType)
        }
    }

    @Test
    fun officialEnvelopeHasExactlyOneValidRecord() {
        var matches = 0
        var matchedMethod = ""
        var matchedRecord: ByteArray? = null

        for (method in decoderMethods()) {
            val input = envelope.copyOf()
            val result = method.invoke(null, input) as ByteArray
            assertEquals(VaultRecord.SIZE, result.size)
            assertContentEquals(envelope, input)
            if (result.startsWithVlt1()) {
                matches++
                matchedMethod = method.name
                matchedRecord = result
            } else {
                assertNotEquals('V'.code.toByte(), result[0])
            }
            assertEquals(
                result.toHex(),
                (method.invoke(null, envelope.copyOf()) as ByteArray).toHex(),
            )
        }

        assertEquals(1, matches)
        assertFalse(matchedMethod.isEmpty())
        val record = VaultRecord.parse(matchedRecord!!)
        assertNotNull(record)

        val flagFile = File("../../flag.txt")
        if (flagFile.isFile) {
            assertEquals(flagFile.readText().trim(), record.flag)
        }
    }

    @Test
    fun malformedEnvelopesReturnNinetySixByteDecoys() {
        val inputs = listOf(
            ByteArray(0),
            ByteArray(1),
            ByteArray(80) { 0x11 },
            ByteArray(177) { 0x22 },
            ByteArray(2048) { (it * 13).toByte() },
        )
        for (method in decoderMethods()) {
            for (input in inputs) {
                val result = method.invoke(null, input.copyOf()) as ByteArray
                assertEquals(VaultRecord.SIZE, result.size)
                assertFalse(result.startsWithVlt1())
            }
        }
    }

    private fun decoderMethods() = DecoderBank::class.java.declaredMethods
        .filter { it.name.matches(Regex("d\\d{3}")) && java.lang.reflect.Modifier.isStatic(it.modifiers) }
        .sortedBy { it.name }

    private fun ByteArray.startsWithVlt1(): Boolean =
        size >= 4 &&
            this[0] == 'V'.code.toByte() &&
            this[1] == 'L'.code.toByte() &&
            this[2] == 'T'.code.toByte() &&
            this[3] == '1'.code.toByte()

    private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }
}
