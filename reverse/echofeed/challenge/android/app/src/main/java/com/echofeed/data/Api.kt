package com.echofeed.data

import com.echofeed.BuildConfig
import com.echofeed.legacy.migration.LegacyMigrationApi
import com.jakewharton.retrofit2.converter.kotlinx.serialization.asConverterFactory
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import java.util.concurrent.TimeUnit

interface EchoApi {
    @POST("/api/v1/auth/register")
    suspend fun register(@Body body: RegisterRequest): AuthResponse

    @POST("/api/v1/auth/login")
    suspend fun login(@Body body: LoginRequest): AuthResponse

    @POST("/api/v1/auth/refresh")
    suspend fun refresh(@Body body: RefreshRequest): AuthResponse

    @POST("/api/v1/auth/logout")
    suspend fun logout(@Body body: RefreshRequest)

    @GET("/api/v1/me")
    suspend fun me(): MeResponse

    @POST("/api/v1/auth/change-password")
    suspend fun changePassword(@Body body: ChangePasswordRequest)

    @GET("/api/v1/feed")
    suspend fun feed(): FeedResponse

    @POST("/api/v1/posts")
    suspend fun createPost(@Body body: CreatePostRequest): CreatePostResponse

    @GET("/api/v1/users/{handle}")
    suspend fun user(@Path("handle") handle: String): ProfileResponse

    @POST("/api/v1/users/{id}/follow")
    suspend fun follow(@Path("id") id: String)

    @DELETE("/api/v1/users/{id}/follow")
    suspend fun unfollow(@Path("id") id: String)

    @GET("/api/v1/search")
    suspend fun search(@Query("q") query: String): SearchResponse

    @GET("/api/v1/messages/conversations")
    suspend fun conversations(): ConversationsResponse

    @GET("/api/v1/messages/conversations/{id}")
    suspend fun messages(@Path("id") id: String): MessagesResponse

    @POST("/api/v1/messages/conversations/{id}/messages")
    suspend fun sendMessage(@Path("id") id: String, @Body body: SendMessageRequest): SendMessageResponse
}

object Api {
    var baseUrl: String = BuildConfig.DEFAULT_API_BASE
    var teamToken: String = ""
    var accessToken: String = ""

    private var retrofit: Retrofit? = null

    val service: EchoApi
        get() {
            ensureRetrofit()
            return retrofit!!.create(EchoApi::class.java)
        }

    val legacyService: LegacyMigrationApi
        get() {
            ensureRetrofit()
            return retrofit!!.create(LegacyMigrationApi::class.java)
        }

    fun configure(baseUrl: String, teamToken: String, accessToken: String = "") {
        this.baseUrl = normalizeBase(baseUrl.trim())
        this.teamToken = teamToken.trim()
        this.accessToken = accessToken
        retrofit = null
    }

    fun normalizeBase(value: String): String {
        val trimmed = value.trim()
        return if (trimmed.endsWith("/")) trimmed else "$trimmed/"
    }

    private fun ensureRetrofit() {
        if (retrofit != null) return
        val json = Json {
            ignoreUnknownKeys = true
            explicitNulls = false
        }
        val client = OkHttpClient.Builder()
            .addInterceptor { chain ->
                val builder = chain.request().newBuilder()
                if (teamToken.isNotBlank()) {
                    builder.header("X-RCTF-Token", teamToken)
                }
                if (accessToken.isNotBlank()) {
                    builder.header("Authorization", "Bearer $accessToken")
                }
                chain.proceed(builder.build())
            }
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .build()
        retrofit = Retrofit.Builder()
            .baseUrl(normalizeBase(baseUrl))
            .client(client)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
    }
}
