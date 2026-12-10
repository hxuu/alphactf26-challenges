package com.echofeed.legacy.migration

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class LegacyMigrationRecordDto(
    @SerialName("account_uuid") val accountUuid: String,
    @SerialName("display_name") val displayName: String,
    @SerialName("envelope_b64") val envelopeB64: String? = null,
)

@Serializable
data class LegacyDirectoryResponse(val items: List<LegacyMigrationRecordDto> = emptyList())
