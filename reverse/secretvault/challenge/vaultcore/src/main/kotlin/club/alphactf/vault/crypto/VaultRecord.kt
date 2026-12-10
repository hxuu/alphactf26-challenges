package club.alphactf.vault.crypto

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.security.MessageDigest

/** Fixed-size VLT1 record used inside the encrypted envelope. */
object VaultRecord {
    const val SIZE: Int = 96
    const val MAX_FLAG_LENGTH: Int = 55

    private const val MAGIC_TEXT = "VLT1"
    private const val FLAG_PREFIX = "Alphactf{"
    private const val VERSION: Byte = 1
    private val MAGIC = MAGIC_TEXT.toByteArray(Charsets.US_ASCII)

    data class Record(val flag: String)

    fun build(flag: String): ByteArray {
        val flagBytes = flag.toByteArray(Charsets.UTF_8)
        require(flagBytes.size <= MAX_FLAG_LENGTH) { "flag is too long" }
        require(isValidFlag(flagBytes)) { "flag wrapper is invalid" }

        val out = ByteArray(SIZE)
        MAGIC.copyInto(out, 0)
        out[4] = VERSION
        out[5] = ((flagBytes.size ushr 8) and 0xff).toByte()
        out[6] = (flagBytes.size and 0xff).toByte()
        flagBytes.copyInto(out, 7)
        val digest = MessageDigest.getInstance("SHA-256").digest(flagBytes)
        digest.copyInto(out, 7 + flagBytes.size)
        return out
    }

    fun validate(record: ByteArray): Boolean = parse(record) != null

    fun parse(record: ByteArray): Record? {
        if (record.size != SIZE) return null
        for (i in MAGIC.indices) {
            if (record[i] != MAGIC[i]) return null
        }
        if (record[4] != VERSION) return null

        val flagLength = ((record[5].toInt() and 0xff) shl 8) or (record[6].toInt() and 0xff)
        if (flagLength !in 1..MAX_FLAG_LENGTH) return null
        if (7 + flagLength + 32 > SIZE) return null

        val flagBytes = record.copyOfRange(7, 7 + flagLength)
        val flag = decodeUtf8Strict(flagBytes) ?: return null
        if (!isValidFlag(flagBytes)) return null

        val expected = record.copyOfRange(7 + flagLength, 7 + flagLength + 32)
        val actual = MessageDigest.getInstance("SHA-256").digest(flagBytes)
        if (!MessageDigest.isEqual(expected, actual)) return null

        for (i in (7 + flagLength + 32) until SIZE) {
            if (record[i] != 0.toByte()) return null
        }
        return Record(flag)
    }

    private fun isValidFlag(flagBytes: ByteArray): Boolean {
        if (flagBytes.size <= FLAG_PREFIX.length + 1) return false
        val text = String(flagBytes, Charsets.ISO_8859_1)
        if (!text.startsWith(FLAG_PREFIX) || !text.endsWith("}")) return false
        if (text.indexOf('}') != text.length - 1) return false
        if (text.substring(FLAG_PREFIX.length).contains('{')) return false
        if (text.any { it == '\r' || it == '\n' || it == ' ' }) return false
        return true
    }

    private fun decodeUtf8Strict(value: ByteArray): String? = try {
        Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(value))
            .toString()
    } catch (_: CharacterCodingException) {
        null
    }
}
