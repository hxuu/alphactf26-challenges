package club.alphactf.vault

import android.content.Context
import club.alphactf.vault.crypto.DecoderBank

object VaultRepository {
    private const val ENVELOPE_ASSET = "vault.dat"

    @JvmStatic
    fun readEnvelope(context: Context): ByteArray =
        context.assets.open(ENVELOPE_ASSET).use { stream -> stream.readBytes() }

    @JvmStatic
    fun openVault(context: Context): ByteArray {
        val envelope = readEnvelope(context)
        return DecoderBank.d031(envelope)
    }
}
