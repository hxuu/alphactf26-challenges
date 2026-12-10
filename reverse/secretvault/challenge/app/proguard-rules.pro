# Keep the challenge surface stable and invocable from Frida.

-keep class club.alphactf.vault.crypto.DecoderBank {
    public static byte[] d***(byte[]);
}

-keep class club.alphactf.vault.crypto.VaultRuntime {
    *;
}

-keep class club.alphactf.vault.VaultRepository {
    public static byte[] readEnvelope(android.content.Context);
}
