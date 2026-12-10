package club.alphactf.vault.crypto

import java.security.MessageDigest
import javax.crypto.Mac

/** Small deterministic byte/recipe helpers used by the candidate bank. */
internal object RecipeOps {
    fun cat(vararg parts: ByteArray): ByteArray {
        var total = 0
        for (part in parts) total += part.size
        val out = ByteArray(total)
        var offset = 0
        for (part in parts) {
            part.copyInto(out, offset)
            offset += part.size
        }
        return out
    }

    fun sha256(vararg parts: ByteArray): ByteArray {
        val digest = MessageDigest.getInstance("SHA-256")
        for (part in parts) digest.update(part)
        return digest.digest()
    }

    fun hmacSha256(key: ByteArray, vararg parts: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(javax.crypto.spec.SecretKeySpec(key, "HmacSHA256"))
        for (part in parts) mac.update(part)
        return mac.doFinal()
    }

    fun slice(value: ByteArray, start: Int, length: Int): ByteArray {
        val from = start.coerceIn(0, value.size)
        val to = (from + length).coerceAtMost(value.size)
        return value.copyOfRange(from, to)
    }

    fun xor(left: ByteArray, right: ByteArray): ByteArray {
        require(right.isNotEmpty())
        return ByteArray(left.size) { i ->
            (left[i].toInt() xor right[i % right.size].toInt()).toByte()
        }
    }

    fun xorConst(value: ByteArray, key: Int): ByteArray =
        ByteArray(value.size) { i -> (value[i].toInt() xor key).toByte() }

    fun addConst(value: ByteArray, key: Int): ByteArray =
        ByteArray(value.size) { i -> (value[i].toInt() + key).toByte() }

    fun reverse(value: ByteArray): ByteArray = value.reversedArray()

    fun permute(value: ByteArray, order: IntArray): ByteArray {
        require(order.size == value.size) { "permutation size mismatch" }
        return ByteArray(value.size) { i -> value[order[i]] }
    }

    fun rotl8(value: ByteArray, amount: Int): ByteArray {
        val shift = ((amount % 8) + 8) % 8
        if (shift == 0) return value.copyOf()
        return ByteArray(value.size) { i ->
            val v = value[i].toInt() and 0xff
            (((v shl shift) or (v ushr (8 - shift))) and 0xff).toByte()
        }
    }

    fun nibbleSwap(value: ByteArray): ByteArray = ByteArray(value.size) { i ->
        val v = value[i].toInt() and 0xff
        (((v and 0x0f) shl 4) or ((v ushr 4) and 0x0f)).toByte()
    }

    fun delta(value: ByteArray): ByteArray = ByteArray(value.size) { i ->
        if (i == 0) value[0] else (value[i].toInt() xor value[i - 1].toInt()).toByte()
    }

    fun repeatTo(value: ByteArray, length: Int): ByteArray {
        require(value.isNotEmpty())
        return ByteArray(length) { i -> value[i % value.size] }
    }

    fun int32LE(value: Int): ByteArray = byteArrayOf(
        (value and 0xff).toByte(),
        ((value ushr 8) and 0xff).toByte(),
        ((value ushr 16) and 0xff).toByte(),
        ((value ushr 24) and 0xff).toByte(),
    )

    fun int32BE(value: Int): ByteArray = byteArrayOf(
        ((value ushr 24) and 0xff).toByte(),
        ((value ushr 16) and 0xff).toByte(),
        ((value ushr 8) and 0xff).toByte(),
        (value and 0xff).toByte(),
    )

    fun int64LE(value: Long): ByteArray = ByteArray(8) { i ->
        ((value ushr (8 * i)) and 0xff).toByte()
    }

    fun int64BE(value: Long): ByteArray = ByteArray(8) { i ->
        ((value ushr (8 * (7 - i))) and 0xff).toByte()
    }

    fun hex(text: String): ByteArray {
        require(text.length % 2 == 0) { "hex length must be even" }
        return ByteArray(text.length / 2) { i ->
            val hi = Character.digit(text[i * 2], 16)
            val lo = Character.digit(text[i * 2 + 1], 16)
            require(hi >= 0 && lo >= 0) { "invalid hex" }
            ((hi shl 4) or lo).toByte()
        }
    }

    fun sbox(value: ByteArray, box: ByteArray): ByteArray {
        require(box.size == 16) { "sbox must have 16 entries" }
        return ByteArray(value.size) { i ->
            val v = value[i].toInt() and 0xff
            val hi = (v ushr 4) and 0x0f
            val lo = v and 0x0f
            (box[lo].toInt() xor box[hi].toInt() xor v).toByte()
        }
    }

    fun weave(left: ByteArray, right: ByteArray, mask: Int): ByteArray {
        val count = minOf(left.size, right.size)
        val out = ByteArray(count * 2)
        for (i in 0 until count) {
            out[i * 2] = (left[i].toInt() xor (mask and 0xff)).toByte()
            out[i * 2 + 1] = (right[i].toInt() xor ((mask ushr 8) and 0xff)).toByte()
        }
        return out
    }
}
