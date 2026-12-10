package club.alphactf.vault

import android.app.Application
import club.alphactf.vault.crypto.VaultRuntime

class VaultApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        VaultRuntime.initialize(packageName)
    }
}
