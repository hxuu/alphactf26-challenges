package com.echofeed.legacy.migration

import retrofit2.http.GET
import retrofit2.http.Query

interface LegacyMigrationApi {
    @GET("/api/legacy/v1/migration/directory")
    suspend fun directory(@Query("filter") filter: String): LegacyDirectoryResponse
}
