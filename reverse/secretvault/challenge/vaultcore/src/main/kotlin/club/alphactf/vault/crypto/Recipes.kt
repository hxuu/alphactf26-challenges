package club.alphactf.vault.crypto

/**
 * Deterministic candidate key-material recipes.
 *
 * Every recipe derives 32 bytes from the initialized [VaultRuntime.Context].
 * The recipes use a small shared set of construction families; the
 * concrete constants and operation order differ per candidate.
 */
internal fun base(rt: VaultRuntime.Context): ByteArray =
    RecipeOps.sha256(
        RecipeOps.cat(
            rt.formatId.toByteArray(Charsets.UTF_8),
            byteArrayOf(0x2f),
            rt.packageName.toByteArray(Charsets.UTF_8),
            byteArrayOf(0x2f),
            rt.buildTag.toByteArray(Charsets.UTF_8),
        ),
    )

internal fun r001(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 0, 4), RecipeOps.hex("dbbff1bada7e81aaae4b74e8d9872ad5"), RecipeOps.slice(s, 11, 12))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(10,14,27,5,0,8,9,21,29,16,3,13,11,22,17,15,23,19,25,26,12,31,6,4,1,24,30,18,2,20,7,28))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x397663ff), RecipeOps.hex("ca331949")))
}

internal fun r002(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("4b8f256f660682f01c77964cff8d0da018a356633da2b6169c1c36857a2c8490"), s, RecipeOps.int32LE(0x5abf4a5c))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 26, 6), RecipeOps.hex("c3651a0f2527d63775b4decd"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x241653ac461eace3L), RecipeOps.slice(s, 2, 9)))
}

internal fun r003(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(22,1,25,24,12,9,31,15,23,11,4,5,7,6,17,13,28,3,19,18,14,30,29,2,0,8,21,27,26,10,20,16))
    val b = RecipeOps.addConst(a, 0xfc)
    val c = RecipeOps.rotl8(b, 1)
    val d = RecipeOps.xorConst(c, 0xe2)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x36a60a26), RecipeOps.hex("12a507bb8bf33e51b5f43c29d4c62a81")))
}

internal fun r004(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x5272b5f0), RecipeOps.int32BE(0x19750153), RecipeOps.int64LE(0x096139ddabe4330dL))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 17, 12), RecipeOps.hex("fdab5e44c915c455c0831662c6b85a29")))
}

internal fun r005(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.reverse(s)
    val b = RecipeOps.xorConst(a, 0x75)
    val c = RecipeOps.delta(b)
    val d = RecipeOps.addConst(c, 0x67)
    val e = RecipeOps.rotl8(d, 2)
    return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("c1f44ea9"), RecipeOps.int32LE(0x4683d120)))
}

internal fun r006(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val box = RecipeOps.hex("7408d4fc43e1e0bfe460d6482b0f679a")
    val a = RecipeOps.sbox(s, box)
    val b = RecipeOps.weave(a, RecipeOps.slice(s, 19, 8), 0x93e7)
    return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x496d0dceea5fa9f2L), RecipeOps.hex("934cd165b67c3547a32257fb")))
}

internal fun r007(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 16, 6), RecipeOps.hex("ae0a3ac9fab749e0e363068a"), RecipeOps.int32LE(0x72e86e2a)))
    val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 16, 5), RecipeOps.hex("e4c9b144cb41485d"), RecipeOps.int32BE(0x17b0e1f0)))
    val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))
    return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("3eb7fc0a"), RecipeOps.slice(s, 15, 8)))
}

internal fun r008(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("c109d4831c1bc5857f8c8c3e"), s, RecipeOps.int32BE(0x1ce911e6)))
    h = RecipeOps.hmacSha256(h, RecipeOps.hex("b4e775e5573d4894716f7d03"), RecipeOps.slice(s, 16, 12))
    val p = RecipeOps.permute(h, intArrayOf(8,9,7,20,24,26,25,6,14,3,2,23,11,10,17,5,21,19,0,29,16,15,28,22,12,4,27,31,18,13,1,30))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x60225bd26de690dfL), RecipeOps.hex("8c802ed6")))
}

internal fun r009(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 2, 12), RecipeOps.hex("f9a713cd"), RecipeOps.slice(s, 15, 11))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(21,11,2,24,6,27,17,20,28,31,19,7,18,13,29,30,3,25,14,10,8,12,15,0,9,5,16,4,1,23,26,22))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x2cbe00d3), RecipeOps.hex("6fb1801c")))
}

internal fun r010(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("23a341bf45477b1a04eed41e754aed00b8274e7bd165f6e6"), s, RecipeOps.int32LE(0x6d0f2e74))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 17, 5), RecipeOps.hex("36c1c1d0f6dfffcb"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x42968dc2fac9ce93L), RecipeOps.slice(s, 4, 9)))
}

internal fun r011(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(28,17,21,24,31,1,2,18,9,19,29,27,8,16,22,6,25,3,23,11,14,15,20,26,30,5,13,4,7,12,10,0))
    val b = RecipeOps.addConst(a, 0x5c)
    val c = RecipeOps.rotl8(b, 4)
    val d = RecipeOps.xorConst(c, 0x7a)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x14b991ce), RecipeOps.hex("4e9190412181e2bdf9d70db1")))
}

internal fun r012(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x2cb00b77), RecipeOps.int32BE(0x51e68509), RecipeOps.int64LE(0x39fc3767e5ace1c0L))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 18, 8), RecipeOps.hex("7d0c4279722312053f7b93a1507ccb90")))
}

internal fun r013(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.reverse(s)
    val b = RecipeOps.xorConst(a, 0xc0)
    val c = RecipeOps.delta(b)
    val d = RecipeOps.addConst(c, 0x6b)
    val e = RecipeOps.rotl8(d, 7)
    return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("2b735bef"), RecipeOps.int32LE(0x0d07c337)))
}

internal fun r014(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val box = RecipeOps.hex("647861bae3ea85e7c014bdb8fb03bd48")
    val a = RecipeOps.sbox(s, box)
    val b = RecipeOps.weave(a, RecipeOps.slice(s, 2, 12), 0x53fe)
    return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x268d8dfa87ba427dL), RecipeOps.hex("77909d6f")))
}

internal fun r015(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 19, 4), RecipeOps.hex("2d1ca17c0354e55d"), RecipeOps.int32LE(0x2bf1766d)))
    val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 5, 8), RecipeOps.hex("ea3dc2fdfed7156f7f28b100"), RecipeOps.int32BE(0x5af01698)))
    val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))
    return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("7ea96873"), RecipeOps.slice(s, 17, 7)))
}

internal fun r016(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("4b988fb0fd96a7108f1095f6059678bd"), s, RecipeOps.int32BE(0x0e51445e)))
    h = RecipeOps.hmacSha256(h, RecipeOps.hex("15797bbd1597c28866c3bb1a"), RecipeOps.slice(s, 10, 4))
    val p = RecipeOps.permute(h, intArrayOf(25,19,12,11,14,15,10,29,8,17,16,13,3,0,21,22,1,5,27,18,31,20,4,24,6,23,26,7,9,2,28,30))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x6b9b8e9976e45a7eL), RecipeOps.hex("a0dff73b")))
}

internal fun r017(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 0, 7), RecipeOps.hex("22c522f0d2bb43f18b2335448706e776"), RecipeOps.slice(s, 10, 5))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(3,8,7,25,4,28,20,2,12,27,15,17,0,23,30,6,22,31,16,14,10,9,19,29,21,26,18,1,13,11,5,24))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x74f3f298), RecipeOps.hex("c08599ee11d43a0f")))
}

internal fun r018(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("86f97ae8ccb8dd5768d1273827aa16be24e4bd2c8297ac7f"), s, RecipeOps.int32LE(0x4430944c))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 19, 12), RecipeOps.hex("f20bce0e039baef4d20fe9af"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x28887be4799e9c4cL), RecipeOps.slice(s, 21, 5)))
}

internal fun r019(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(2,7,8,17,11,3,25,21,13,26,6,29,22,1,18,20,12,10,5,9,31,30,24,28,14,4,23,19,27,16,0,15))
    val b = RecipeOps.addConst(a, 0x6c)
    val c = RecipeOps.rotl8(b, 5)
    val d = RecipeOps.xorConst(c, 0x17)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x08406234), RecipeOps.hex("6ce17984")))
}

internal fun r020(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x5c922d02), RecipeOps.int32BE(0x4720bf9b), RecipeOps.int64LE(0x5959765fa655a13dL))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 26, 6), RecipeOps.hex("de293cdb90fc6f57")))
}

internal fun r021(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.reverse(s)
    val b = RecipeOps.xorConst(a, 0x21)
    val c = RecipeOps.delta(b)
    val d = RecipeOps.addConst(c, 0xc0)
    val e = RecipeOps.rotl8(d, 5)
    return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("893abbcd33aff274"), RecipeOps.int32LE(0x17028d2a)))
}

internal fun r022(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val box = RecipeOps.hex("231fb2a04c9ff99b53666b8a8c06fc5a")
    val a = RecipeOps.sbox(s, box)
    val b = RecipeOps.weave(a, RecipeOps.slice(s, 5, 4), 0x095c)
    return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x192106290c7ce8e5L), RecipeOps.hex("c550dd85")))
}

internal fun r023(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 14, 6), RecipeOps.hex("c61903a7de32acd9"), RecipeOps.int32LE(0x226d131c)))
    val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 12, 9), RecipeOps.hex("42c696af5dc20290"), RecipeOps.int32BE(0x1c8b1f93)))
    val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))
    return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("399ecd28b5b6c4d5"), RecipeOps.slice(s, 20, 4)))
}

internal fun r024(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("9dd4f5689b56901e87d3eb36"), s, RecipeOps.int32BE(0x7bfeb1ac)))
    h = RecipeOps.hmacSha256(h, RecipeOps.hex("55138f24f93741fb3e1201c2"), RecipeOps.slice(s, 6, 8))
    val p = RecipeOps.permute(h, intArrayOf(21,11,29,8,9,2,23,3,31,18,24,10,7,20,14,15,30,19,0,6,16,4,5,13,27,25,28,26,1,22,12,17))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x4a9965699adcf741L), RecipeOps.hex("0cba19d2")))
}

internal fun r025(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 17, 4), RecipeOps.hex("29c8cfa06fd4260f2be7688e836d05ac"), RecipeOps.slice(s, 3, 10))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(30,10,28,24,26,6,29,15,31,3,16,18,20,2,27,21,22,7,12,9,19,4,0,11,8,13,1,23,25,5,14,17))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x24d55c13), RecipeOps.hex("abd3b61f9710d50c7da6f3d8")))
}

internal fun r026(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("e00c78ae1d065fc9"), s, RecipeOps.int32LE(0x728ce4e1))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 6, 10), RecipeOps.hex("76b32f0fea9021a0"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x6e8b14e711e12b1bL), RecipeOps.slice(s, 10, 10)))
}

internal fun r027(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(0,13,14,3,15,26,24,20,17,23,28,31,21,29,1,4,10,22,11,19,2,7,9,6,18,16,8,27,12,30,25,5))
    val b = RecipeOps.addConst(a, 0xff)
    val c = RecipeOps.rotl8(b, 7)
    val d = RecipeOps.xorConst(c, 0x37)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x37ab736f), RecipeOps.hex("8718e46f9d51e67e13abf8a4")))
}

internal fun r028(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x0c529078), RecipeOps.int32BE(0x48a70f3b), RecipeOps.int64LE(0x3d742a3182dd3cd4L))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 18, 8), RecipeOps.hex("ae0eb9a1271b1fd8")))
}

internal fun r029(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.reverse(s)
    val b = RecipeOps.xorConst(a, 0x3f)
    val c = RecipeOps.delta(b)
    val d = RecipeOps.addConst(c, 0x0e)
    val e = RecipeOps.rotl8(d, 3)
    return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("d576b3ba"), RecipeOps.int32LE(0x7b5a799c)))
}

internal fun r030(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val box = RecipeOps.hex("17de1519a774455cdbfd5730ea57bb1c")
    val a = RecipeOps.sbox(s, box)
    val b = RecipeOps.weave(a, RecipeOps.slice(s, 7, 12), 0x4edf)
    return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x1bbf6149ae922e13L), RecipeOps.hex("5c74deb8cc1b98b1d85f07c80e155e8f")))
}

internal fun r031(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 14, 4), RecipeOps.hex("37d807196b2cb093"), RecipeOps.int32LE(0x1473200b)))
    val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 6, 11), RecipeOps.hex("59a9cd29"), RecipeOps.int32BE(0x4be50d94)))
    val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))
    return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("75b74cd7"), RecipeOps.slice(s, 7, 5)))
}

internal fun r032(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("74a8d1d9b17ef5e0dac619886ac52ebf"), s, RecipeOps.int32BE(0x1b94d297)))
    h = RecipeOps.hmacSha256(h, RecipeOps.hex("e1944208c244f92e"), RecipeOps.slice(s, 4, 5))
    val p = RecipeOps.permute(h, intArrayOf(3,22,21,16,10,28,9,4,0,23,2,15,5,8,25,31,26,19,30,20,6,17,18,29,11,14,12,1,7,27,24,13))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x085a048af0c0a65fL), RecipeOps.hex("7d747e9963ec02a6")))
}

internal fun r033(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 6, 12), RecipeOps.hex("14ebcfd34445c02e"), RecipeOps.slice(s, 15, 5))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(14,12,10,11,3,17,21,4,15,7,9,26,1,30,27,5,29,0,8,19,20,18,23,16,6,28,24,31,13,25,2,22))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x0a5a12c8), RecipeOps.hex("07523b7c32737df9aa7ab7cf")))
}

internal fun r034(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("b5b77268c8a4d3e8a82ec651c95a19e0"), s, RecipeOps.int32LE(0x51ba6d76))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 16, 12), RecipeOps.hex("65068f7866ee2ff4"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x205de23fb07111baL), RecipeOps.slice(s, 4, 10)))
}

internal fun r035(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(9,14,2,15,30,27,3,21,31,29,18,26,8,7,16,10,13,19,5,25,12,0,6,23,20,22,1,24,17,28,11,4))
    val b = RecipeOps.addConst(a, 0x9d)
    val c = RecipeOps.rotl8(b, 5)
    val d = RecipeOps.xorConst(c, 0x2c)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x180a1fc1), RecipeOps.hex("e2ed85d3a9babfaa7db3ce761d74fd2e")))
}

internal fun r036(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x52f33a63), RecipeOps.int32BE(0x1fb88dc1), RecipeOps.int64LE(0x55c695c125f05c55L))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 6, 10), RecipeOps.hex("d02aaf2945ff87ba03655a25ea9cfac1")))
}

internal fun r037(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.reverse(s)
    val b = RecipeOps.xorConst(a, 0x2f)
    val c = RecipeOps.delta(b)
    val d = RecipeOps.addConst(c, 0x55)
    val e = RecipeOps.rotl8(d, 7)
    return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("42b687f0009f0be7e32a0fc0"), RecipeOps.int32LE(0x24e229c1)))
}

internal fun r038(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val box = RecipeOps.hex("673f27fc4cc8cd02b6285e398fc7ac1d")
    val a = RecipeOps.sbox(s, box)
    val b = RecipeOps.weave(a, RecipeOps.slice(s, 11, 8), 0xf229)
    return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x4c4245dc46637525L), RecipeOps.hex("b1687d577869c8045c349ed9")))
}

internal fun r039(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 5, 4), RecipeOps.hex("061389f26203c4c4"), RecipeOps.int32LE(0x2ef07399)))
    val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 3, 8), RecipeOps.hex("e5fea2bf"), RecipeOps.int32BE(0x5aac2906)))
    val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))
    return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("c0151675"), RecipeOps.slice(s, 16, 4)))
}

internal fun r040(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("c7ade349a96219758af0030181c9b42b"), s, RecipeOps.int32BE(0x3fcc9ff7)))
    h = RecipeOps.hmacSha256(h, RecipeOps.hex("94fdf4840075f83eb72e7dc5"), RecipeOps.slice(s, 0, 10))
    val p = RecipeOps.permute(h, intArrayOf(12,5,31,19,4,6,17,3,10,9,11,8,23,13,30,22,18,20,28,26,27,15,29,0,7,16,21,24,14,2,1,25))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x4464d721e50f132bL), RecipeOps.hex("db4a5b66")))
}

internal fun r041(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 3, 6), RecipeOps.hex("aeb15d04"), RecipeOps.slice(s, 3, 7))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(27,19,12,1,8,24,31,9,20,10,13,23,18,16,6,29,0,3,17,2,25,28,11,14,7,5,22,21,15,4,26,30))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x521ff162), RecipeOps.hex("058f969db8746156a0ce68cf")))
}

internal fun r042(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("91b6be2a2af4da6104394216793534ed42236d6eda34ff441a2157b6265408c9"), s, RecipeOps.int32LE(0x410d9cfd))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 4, 8), RecipeOps.hex("059694bb3325f038745277e52fcb4104"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x4b42e4fd62675a0dL), RecipeOps.slice(s, 9, 7)))
}

internal fun r043(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(19,0,12,23,18,26,6,27,8,10,24,4,9,25,30,16,1,13,29,28,17,3,15,14,5,7,31,2,21,22,11,20))
    val b = RecipeOps.addConst(a, 0x1c)
    val c = RecipeOps.rotl8(b, 2)
    val d = RecipeOps.xorConst(c, 0xe6)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x238daa25), RecipeOps.hex("37a51d693b58ab1a2f880892d2833141")))
}

internal fun r044(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x1335b3ae), RecipeOps.int32BE(0x0276a308), RecipeOps.int64LE(0x65126765819d1b10L))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 14, 12), RecipeOps.hex("e31e7dce4b264543a62a8a7b9d29c42b")))
}

internal fun r045(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.reverse(s)
    val b = RecipeOps.xorConst(a, 0x16)
    val c = RecipeOps.delta(b)
    val d = RecipeOps.addConst(c, 0xb1)
    val e = RecipeOps.rotl8(d, 6)
    return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("df9e46f52abc8a83"), RecipeOps.int32LE(0x71f11892)))
}

internal fun r046(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val box = RecipeOps.hex("908fc12bfac3a16b0e02bc21efaadbdb")
    val a = RecipeOps.sbox(s, box)
    val b = RecipeOps.weave(a, RecipeOps.slice(s, 24, 7), 0x66af)
    return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x2d71e6300f18b740L), RecipeOps.hex("46240523")))
}

internal fun r047(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 3, 7), RecipeOps.hex("7f441bd9bb548e09f33ff525"), RecipeOps.int32LE(0x26123d16)))
    val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 10, 10), RecipeOps.hex("e06a38f2a828cd72c5f77c0f"), RecipeOps.int32BE(0x1f009769)))
    val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))
    return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("8ac17b4495f7d1e7"), RecipeOps.slice(s, 12, 5)))
}

internal fun r048(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("6cdbca06ea0a581aed8e74b5f499c234"), s, RecipeOps.int32BE(0x4c023be0)))
    h = RecipeOps.hmacSha256(h, RecipeOps.hex("bed25e97e9de7c3e"), RecipeOps.slice(s, 16, 7))
    val p = RecipeOps.permute(h, intArrayOf(19,21,18,4,2,3,26,20,16,22,10,29,30,6,11,31,25,0,12,9,27,13,24,28,14,5,15,17,8,1,23,7))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x02293e3e88e38d61L), RecipeOps.hex("483b570a57cc324b8c51e827")))
}

internal fun r049(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 3, 5), RecipeOps.hex("40eb62611e61363c"), RecipeOps.slice(s, 23, 4))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(16,8,11,19,4,30,23,27,26,20,6,7,10,18,22,29,9,12,31,17,24,14,15,28,1,2,21,25,0,5,13,3))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x09ef1350), RecipeOps.hex("0a3191cfbc164bd9")))
}

internal fun r050(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("52d6b7e195e3b334dcc199c0"), s, RecipeOps.int32LE(0x0dca79dc))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 3, 9), RecipeOps.hex("c625261d22af0b40"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x68b59f9770d4605fL), RecipeOps.slice(s, 16, 10)))
}

internal fun r051(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(14,7,25,0,8,5,4,3,17,15,22,21,26,30,28,31,11,6,10,29,1,2,19,27,18,13,23,9,24,16,20,12))
    val b = RecipeOps.addConst(a, 0x05)
    val c = RecipeOps.rotl8(b, 7)
    val d = RecipeOps.xorConst(c, 0x2d)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x10f6e69a), RecipeOps.hex("d4b73b1adc413d47f988b3ed")))
}

internal fun r052(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x36843ef8), RecipeOps.int32BE(0x75a8c245), RecipeOps.int64LE(0x6dc4d49a94d216f9L))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 10, 10), RecipeOps.hex("7ef5fe11f1cba2ab9a3cfbd769096091")))
}

internal fun r053(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.reverse(s)
    val b = RecipeOps.xorConst(a, 0xdb)
    val c = RecipeOps.delta(b)
    val d = RecipeOps.addConst(c, 0xf0)
    val e = RecipeOps.rotl8(d, 4)
    return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("0197075833f735d860196edab1a856c7"), RecipeOps.int32LE(0x6cb54354)))
}

internal fun r054(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val box = RecipeOps.hex("7de2407b76b86411d4ce95fa89d5f703")
    val a = RecipeOps.sbox(s, box)
    val b = RecipeOps.weave(a, RecipeOps.slice(s, 19, 4), 0x4f9f)
    return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x1852e8ed40fffb4fL), RecipeOps.hex("de3a93a1f5aada77b27056e1da653679")))
}

internal fun r055(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 16, 4), RecipeOps.hex("656a6f1c"), RecipeOps.int32LE(0x4e217ea6)))
    val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 9, 4), RecipeOps.hex("7b76eedd7fab6299a8612c66"), RecipeOps.int32BE(0x2b3e7e49)))
    val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))
    return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("d2e0e375"), RecipeOps.slice(s, 0, 7)))
}

internal fun r056(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("a6b42680c4600b87ee331c0e39742580"), s, RecipeOps.int32BE(0x34056372)))
    h = RecipeOps.hmacSha256(h, RecipeOps.hex("14aa8229c00d3a56"), RecipeOps.slice(s, 17, 12))
    val p = RecipeOps.permute(h, intArrayOf(16,1,23,29,24,26,8,17,9,3,27,2,22,30,14,19,31,20,12,13,5,21,11,0,6,15,10,28,25,18,4,7))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x69c510b10bde44aeL), RecipeOps.hex("b7b5db9379e6d0dedb57b289")))
}

internal fun r057(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 3, 10), RecipeOps.hex("a53dac6bcf49e0ef9caf2b43f6504387"), RecipeOps.slice(s, 25, 6))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(6,17,5,1,31,10,24,29,9,26,21,8,27,13,0,28,4,12,25,11,19,16,14,3,18,15,20,30,22,23,2,7))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x254d920e), RecipeOps.hex("93dced0cf4c374f5ac43c321")))
}

internal fun r058(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("b688f3e8d0b2264f1b987a31b5ca905a"), s, RecipeOps.int32LE(0x489e2b8c))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 14, 11), RecipeOps.hex("74c17cbcfe9affe29e319ecd92075c37"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x08038cd4209ff7eeL), RecipeOps.slice(s, 10, 9)))
}

internal fun r059(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(8,4,7,27,10,28,0,1,12,24,5,18,17,31,14,20,9,25,22,2,29,30,21,19,26,15,11,23,3,6,13,16))
    val b = RecipeOps.addConst(a, 0x99)
    val c = RecipeOps.rotl8(b, 7)
    val d = RecipeOps.xorConst(c, 0x63)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x1d8ec5ee), RecipeOps.hex("b5cd990e")))
}

internal fun r060(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x7f218e52), RecipeOps.int32BE(0x4ae67f70), RecipeOps.int64LE(0x1c1383472c727a9aL))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 7, 5), RecipeOps.hex("0d47f2c6")))
}

internal fun r061(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.reverse(s)
    val b = RecipeOps.xorConst(a, 0x4d)
    val c = RecipeOps.delta(b)
    val d = RecipeOps.addConst(c, 0x60)
    val e = RecipeOps.rotl8(d, 7)
    return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("2eb1505e5ba5f47aae33e6ab26c72159"), RecipeOps.int32LE(0x496c8766)))
}

internal fun r062(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val box = RecipeOps.hex("a9fe710721e168d69a8717be384ad209")
    val a = RecipeOps.sbox(s, box)
    val b = RecipeOps.weave(a, RecipeOps.slice(s, 11, 15), 0xdd48)
    return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x499a87cbc50ec9b3L), RecipeOps.hex("87fbcb01")))
}

internal fun r063(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 11, 4), RecipeOps.hex("5ff423b70aa39775"), RecipeOps.int32LE(0x6f68566d)))
    val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 3, 8), RecipeOps.hex("2926169937c00775ea576a20"), RecipeOps.int32BE(0x25166144)))
    val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))
    return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("b3c22ad2a21a44f8f658fe4d"), RecipeOps.slice(s, 12, 8)))
}

internal fun r064(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("fb261df1162aa438e75d74ec490624cc"), s, RecipeOps.int32BE(0x158d8126)))
    h = RecipeOps.hmacSha256(h, RecipeOps.hex("fe8191e6af2d918c"), RecipeOps.slice(s, 21, 8))
    val p = RecipeOps.permute(h, intArrayOf(6,15,31,3,22,12,7,28,16,26,1,18,21,23,0,19,9,11,2,13,10,8,30,25,5,4,17,20,14,24,27,29))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x2df32e35ed4290c2L), RecipeOps.hex("5ee25cb545e79abb")))
}

internal fun r065(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 10, 4), RecipeOps.hex("e71d4898f88142e86a40db5e"), RecipeOps.slice(s, 22, 6))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(21,17,15,20,24,27,3,5,0,16,1,13,31,18,10,28,19,23,25,9,12,7,6,22,30,14,11,29,2,26,4,8))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x74945be8), RecipeOps.hex("be9a6e19c1b524d7")))
}

internal fun r066(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("9c1921c6f07dfb5d1af105c340616335"), s, RecipeOps.int32LE(0x0a2013b1))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 5, 4), RecipeOps.hex("2bed72e7b5eba8c8eb853ac9decd6191"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x435a670a1aedb007L), RecipeOps.slice(s, 7, 4)))
}

internal fun r067(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(4,16,5,9,31,21,19,22,7,17,8,24,20,11,14,10,23,18,28,15,29,26,6,12,2,1,30,27,3,0,13,25))
    val b = RecipeOps.addConst(a, 0xe2)
    val c = RecipeOps.rotl8(b, 5)
    val d = RecipeOps.xorConst(c, 0x17)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x62fe8b34), RecipeOps.hex("e2061c08ab3e4396")))
}

internal fun r068(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x4d70c685), RecipeOps.int32BE(0x455e02c9), RecipeOps.int64LE(0x548303bdb7985e5bL))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 4, 11), RecipeOps.hex("4552c4923ee7c3901fc7c784")))
}

internal fun r069(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.reverse(s)
    val b = RecipeOps.xorConst(a, 0x73)
    val c = RecipeOps.delta(b)
    val d = RecipeOps.addConst(c, 0x3f)
    val e = RecipeOps.rotl8(d, 6)
    return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("cf6521cafe18b7723ecb9082"), RecipeOps.int32LE(0x078951a1)))
}

internal fun r070(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val box = RecipeOps.hex("6f27a5a5bd96e1b32e93d8dc962bd9e7")
    val a = RecipeOps.sbox(s, box)
    val b = RecipeOps.weave(a, RecipeOps.slice(s, 14, 6), 0x32fc)
    return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x18f6a909c771c139L), RecipeOps.hex("b583723f6623f40e")))
}

internal fun r071(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 14, 7), RecipeOps.hex("3066c512"), RecipeOps.int32LE(0x64554c70)))
    val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 8, 12), RecipeOps.hex("1912263e"), RecipeOps.int32BE(0x2448c0ae)))
    val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))
    return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("78c93e4981238085"), RecipeOps.slice(s, 15, 8)))
}

internal fun r072(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("98a1cbf5e86c912591856dfa16aabd40"), s, RecipeOps.int32BE(0x7ef4d82b)))
    h = RecipeOps.hmacSha256(h, RecipeOps.hex("fa2549758b14ffb2f4b35af0"), RecipeOps.slice(s, 2, 7))
    val p = RecipeOps.permute(h, intArrayOf(5,25,16,30,0,2,6,4,14,13,7,17,23,27,12,22,29,20,21,26,24,19,8,18,15,9,31,1,10,3,28,11))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x6c5349758e3a7379L), RecipeOps.hex("ea9b549b525f582f")))
}

internal fun r073(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 4, 6), RecipeOps.hex("32da9d465067db4c"), RecipeOps.slice(s, 5, 10))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(1,29,18,6,31,2,0,3,11,7,17,27,28,20,10,14,22,12,19,8,5,26,30,25,21,9,13,23,16,4,24,15))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x436d0e3c), RecipeOps.hex("2ef9a11f")))
}

internal fun r074(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("9ca9e98fde682eaac6a48664020ee32f283b071951fb57efabbe035b872adf70"), s, RecipeOps.int32LE(0x0be427a7))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 11, 6), RecipeOps.hex("9e04ce686a32f6e8a7fa95f7"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x16482c10f91debbdL), RecipeOps.slice(s, 5, 9)))
}

internal fun r075(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(6,8,30,12,31,21,11,13,16,22,9,29,27,15,0,19,18,23,3,2,4,17,24,5,26,10,7,14,20,28,25,1))
    val b = RecipeOps.addConst(a, 0xf6)
    val c = RecipeOps.rotl8(b, 4)
    val d = RecipeOps.xorConst(c, 0x53)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x675d7af6), RecipeOps.hex("fea0f4370456b124ed3be4ecaace77d5")))
}

internal fun r076(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x468f973f), RecipeOps.int32BE(0x1b0ca889), RecipeOps.int64LE(0x7ece33362c26c48dL))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 15, 6), RecipeOps.hex("a37dc8b268028032")))
}

internal fun r077(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.reverse(s)
    val b = RecipeOps.xorConst(a, 0x72)
    val c = RecipeOps.delta(b)
    val d = RecipeOps.addConst(c, 0xcd)
    val e = RecipeOps.rotl8(d, 2)
    return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("ff22db2d43d3ffd3886874bf"), RecipeOps.int32LE(0x1a305c3e)))
}

internal fun r078(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val box = RecipeOps.hex("b6ad93bcb9ed2a6e6a0dec23e7ec615d")
    val a = RecipeOps.sbox(s, box)
    val b = RecipeOps.weave(a, RecipeOps.slice(s, 10, 9), 0x0ce7)
    return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x370fab7df0b4efc1L), RecipeOps.hex("88c4e70c0e1e9989b5586272")))
}

internal fun r079(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 8, 10), RecipeOps.hex("f16bdbb9882b7217"), RecipeOps.int32LE(0x7c5967a1)))
    val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 13, 9), RecipeOps.hex("f2e1ac29"), RecipeOps.int32BE(0x5fc4508b)))
    val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))
    return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("e5668084"), RecipeOps.slice(s, 6, 6)))
}

internal fun r080(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("795d50dee86a572e7e3f669e"), s, RecipeOps.int32BE(0x3b41b46c)))
    h = RecipeOps.hmacSha256(h, RecipeOps.hex("c4e15edb610e2f2e"), RecipeOps.slice(s, 0, 6))
    val p = RecipeOps.permute(h, intArrayOf(2,12,8,18,5,28,22,13,0,27,16,20,31,11,14,29,26,30,19,6,1,17,21,15,10,23,9,3,7,24,4,25))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x717aad5faf4cd10fL), RecipeOps.hex("bc170a85")))
}

internal fun r081(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 10, 11), RecipeOps.hex("9bcebde5"), RecipeOps.slice(s, 9, 7))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(24,30,21,3,25,18,9,5,7,27,31,14,19,10,0,2,29,6,26,1,20,28,22,15,13,12,11,23,16,8,17,4))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x160c5d84), RecipeOps.hex("c6425441b9c9b0f4079a8681")))
}

internal fun r082(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("be5d14e79476a362ac5dfe95"), s, RecipeOps.int32LE(0x1ae4e844))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 12, 11), RecipeOps.hex("fb747dcb25e30952308f67f0bbc4ee5c"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x7f2bef1c14c8209dL), RecipeOps.slice(s, 14, 10)))
}

internal fun r083(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(30,26,5,7,21,19,13,0,14,17,18,20,10,28,8,2,25,12,6,3,23,22,4,31,1,29,16,24,27,15,9,11))
    val b = RecipeOps.addConst(a, 0xab)
    val c = RecipeOps.rotl8(b, 7)
    val d = RecipeOps.xorConst(c, 0x15)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x0c47e8c6), RecipeOps.hex("76cad0eb")))
}

internal fun r084(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x76dc1bd7), RecipeOps.int32BE(0x509a874d), RecipeOps.int64LE(0x20d85ad722588b4aL))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 23, 8), RecipeOps.hex("c8a40477")))
}

internal fun r085(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.reverse(s)
    val b = RecipeOps.xorConst(a, 0x0b)
    val c = RecipeOps.delta(b)
    val d = RecipeOps.addConst(c, 0xdb)
    val e = RecipeOps.rotl8(d, 3)
    return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("9fcfdc8517028cdf"), RecipeOps.int32LE(0x73447172)))
}

internal fun r086(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val box = RecipeOps.hex("5852179f62ace961b7757f506ca4321b")
    val a = RecipeOps.sbox(s, box)
    val b = RecipeOps.weave(a, RecipeOps.slice(s, 18, 11), 0xda4f)
    return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x36ed155b44b26e16L), RecipeOps.hex("02ec1832cae201b8b085b5e3")))
}

internal fun r087(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 15, 7), RecipeOps.hex("f7f3a7a22beddacd"), RecipeOps.int32LE(0x09c574eb)))
    val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 2, 6), RecipeOps.hex("f4387daf818225a3da59fd9a"), RecipeOps.int32BE(0x151e0210)))
    val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))
    return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("d4e2b962"), RecipeOps.slice(s, 9, 6)))
}

internal fun r088(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("7fe26ca627823e21"), s, RecipeOps.int32BE(0x22f49a27)))
    h = RecipeOps.hmacSha256(h, RecipeOps.hex("65e651723dce4cbb"), RecipeOps.slice(s, 17, 4))
    val p = RecipeOps.permute(h, intArrayOf(4,28,24,20,16,30,8,19,3,21,18,23,27,9,14,17,22,26,31,11,12,6,7,0,13,25,5,29,1,10,15,2))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x71cfd5f34120eda0L), RecipeOps.hex("14bd310e6fac9ed0")))
}

internal fun r089(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 17, 12), RecipeOps.hex("eaaf01f26a154b766a181be8460ac22b"), RecipeOps.slice(s, 1, 6))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(22,2,19,10,1,20,21,14,5,27,28,12,29,30,31,9,8,7,24,17,3,4,16,18,15,25,6,13,11,0,26,23))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x6e5907c5), RecipeOps.hex("278af226cb28c5be")))
}

internal fun r090(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("97f03e8af72df0b3"), s, RecipeOps.int32LE(0x73a70c0e))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 4, 10), RecipeOps.hex("8131e04c1c30dfbfb7ed3e4b3c23e3e1"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x1646db723a49210cL), RecipeOps.slice(s, 16, 8)))
}

internal fun r091(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(0,16,14,27,19,30,1,15,8,3,4,13,10,22,17,6,25,24,5,12,9,11,7,26,31,28,23,21,2,20,18,29))
    val b = RecipeOps.addConst(a, 0xb4)
    val c = RecipeOps.rotl8(b, 4)
    val d = RecipeOps.xorConst(c, 0xe1)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x219accf1), RecipeOps.hex("25055bf133c9e81f45334cfe154d421e")))
}

internal fun r092(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x45b037d9), RecipeOps.int32BE(0x730f7283), RecipeOps.int64LE(0x0bc3af56740fec3cL))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 18, 12), RecipeOps.hex("716023e6")))
}

internal fun r093(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.reverse(s)
    val b = RecipeOps.xorConst(a, 0x0f)
    val c = RecipeOps.delta(b)
    val d = RecipeOps.addConst(c, 0x59)
    val e = RecipeOps.rotl8(d, 5)
    return RecipeOps.sha256(RecipeOps.cat(e, RecipeOps.hex("6bb9a862d13909f339ae1ef5c58fdab2"), RecipeOps.int32LE(0x2028e00c)))
}

internal fun r094(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val box = RecipeOps.hex("4e056810b9c10522068d2dc16d67e552")
    val a = RecipeOps.sbox(s, box)
    val b = RecipeOps.weave(a, RecipeOps.slice(s, 3, 16), 0xef7d)
    return RecipeOps.sha256(RecipeOps.cat(b, RecipeOps.int64LE(0x323fa1dd47d979f8L), RecipeOps.hex("0cdc14f6f946db9c3e10bf9dbc0f5a21")))
}

internal fun r095(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val left = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 12, 8), RecipeOps.hex("2c0355d9"), RecipeOps.int32LE(0x0afcb19e)))
    val right = RecipeOps.sha256(RecipeOps.cat(RecipeOps.slice(s, 7, 7), RecipeOps.hex("1cdf17ce"), RecipeOps.int32BE(0x65c1a02c)))
    val mixed = RecipeOps.xor(left, RecipeOps.reverse(right))
    return RecipeOps.sha256(RecipeOps.cat(mixed, RecipeOps.hex("dba9b554187d315f802dcbf2"), RecipeOps.slice(s, 18, 6)))
}

internal fun r096(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    var h = RecipeOps.sha256(RecipeOps.cat(RecipeOps.hex("6944edf13dca62ddb4124271"), s, RecipeOps.int32BE(0x53a3c9a0)))
    h = RecipeOps.hmacSha256(h, RecipeOps.hex("9d664caa7e4befd66af505ef8c543ed0"), RecipeOps.slice(s, 4, 10))
    val p = RecipeOps.permute(h, intArrayOf(30,7,5,10,22,9,21,11,23,18,0,14,29,19,12,28,31,8,3,20,27,25,15,26,13,1,17,4,6,2,16,24))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int64LE(0x5c9eaa87bb85c325L), RecipeOps.hex("fff07f2f")))
}

internal fun r097(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val f = RecipeOps.cat(RecipeOps.slice(s, 18, 6), RecipeOps.hex("9ea3635be093b5b3ae68e540fde7b030"), RecipeOps.slice(s, 1, 9))
    val g = RecipeOps.sha256(f)
    val p = RecipeOps.permute(g, intArrayOf(28,12,25,6,24,31,1,5,22,29,0,7,10,14,2,8,9,23,26,27,16,20,13,18,15,17,3,11,4,21,30,19))
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.int32BE(0x440837e0), RecipeOps.hex("9bc86be1ccd957346a997db0")))
}

internal fun r098(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val k = RecipeOps.hmacSha256(RecipeOps.hex("ead97eaf8a50d37bdbef8a7df9d607f987247803ad047bdb18130a73be1f8bf2"), s, RecipeOps.int32LE(0x70186ac5))
    val m = RecipeOps.hmacSha256(k, RecipeOps.slice(s, 4, 10), RecipeOps.hex("d14a73cd7ee34cbb15a168cc"))
    return RecipeOps.sha256(RecipeOps.cat(m, RecipeOps.int64LE(0x535b5895fd02260bL), RecipeOps.slice(s, 14, 5)))
}

internal fun r099(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val a = RecipeOps.permute(s, intArrayOf(5,12,18,0,13,7,30,9,28,22,17,19,4,23,6,26,21,25,31,24,3,1,20,11,29,14,8,10,27,2,16,15))
    val b = RecipeOps.addConst(a, 0x45)
    val c = RecipeOps.rotl8(b, 3)
    val d = RecipeOps.xorConst(c, 0xa4)
    return RecipeOps.sha256(RecipeOps.cat(d, RecipeOps.int32BE(0x61f20e86), RecipeOps.hex("0196c55f64a57bef2379f14e657093d8")))
}

internal fun r100(rt: VaultRuntime.Context): ByteArray {
    val s = base(rt)
    val v = RecipeOps.cat(RecipeOps.int32LE(0x299bc87f), RecipeOps.int32BE(0x7eefc6f8), RecipeOps.int64LE(0x749146ba7824afa2L))
    val w = RecipeOps.xor(s, RecipeOps.repeatTo(v, 32))
    val p = RecipeOps.nibbleSwap(w)
    return RecipeOps.sha256(RecipeOps.cat(p, RecipeOps.slice(s, 20, 7), RecipeOps.hex("08ea8cae")))
}

object CandidateRecipes {
    fun ikm(index: Int, rt: VaultRuntime.Context): ByteArray = when (index) {
        1 -> r001(rt)
        2 -> r002(rt)
        3 -> r003(rt)
        4 -> r004(rt)
        5 -> r005(rt)
        6 -> r006(rt)
        7 -> r007(rt)
        8 -> r008(rt)
        9 -> r009(rt)
        10 -> r010(rt)
        11 -> r011(rt)
        12 -> r012(rt)
        13 -> r013(rt)
        14 -> r014(rt)
        15 -> r015(rt)
        16 -> r016(rt)
        17 -> r017(rt)
        18 -> r018(rt)
        19 -> r019(rt)
        20 -> r020(rt)
        21 -> r021(rt)
        22 -> r022(rt)
        23 -> r023(rt)
        24 -> r024(rt)
        25 -> r025(rt)
        26 -> r026(rt)
        27 -> r027(rt)
        28 -> r028(rt)
        29 -> r029(rt)
        30 -> r030(rt)
        31 -> r031(rt)
        32 -> r032(rt)
        33 -> r033(rt)
        34 -> r034(rt)
        35 -> r035(rt)
        36 -> r036(rt)
        37 -> r037(rt)
        38 -> r038(rt)
        39 -> r039(rt)
        40 -> r040(rt)
        41 -> r041(rt)
        42 -> r042(rt)
        43 -> r043(rt)
        44 -> r044(rt)
        45 -> r045(rt)
        46 -> r046(rt)
        47 -> r047(rt)
        48 -> r048(rt)
        49 -> r049(rt)
        50 -> r050(rt)
        51 -> r051(rt)
        52 -> r052(rt)
        53 -> r053(rt)
        54 -> r054(rt)
        55 -> r055(rt)
        56 -> r056(rt)
        57 -> r057(rt)
        58 -> r058(rt)
        59 -> r059(rt)
        60 -> r060(rt)
        61 -> r061(rt)
        62 -> r062(rt)
        63 -> r063(rt)
        64 -> r064(rt)
        65 -> r065(rt)
        66 -> r066(rt)
        67 -> r067(rt)
        68 -> r068(rt)
        69 -> r069(rt)
        70 -> r070(rt)
        71 -> r071(rt)
        72 -> r072(rt)
        73 -> r073(rt)
        74 -> r074(rt)
        75 -> r075(rt)
        76 -> r076(rt)
        77 -> r077(rt)
        78 -> r078(rt)
        79 -> r079(rt)
        80 -> r080(rt)
        81 -> r081(rt)
        82 -> r082(rt)
        83 -> r083(rt)
        84 -> r084(rt)
        85 -> r085(rt)
        86 -> r086(rt)
        87 -> r087(rt)
        88 -> r088(rt)
        89 -> r089(rt)
        90 -> r090(rt)
        91 -> r091(rt)
        92 -> r092(rt)
        93 -> r093(rt)
        94 -> r094(rt)
        95 -> r095(rt)
        96 -> r096(rt)
        97 -> r097(rt)
        98 -> r098(rt)
        99 -> r099(rt)
        100 -> r100(rt)
        else -> throw IllegalArgumentException("unknown candidate index")
    }
}
