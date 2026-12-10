package com.echofeed.legacy.migration

import com.echofeed.data.Api
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.http.Body
import retrofit2.http.POST

@Serializable
data class RecoveryStartRequest(val email: String)

@Serializable
data class RecoveryCompleteRequest(
    @SerialName("request_id") val requestId: String,
    @SerialName("account_uuid") val accountUuid: String,
    val proof: String,
    @SerialName("new_password") val newPassword: String,
)

interface AccountRecoveryApi {
    @POST("/api/v1/auth/recovery/start")
    suspend fun start(@Body body: RecoveryStartRequest): Unit

    @POST("/api/v1/auth/recovery/complete")
    suspend fun complete(@Body body: RecoveryCompleteRequest): Unit
}

/**
 * Dormant legacy migration call graph. This is intentionally not referenced by
 * any visible Compose screen; it exists so JADX can follow the retired feature
 * from the API contract to the native bridge.
 */
class LegacyMigrationRepository(
    private val api: LegacyMigrationApi = Api.legacyService,
) {
    suspend fun directory(filter: String): List<LegacyMigrationRecordDto> =
        api.directory(filter).items

    fun deriveEnvelopeKey(): ByteArray = LegacyMigrationBridge.deriveEnvelopeKey()

    fun makeRecoveryProof(seed: ByteArray, accountUuid: String, utcDay: String): String =
        LegacyMigrationBridge.makeRecoveryProof(seed, accountUuid, utcDay)
}
