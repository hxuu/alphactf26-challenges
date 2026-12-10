package club.alphactf.vault.crypto

import java.nio.file.Files
import java.nio.file.Paths
import java.security.MessageDigest
import java.security.SecureRandom
import kotlin.system.exitProcess

/**
 * Private organizer utility. It lives in the shared core module so the
 * envelope is generated with the exact same recipe/crypto implementation the
 * APK uses. It is not referenced by the app and is removed from the release
 * DEX by R8.
 *
 * Environment:
 *   VAULT_FLAG           required, Alphactf{...}
 *   VAULT_CORRECT_INDEX  optional, default 67
 *   VAULT_WRONG_INDEX    optional, default 31
 *   VAULT_OUT            optional, default app/src/main/assets/vault.dat
 *   VAULT_META           optional, path for private answer metadata JSON
 */
fun main(args: Array<String>) {
    val flag = System.getenv("VAULT_FLAG")
        ?: fail("VAULT_FLAG is required")
    val correctIndex = System.getenv("VAULT_CORRECT_INDEX")?.toIntOrNull() ?: 67
    val wrongIndex = System.getenv("VAULT_WRONG_INDEX")?.toIntOrNull() ?: 31
    require(correctIndex in 1..100) { "VAULT_CORRECT_INDEX must be 1..100" }
    require(wrongIndex in 1..100) { "VAULT_WRONG_INDEX must be 1..100" }
    require(correctIndex != wrongIndex) { "candidate indices must differ" }

    val output = Paths.get(System.getenv("VAULT_OUT") ?: "app/src/main/assets/vault.dat")
    val metadata = System.getenv("VAULT_META")?.let(Paths::get)

    VaultRuntime.initialize("club.alphactf.vault")
    val runtime = VaultRuntime.requireContext()
    val record = VaultRecord.build(flag)
    val ikm = CandidateRecipes.ikm(correctIndex, runtime)
    val random = SecureRandom()
    val salt = ByteArray(16).also(random::nextBytes)
    val iv = ByteArray(16).also(random::nextBytes)
    val envelope = VaultEnvelope.seal(record, ikm, salt, iv)

    output.toAbsolutePath().parent?.let(Files::createDirectories)
    Files.write(output, envelope)

    val staticMethods = DecoderBank::class.java.declaredMethods
        .filter { it.name.matches(Regex("d\\d{3}")) && java.lang.reflect.Modifier.isStatic(it.modifiers) }
        .sortedBy { it.name }
    check(staticMethods.size == 100) { "expected 100 static decoder methods, found ${staticMethods.size}" }

    var matches = 0
    var matchedIndex = -1
    var matchedRecord: ByteArray? = null
    for ((position, method) in staticMethods.withIndex()) {
        val inputCopy = envelope.copyOf()
        val result = method.invoke(null, inputCopy) as? ByteArray
            ?: fail("${method.name} returned null")
        check(result.size == VaultRecord.SIZE) { "${method.name} returned ${result.size} bytes" }
        check(inputCopy.contentEquals(envelope)) { "${method.name} mutated its input" }
        if (result.size >= 4 &&
            result[0] == 'V'.code.toByte() &&
            result[1] == 'L'.code.toByte() &&
            result[2] == 'T'.code.toByte() &&
            result[3] == '1'.code.toByte()
        ) {
            matches++
            matchedIndex = position + 1
            matchedRecord = result
        }
    }
    check(matches == 1) { "expected exactly one VLT1 result, got $matches" }
    check(matchedIndex == correctIndex) { "selected candidate mismatch: $matchedIndex != $correctIndex" }
    check(matchedRecord!!.contentEquals(record)) { "record bytes differ from generated record" }

    val opened = VaultEnvelope.openCandidate(envelope, ikm, correctIndex)
    check(VaultRecord.parse(opened)?.flag == flag) { "generated envelope failed round-trip" }

    val answer = buildString {
        appendLine("{")
        appendLine("  \"package\": \"club.alphactf.vault\",")
        appendLine("  \"runtimeFormatId\": \"${VaultRuntime.FORMAT_ID}\",")
        appendLine("  \"buildTag\": \"${VaultRuntime.BUILD_TAG}\",")
        appendLine("  \"correctIndex\": $correctIndex,")
        appendLine("  \"normalWrongIndex\": $wrongIndex,")
        appendLine("  \"flagLength\": ${flag.toByteArray(Charsets.UTF_8).size},")
        appendLine("  \"flagSha256\": \"${sha256Hex(flag.toByteArray(Charsets.UTF_8))}\",")
        appendLine("  \"recordSha256\": \"${sha256Hex(record)}\",")
        appendLine("  \"envelopeSha256\": \"${sha256Hex(envelope)}\",")
        appendLine("  \"envelopeBytes\": ${envelope.size},")
        appendLine("  \"saltHex\": \"${hex(salt)}\",")
        appendLine("  \"ivHex\": \"${hex(iv)}\"")
        appendLine("}")
    }
    metadata?.let {
        it.toAbsolutePath().parent?.let(Files::createDirectories)
        Files.writeString(it, answer)
    }

    println("wrote $output (${envelope.size} bytes)")
    println("correct candidate: d%03d".format(correctIndex))
    println("normal wrong candidate: d%03d".format(wrongIndex))
    println("flag sha256: ${sha256Hex(flag.toByteArray(Charsets.UTF_8))}")
    println("record sha256: ${sha256Hex(record)}")
    println("envelope sha256: ${sha256Hex(envelope)}")
}

private fun fail(message: String): Nothing {
    System.err.println(message)
    exitProcess(2)
}

private fun sha256Hex(value: ByteArray): String =
    MessageDigest.getInstance("SHA-256").digest(value).joinToString("") { "%02x".format(it) }

private fun hex(value: ByteArray): String = value.joinToString("") { "%02x".format(it) }
