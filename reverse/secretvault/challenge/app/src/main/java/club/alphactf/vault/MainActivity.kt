package club.alphactf.vault

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import club.alphactf.vault.ui.VaultScreen
import club.alphactf.vault.ui.VaultTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            VaultTheme {
                VaultScreen()
            }
        }
    }
}
