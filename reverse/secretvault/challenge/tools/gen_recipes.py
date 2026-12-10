#!/usr/bin/env python3
"""Generate the 100 deterministic candidate recipes and the DecoderBank wrappers.

The generated Kotlin is checked in. The build-time envelope generator calls the
same CandidateRecipes.ikm() implementation, so the recipes are never duplicated.
"""
from __future__ import annotations

import pathlib
import random

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "vaultcore/src/main/kotlin/club/alphactf/vault/crypto"

rng = random.Random(0x5EC2E7)


def hexbytes(count: int) -> str:
    return "".join(f"{rng.randrange(256):02x}" for _ in range(count))


def rint() -> int:
    return rng.randrange(1, 0x7FFFFFFF)


def rlong() -> int:
    return rng.randrange(1, 0x7FFFFFFFFFFFFFFF)


def rperm() -> str:
    values = list(range(32))
    rng.shuffle(values)
    return ",".join(str(v) for v in values)


def rslice(limit: int = 32, max_length: int = 12) -> tuple[int, int]:
    length = rng.randint(4, max_length)
    return rng.randint(0, limit - length), length


def rbyte() -> int:
    return rng.randint(1, 255)


def rrot() -> int:
    return rng.randint(1, 7)


def recipe_body(index: int) -> list[str]:
    family = (index - 1) % 8
    if family == 0:
        a, b = rslice()
        c, d = rslice()
        return [
            "val s = base(rt)",
            f'val f = RecipeOps.cat(RecipeOps.slice(s, {a}, {b}), RecipeOps.hex("{hexbytes(rng.choice([4, 8, 12, 16]))}"), RecipeOps.slice(s, {c}, {d}))',
            "val g = RecipeOps.sha256(f)",
            f"val p = RecipeOps.permute(g, intArrayOf({rperm()}))",
            f'return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x{rint():08x}), RecipeOps.hex("{hexbytes(rng.choice([4, 8, 12]))}")))',
        ]
    if family == 1:
        a, b = rslice()
        c, d = rslice()
        return [
            "val s = base(rt)",
            f'val k = RecipeOps.hmacSha256(RecipeOps.hex("{hexbytes(rng.choice([8, 12, 16, 24, 32]))}"), s, RecipeOps.int32LE(0x{rint():08x}))',
            f'val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, {a}, {b}), RecipeOps.hex("{hexbytes(rng.choice([8, 12, 16]))}"))',
            f"return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x{rlong():016x}L), RecipeOps.slice(s, {c}, {d})))",
        ]
    if family == 2:
        return [
            "val s = base(rt)",
            f"val a = RecipeOps.permute(s, intArrayOf({rperm()}))",
            f"val b = RecipeOps.addConst(a, 0x{rbyte():02x})",
            f"val c = RecipeOps.rotl8(b, {rrot()})",
            f"val d = RecipeOps.xorConst(c, 0x{rbyte():02x})",
            f'return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x{rint():08x}), RecipeOps.hex("{hexbytes(rng.choice([4, 8, 12, 16]))}")))',
        ]
    if family == 3:
        a, b = rslice()
        return [
            "val s = base(rt)",
            f"val v = RecipeOps.cat(RecipeOps.int32LE(0x{rint():08x}), RecipeOps.int32BE(0x{rint():08x}), RecipeOps.int64LE(0x{rlong():016x}L))",
            "val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))",
            "val p = RecipeOps.nibbleSwap(w)",
            f'return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, {a}, {b}), RecipeOps.hex("{hexbytes(rng.choice([4, 8, 12, 16]))}")))',
        ]
    if family == 4:
        return [
            "val s = base(rt)",
            "val a = RecipeOps.reverse(s)",
            f"val b = RecipeOps.xorConst(a, 0x{rbyte():02x})",
            "val c = RecipeOps.delta(b)",
            f"val d = RecipeOps.addConst(c, 0x{rbyte():02x})",
            f"val e = RecipeOps.rotl8(d, {rrot()})",
            f'return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("{hexbytes(rng.choice([4, 8, 12, 16]))}"), RecipeOps.int32LE(0x{rint():08x})))',
        ]
    if family == 5:
        a, b = rslice(32, 16)
        return [
            "val s = base(rt)",
            f'val box = RecipeOps.hex("{hexbytes(16)}")',
            "val a = RecipeOps.sbox(s, box)",
            f"val b = RecipeOps.weave(a, RecipeOps.slice(s, {a}, {b}), 0x{rng.randrange(0x10000):04x})",
            f'return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x{rlong():016x}L), RecipeOps.hex("{hexbytes(rng.choice([4, 8, 12, 16]))}")))',
        ]
    if family == 6:
        a, b = rslice(24)
        c, d = rslice(24)
        e, f = rslice(24, 8)
        return [
            "val s = base(rt)",
            f'val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, {a}, {b}), RecipeOps.hex("{hexbytes(rng.choice([4, 8, 12]))}"), RecipeOps.int32LE(0x{rint():08x})))',
            f'val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, {c}, {d}), RecipeOps.hex("{hexbytes(rng.choice([4, 8, 12]))}"), RecipeOps.int32BE(0x{rint():08x})))',
            "val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))",
            f'return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("{hexbytes(rng.choice([4, 8, 12]))}"), RecipeOps.slice(s, {e}, {f})))',
        ]
    a, b = rslice()
    return [
        "val s = base(rt)",
        f'var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("{hexbytes(rng.choice([8, 12, 16]))}"), s, RecipeOps.int32BE(0x{rint():08x})))',
        f'h = RecipeOps.hmacSha256(h, RecipeOps.hex("{hexbytes(rng.choice([8, 12, 16]))}"), RecipeOps.slice(s, {a}, {b}))',
        f"val p = RecipeOps.permute(h, intArrayOf({rperm()}))",
        f'return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x{rlong():016x}L), RecipeOps.hex("{hexbytes(rng.choice([4, 8, 12]))}")))',
    ]


def generate_recipes() -> None:
    lines = [
        "package club.alphactf.vault.crypto",
        "",
        "/**",
        " * Deterministic candidate key-material recipes.",
        " *",
        " * Every recipe derives 32 bytes from the initialized [VaultRuntime.Context].",
        " * The recipes use a small shared set of construction families; the",
        " * concrete constants and operation order differ per candidate.",
        " */",
        "internal fun base(rt: VaultRuntime.Context): ByteArray =",
        "    RecipeOps.sha256(",
        "        RecipeOps.cat(",
        "            rt.formatId.toByteArray(Charsets.UTF_8),",
        "            byteArrayOf(0x2f),",
        "            rt.packageName.toByteArray(Charsets.UTF_8),",
        "            byteArrayOf(0x2f),",
        "            rt.buildTag.toByteArray(Charsets.UTF_8),",
        "        ),",
        "    )",
        "",
    ]
    for index in range(1, 101):
        lines.append(f"internal fun r{index:03d}(rt: VaultRuntime.Context): ByteArray {{")
        for body_line in recipe_body(index):
            lines.append(f"    {body_line}")
        lines.append("}")
        lines.append("")

    lines.append("object CandidateRecipes {")
    lines.append("    fun ikm(index: Int, rt: VaultRuntime.Context): ByteArray = when (index) {")
    for index in range(1, 101):
        lines.append(f"        {index} -> r{index:03d}(rt)")
    lines.append('        else -> throw IllegalArgumentException("unknown candidate index")')
    lines.append("    }")
    lines.append("}")
    lines.append("")
    (OUT / "Recipes.kt").write_text("\n".join(lines))


def generate_decoder_bank() -> None:
    lines = [
        "package club.alphactf.vault.crypto",
        "",
        "/**",
        " * Exactly 100 public JVM-callable decoder candidates.",
        " *",
        " * Each method accepts the same envelope bytes and returns a 96-byte",
        " * record. Only the matching candidate produces a valid VLT1 record;",
        " * every other candidate returns a deterministic 96-byte decoy.",
        " */",
        "object DecoderBank {",
    ]
    for index in range(1, 101):
        lines.append("    @JvmStatic")
        lines.append(
            f"    fun d{index:03d}(encryptedEnvelope: ByteArray?): ByteArray = "
            f"open(encryptedEnvelope, {index}) {{ rt -> r{index:03d}(rt) }}"
        )
        if index != 100:
            lines.append("")
    lines.append("")
    lines.append("    private inline fun open(")
    lines.append("        encryptedEnvelope: ByteArray?,")
    lines.append("        index: Int,")
    lines.append("        recipe: (VaultRuntime.Context) -> ByteArray,")
    lines.append("    ): ByteArray = try {")
    lines.append("        val envelope = encryptedEnvelope ?: ByteArray(0)")
    lines.append("        VaultEnvelope.openCandidate(envelope, recipe(VaultRuntime.requireContext()), index)")
    lines.append("    } catch (_: Throwable) {")
    lines.append("        VaultEnvelope.decoy(encryptedEnvelope, index)")
    lines.append("    }")
    lines.append("}")
    lines.append("")
    (OUT / "DecoderBank.kt").write_text("\n".join(lines))


if __name__ == "__main__":
    generate_recipes()
    generate_decoder_bank()
    print(f"wrote {OUT / 'Recipes.kt'}")
    print(f"wrote {OUT / 'DecoderBank.kt'}")
