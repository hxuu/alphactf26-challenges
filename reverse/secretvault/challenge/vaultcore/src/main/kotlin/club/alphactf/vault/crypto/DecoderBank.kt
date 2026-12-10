package club.alphactf.vault.crypto

/**
 * Exactly 100 public JVM-callable decoder candidates.
 *
 * Each method accepts the same envelope bytes and returns a 96-byte
 * record. Only the matching candidate produces a valid VLT1 record;
 * every other candidate returns a deterministic 96-byte decoy.
 */
object DecoderBank {
    @JvmStatic
    fun d001(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 1) { rt -> r001(rt) }

    @JvmStatic
    fun d002(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 2) { rt -> r002(rt) }

    @JvmStatic
    fun d003(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 3) { rt -> r003(rt) }

    @JvmStatic
    fun d004(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 4) { rt -> r004(rt) }

    @JvmStatic
    fun d005(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 5) { rt -> r005(rt) }

    @JvmStatic
    fun d006(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 6) { rt -> r006(rt) }

    @JvmStatic
    fun d007(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 7) { rt -> r007(rt) }

    @JvmStatic
    fun d008(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 8) { rt -> r008(rt) }

    @JvmStatic
    fun d009(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 9) { rt -> r009(rt) }

    @JvmStatic
    fun d010(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 10) { rt -> r010(rt) }

    @JvmStatic
    fun d011(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 11) { rt -> r011(rt) }

    @JvmStatic
    fun d012(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 12) { rt -> r012(rt) }

    @JvmStatic
    fun d013(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 13) { rt -> r013(rt) }

    @JvmStatic
    fun d014(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 14) { rt -> r014(rt) }

    @JvmStatic
    fun d015(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 15) { rt -> r015(rt) }

    @JvmStatic
    fun d016(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 16) { rt -> r016(rt) }

    @JvmStatic
    fun d017(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 17) { rt -> r017(rt) }

    @JvmStatic
    fun d018(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 18) { rt -> r018(rt) }

    @JvmStatic
    fun d019(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 19) { rt -> r019(rt) }

    @JvmStatic
    fun d020(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 20) { rt -> r020(rt) }

    @JvmStatic
    fun d021(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 21) { rt -> r021(rt) }

    @JvmStatic
    fun d022(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 22) { rt -> r022(rt) }

    @JvmStatic
    fun d023(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 23) { rt -> r023(rt) }

    @JvmStatic
    fun d024(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 24) { rt -> r024(rt) }

    @JvmStatic
    fun d025(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 25) { rt -> r025(rt) }

    @JvmStatic
    fun d026(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 26) { rt -> r026(rt) }

    @JvmStatic
    fun d027(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 27) { rt -> r027(rt) }

    @JvmStatic
    fun d028(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 28) { rt -> r028(rt) }

    @JvmStatic
    fun d029(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 29) { rt -> r029(rt) }

    @JvmStatic
    fun d030(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 30) { rt -> r030(rt) }

    @JvmStatic
    fun d031(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 31) { rt -> r031(rt) }

    @JvmStatic
    fun d032(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 32) { rt -> r032(rt) }

    @JvmStatic
    fun d033(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 33) { rt -> r033(rt) }

    @JvmStatic
    fun d034(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 34) { rt -> r034(rt) }

    @JvmStatic
    fun d035(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 35) { rt -> r035(rt) }

    @JvmStatic
    fun d036(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 36) { rt -> r036(rt) }

    @JvmStatic
    fun d037(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 37) { rt -> r037(rt) }

    @JvmStatic
    fun d038(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 38) { rt -> r038(rt) }

    @JvmStatic
    fun d039(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 39) { rt -> r039(rt) }

    @JvmStatic
    fun d040(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 40) { rt -> r040(rt) }

    @JvmStatic
    fun d041(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 41) { rt -> r041(rt) }

    @JvmStatic
    fun d042(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 42) { rt -> r042(rt) }

    @JvmStatic
    fun d043(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 43) { rt -> r043(rt) }

    @JvmStatic
    fun d044(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 44) { rt -> r044(rt) }

    @JvmStatic
    fun d045(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 45) { rt -> r045(rt) }

    @JvmStatic
    fun d046(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 46) { rt -> r046(rt) }

    @JvmStatic
    fun d047(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 47) { rt -> r047(rt) }

    @JvmStatic
    fun d048(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 48) { rt -> r048(rt) }

    @JvmStatic
    fun d049(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 49) { rt -> r049(rt) }

    @JvmStatic
    fun d050(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 50) { rt -> r050(rt) }

    @JvmStatic
    fun d051(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 51) { rt -> r051(rt) }

    @JvmStatic
    fun d052(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 52) { rt -> r052(rt) }

    @JvmStatic
    fun d053(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 53) { rt -> r053(rt) }

    @JvmStatic
    fun d054(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 54) { rt -> r054(rt) }

    @JvmStatic
    fun d055(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 55) { rt -> r055(rt) }

    @JvmStatic
    fun d056(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 56) { rt -> r056(rt) }

    @JvmStatic
    fun d057(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 57) { rt -> r057(rt) }

    @JvmStatic
    fun d058(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 58) { rt -> r058(rt) }

    @JvmStatic
    fun d059(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 59) { rt -> r059(rt) }

    @JvmStatic
    fun d060(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 60) { rt -> r060(rt) }

    @JvmStatic
    fun d061(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 61) { rt -> r061(rt) }

    @JvmStatic
    fun d062(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 62) { rt -> r062(rt) }

    @JvmStatic
    fun d063(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 63) { rt -> r063(rt) }

    @JvmStatic
    fun d064(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 64) { rt -> r064(rt) }

    @JvmStatic
    fun d065(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 65) { rt -> r065(rt) }

    @JvmStatic
    fun d066(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 66) { rt -> r066(rt) }

    @JvmStatic
    fun d067(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 67) { rt -> r067(rt) }

    @JvmStatic
    fun d068(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 68) { rt -> r068(rt) }

    @JvmStatic
    fun d069(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 69) { rt -> r069(rt) }

    @JvmStatic
    fun d070(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 70) { rt -> r070(rt) }

    @JvmStatic
    fun d071(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 71) { rt -> r071(rt) }

    @JvmStatic
    fun d072(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 72) { rt -> r072(rt) }

    @JvmStatic
    fun d073(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 73) { rt -> r073(rt) }

    @JvmStatic
    fun d074(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 74) { rt -> r074(rt) }

    @JvmStatic
    fun d075(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 75) { rt -> r075(rt) }

    @JvmStatic
    fun d076(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 76) { rt -> r076(rt) }

    @JvmStatic
    fun d077(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 77) { rt -> r077(rt) }

    @JvmStatic
    fun d078(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 78) { rt -> r078(rt) }

    @JvmStatic
    fun d079(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 79) { rt -> r079(rt) }

    @JvmStatic
    fun d080(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 80) { rt -> r080(rt) }

    @JvmStatic
    fun d081(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 81) { rt -> r081(rt) }

    @JvmStatic
    fun d082(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 82) { rt -> r082(rt) }

    @JvmStatic
    fun d083(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 83) { rt -> r083(rt) }

    @JvmStatic
    fun d084(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 84) { rt -> r084(rt) }

    @JvmStatic
    fun d085(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 85) { rt -> r085(rt) }

    @JvmStatic
    fun d086(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 86) { rt -> r086(rt) }

    @JvmStatic
    fun d087(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 87) { rt -> r087(rt) }

    @JvmStatic
    fun d088(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 88) { rt -> r088(rt) }

    @JvmStatic
    fun d089(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 89) { rt -> r089(rt) }

    @JvmStatic
    fun d090(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 90) { rt -> r090(rt) }

    @JvmStatic
    fun d091(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 91) { rt -> r091(rt) }

    @JvmStatic
    fun d092(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 92) { rt -> r092(rt) }

    @JvmStatic
    fun d093(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 93) { rt -> r093(rt) }

    @JvmStatic
    fun d094(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 94) { rt -> r094(rt) }

    @JvmStatic
    fun d095(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 95) { rt -> r095(rt) }

    @JvmStatic
    fun d096(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 96) { rt -> r096(rt) }

    @JvmStatic
    fun d097(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 97) { rt -> r097(rt) }

    @JvmStatic
    fun d098(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 98) { rt -> r098(rt) }

    @JvmStatic
    fun d099(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 99) { rt -> r099(rt) }

    @JvmStatic
    fun d100(encryptedEnvelope: ByteArray?): ByteArray = open(encryptedEnvelope, 100) { rt -> r100(rt) }

    private inline fun open(
        encryptedEnvelope: ByteArray?,
        index: Int,
        recipe: (VaultRuntime.Context) -> ByteArray,
    ): ByteArray = try {
        val envelope = encryptedEnvelope ?: ByteArray(0)
        VaultEnvelope.openCandidate(envelope, recipe(VaultRuntime.requireContext()), index)
    } catch (_: Throwable) {
        VaultEnvelope.decoy(encryptedEnvelope, index)
    }
}
