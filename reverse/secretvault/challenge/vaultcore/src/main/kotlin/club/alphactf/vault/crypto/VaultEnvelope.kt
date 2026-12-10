package club.alphactf.vault.crypto

import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Authenticated envelope:
 * version || salt(16) || iv(16) || AES-CBC/PKCS5(record) || HMAC-SHA-256(32).
 */
object VaultEnvelope {
    private const val VERSION: Byte = 1
    private const val SALT_LENGTH = 16
    private const val IV_LENGTH = 16
    private const val TAG_LENGTH = 32
    private const val MIN_CIPHERTEXT_LENGTH = 16
    private const val RECORD_LENGTH = VaultRecord.SIZE

    private val ENC_INFO = "vault/enc/v1".toByteArray(Charsets.UTF_8)
    private val MAC_INFO = "vault/mac/v1".toByteArray(Charsets.UTF_8)
    private val DECOY_LABEL = "vault-decoy-v1".toByteArray(Charsets.UTF_8)

    private val transform: String by lazy {
        val algorithm = charArrayOf('A', 'E', 'S').concatToString()
        val mode = charArrayOf('C', 'B', 'C').concatToString()
        val padding = charArrayOf(
            'P', 'K', 'C', 'S', '5', 'P', 'a', 'd', 'd', 'i', 'n', 'g',
        ).concatToString()
        "$algorithm/$mode/$padding"
    }

    fun seal(record: ByteArray, ikm: ByteArray, salt: ByteArray, iv: ByteArray): ByteArray {
        require(record.size == RECORD_LENGTH) { "record must be $RECORD_LENGTH bytes" }
        require(ikm.size == 32) { "ikm must be 32 bytes" }
        require(salt.size == SALT_LENGTH) { "salt must be $SALT_LENGTH bytes" }
        require(iv.size == IV_LENGTH) { "iv must be $IV_LENGTH bytes" }

        val prk = Hkdf.extract(salt, ikm)
        val encryptionKey = Hkdf.expand(prk, ENC_INFO, 16)
        val authenticationKey = Hkdf.expand(prk, MAC_INFO, 32)

        val cipher = Cipher.getInstance(transform)
        cipher.init(
            Cipher.ENCRYPT_MODE,
            SecretKeySpec(encryptionKey, "AES"),
            IvParameterSpec(iv),
        )
        val ciphertext = cipher.doFinal(record)
        val authenticated = RecipeOps.cat(byteArrayOf(VERSION), salt, iv, ciphertext)
        val tag = Hkdf.hmacSha256(authenticationKey, authenticated)
        return RecipeOps.cat(authenticated, tag)
    }

    fun openCandidate(envelope: ByteArray?, ikm: ByteArray?, index: Int): ByteArray {
        return try {
            if (envelope == null || ikm == null || ikm.size != 32) {
                return decoy(envelope, index)
            }
            val parsed = parse(envelope) ?: return decoy(envelope, index)
            val prk = Hkdf.extract(parsed.salt, ikm)
            val encryptionKey = Hkdf.expand(prk, ENC_INFO, 16)
            val authenticationKey = Hkdf.expand(prk, MAC_INFO, 32)
            val expected = Hkdf.hmacSha256(authenticationKey, parsed.authenticated)
            if (!MessageDigest.isEqual(expected, parsed.tag)) return decoy(envelope, index)

            val cipher = Cipher.getInstance(transform)
            cipher.init(
                Cipher.DECRYPT_MODE,
                SecretKeySpec(encryptionKey, "AES"),
                IvParameterSpec(parsed.iv),
            )
            val plaintext = cipher.doFinal(parsed.ciphertext)
            if (!VaultRecord.validate(plaintext)) return decoy(envelope, index)
            plaintext
        } catch (_: Throwable) {
            decoy(envelope, index)
        }
    }

    fun decoy(envelope: ByteArray?, index: Int): ByteArray {
        val input = envelope ?: ByteArray(0)
        val seed = MessageDigest.getInstance("SHA-256").digest(input)
        val label = RecipeOps.cat(
            DECOY_LABEL,
            byteArrayOf((index and 0xff).toByte(), ((index ushr 8) and 0xff).toByte()),
        )
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(seed, "HmacSHA256"))
        val out = ByteArray(RECORD_LENGTH)
        var offset = 0
        var counter = 0
        while (offset < out.size) {
            val block = mac.doFinal(label + byteArrayOf(counter.toByte()))
            val count = minOf(block.size, out.size - offset)
            System.arraycopy(block, 0, out, offset, count)
            offset += count
            counter++
        }
        if (out[0] == 'V'.code.toByte()) {
            out[0] = 'W'.code.toByte()
        }
        return out
    }

    private data class Parsed(
        val salt: ByteArray,
        val iv: ByteArray,
        val ciphertext: ByteArray,
        val tag: ByteArray,
        val authenticated: ByteArray,
    )

    private fun parse(envelope: ByteArray): Parsed? {
        if (envelope.size < 1 + SALT_LENGTH + IV_LENGTH + MIN_CIPHERTEXT_LENGTH + TAG_LENGTH) {
            return null
        }
        if (envelope[0] != VERSION) return null

        var offset = 1
        val salt = envelope.copyOfRange(offset, offset + SALT_LENGTH)
        offset += SALT_LENGTH
        val iv = envelope.copyOfRange(offset, offset + IV_LENGTH)
        offset += IV_LENGTH

        val ciphertextLength = envelope.size - offset - TAG_LENGTH
        if (ciphertextLength < MIN_CIPHERTEXT_LENGTH || ciphertextLength % 16 != 0) return null
        val ciphertext = envelope.copyOfRange(offset, offset + ciphertextLength)
        offset += ciphertextLength
        val tag = envelope.copyOfRange(offset, offset + TAG_LENGTH)
        val authenticated = envelope.copyOfRange(0, envelope.size - TAG_LENGTH)
        return Parsed(salt, iv, ciphertext, tag, authenticated)
    }
}
