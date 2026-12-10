package club.alphactf.vault.crypto

/**
 * Immutable, deterministic runtime context shared by the decoder recipes.
 *
 * It contains only values that are identical on every device running the same
 * official build. No device identifiers, time, randomness or signing data.
 */
object VaultRuntime {
    const val FORMAT_ID: String = "VLT-RT-1"
    const val BUILD_TAG: String = "sv-2026.1"

    data class Context(
        val packageName: String,
        val formatId: String,
        val buildTag: String,
    )

    @Volatile
    private var current: Context? = null

    fun initialize(packageName: String) {
        if (current != null) return
        synchronized(this) {
            if (current == null) {
                current = Context(
                    packageName = packageName,
                    formatId = FORMAT_ID,
                    buildTag = BUILD_TAG,
                )
            }
        }
    }

    fun requireContext(): Context = current ?: throw IllegalStateException("runtime is not initialized")
}
