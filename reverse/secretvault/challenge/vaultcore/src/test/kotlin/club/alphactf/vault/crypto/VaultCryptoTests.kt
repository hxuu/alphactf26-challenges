package club.alphactf.vault.crypto

import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class VaultCryptoTests {
    private val flag = "Alphactf{test_vector_0123456789}"

    @BeforeTest
    fun setUp() {
        VaultRuntime.initialize("club.alphactf.vault")
    }

    @Test
    fun hkdfMatchesRfc5869Case1() {
        val ikm = ByteArray(22) { 0x0b }
        val salt = hex("000102030405060708090a0b0c")
        val info = hex("f0f1f2f3f4f5f6f7f8f9")
        val prk = Hkdf.extract(salt, ikm)
        assertEquals(
            "077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5",
            prk.toHex(),
        )
        val okm = Hkdf.expand(prk, info, 42)
        assertEquals(
            "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865",
            okm.toHex(),
        )
    }

    @Test
    fun recordRoundTrip() {
        val record = VaultRecord.build(flag)
        assertEquals(VaultRecord.SIZE, record.size)
        assertEquals("VLT1", String(record.copyOfRange(0, 4), Charsets.US_ASCII))
        val parsed = VaultRecord.parse(record)
        assertNotNull(parsed)
        assertEquals(flag, parsed.flag)
        assertTrue(VaultRecord.validate(record))
    }

    @Test
    fun recordValidationRejectsCorruption() {
        val record = VaultRecord.build(flag)
        val badMagic = record.copyOf().also { it[0] = 'X'.code.toByte() }
        assertFalse(VaultRecord.validate(badMagic))

        val badVersion = record.copyOf().also { it[4] = 2 }
        assertFalse(VaultRecord.validate(badVersion))

        val length = ((record[5].toInt() and 0xff) shl 8) or (record[6].toInt() and 0xff)
        val badDigest = record.copyOf().also { it[7 + length] = (it[7 + length].toInt() xor 1).toByte() }
        assertFalse(VaultRecord.validate(badDigest))

        val badPadding = record.copyOf().also { it[95] = 1 }
        assertFalse(VaultRecord.validate(badPadding))

        val badFlag = VaultRecord.build(flag).copyOf().also { it[7] = 'X'.code.toByte() }
        assertFalse(VaultRecord.validate(badFlag))

        assertFalse(VaultRecord.validate(ByteArray(95)))
        assertFalse(VaultRecord.validate(ByteArray(97)))
    }

    @Test
    fun flagLengthLimitIsEnforced() {
        val tooLong = "Alphactf{" + "a".repeat(55) + "}"
        assertFailsWith<IllegalArgumentException> { VaultRecord.build(tooLong) }
    }

    @Test
    fun recordSupportsTheOrganizerFlagLength() {
        val maxFlag = "Alphactf{" + "a".repeat(46) + "}"
        assertEquals(56, maxFlag.toByteArray(Charsets.UTF_8).size)
        val record = VaultRecord.build(maxFlag)
        assertEquals(maxFlag, VaultRecord.parse(record)?.flag)
        assertEquals(0.toByte(), record[95])
    }

    @Test
    fun recipesAreDeterministicAndUnique() {
        val runtime = VaultRuntime.requireContext()
        val values = (1..100).map { CandidateRecipes.ikm(it, runtime) }
        values.forEach { assertEquals(32, it.size) }
        assertEquals(100, values.map { it.toHex() }.toSet().size)
        assertEquals(values[0].toHex(), CandidateRecipes.ikm(1, runtime).toHex())
        assertEquals(values[66].toHex(), CandidateRecipes.ikm(67, runtime).toHex())
    }

    @Test
    fun correctCandidateReturnsRecordAndOthersReturnDecoys() {
        val runtime = VaultRuntime.requireContext()
        val record = VaultRecord.build(flag)
        val envelope = VaultEnvelope.seal(
            record,
            CandidateRecipes.ikm(67, runtime),
            ByteArray(16) { it.toByte() },
            ByteArray(16) { (0xa0 + it).toByte() },
        )

        var matches = 0
        for (index in 1..100) {
            val input = envelope.copyOf()
            val result = invokeDecoder(index, input)
            assertEquals(VaultRecord.SIZE, result.size)
            assertContentEquals(envelope, input)
            if (result.startsWithVlt1()) {
                matches++
                assertEquals(67, index)
                assertContentEquals(record, result)
                assertEquals(flag, VaultRecord.parse(result)?.flag)
            } else {
                assertNotEquals('V'.code.toByte(), result[0])
            }
            assertEquals(result.toHex(), invokeDecoder(index, envelope.copyOf()).toHex())
        }
        assertEquals(1, matches)
    }

    @Test
    fun malformedInputsNeverThrow() {
        VaultRuntime.initialize("club.alphactf.vault")
        val inputs = listOf(
            ByteArray(0),
            ByteArray(1),
            ByteArray(15),
            ByteArray(80) { 1 },
            ByteArray(177) { 0x42 },
            ByteArray(4096) { (it * 31).toByte() },
        )
        for (index in listOf(1, 31, 67, 100)) {
            for (input in inputs) {
                val result = invokeDecoder(index, input.copyOf())
                assertEquals(VaultRecord.SIZE, result.size)
            }
        }
    }

    @Test
    fun decoyIsDeterministicAndNeverStartsWithVlt1() {
        val envelope = ByteArray(177) { (it * 7).toByte() }
        val a = VaultEnvelope.decoy(envelope, 31)
        val b = VaultEnvelope.decoy(envelope, 31)
        val c = VaultEnvelope.decoy(envelope, 32)
        assertContentEquals(a, b)
        assertFalse(a.contentEquals(c))
        assertEquals(96, a.size)
        assertNotEquals('V'.code.toByte(), a[0])
    }

    private fun invokeDecoder(index: Int, input: ByteArray): ByteArray {
        val method = DecoderBank::class.java.getDeclaredMethod("d%03d".format(index), ByteArray::class.java)
        assertTrue(java.lang.reflect.Modifier.isStatic(method.modifiers))
        return method.invoke(null, input) as ByteArray
    }

    private fun ByteArray.startsWithVlt1(): Boolean =
        size >= 4 &&
            this[0] == 'V'.code.toByte() &&
            this[1] == 'L'.code.toByte() &&
            this[2] == 'T'.code.toByte() &&
            this[3] == '1'.code.toByte()

    private fun hex(value: String): ByteArray = ByteArray(value.length / 2) {
        ((Character.digit(value[it * 2], 16) shl 4) or Character.digit(value[it * 2 + 1], 16)).toByte()
    }

    private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }
}
