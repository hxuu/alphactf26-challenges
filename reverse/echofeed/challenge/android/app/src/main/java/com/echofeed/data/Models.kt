package com.echofeed.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class UserDto(
    val id: String,
    val username: String,
    val email: String? = null,
    val bio: String = "",
    @SerialName("avatar_url") val avatarUrl: String? = null,
    @SerialName("created_at") val createdAt: String = "",
)

@Serializable
data class AuthResponse(
    @SerialName("access_token") val accessToken: String,
    @SerialName("refresh_token") val refreshToken: String,
    @SerialName("expires_in") val expiresIn: Int,
    val user: UserDto,
)

@Serializable
data class RegisterRequest(val username: String, val email: String, val password: String)

@Serializable
data class LoginRequest(val username: String, val password: String)

@Serializable
data class RefreshRequest(@SerialName("refresh_token") val refreshToken: String)

@Serializable
data class ChangePasswordRequest(
    @SerialName("current_password") val currentPassword: String,
    @SerialName("new_password") val newPassword: String,
)

@Serializable
data class PostDto(
    val id: String,
    val body: String,
    @SerialName("created_at") val createdAt: String,
    val author: AuthorDto,
)

@Serializable
data class AuthorDto(val id: String, val username: String)

@Serializable
data class FeedResponse(val posts: List<PostDto>)

@Serializable
data class CreatePostRequest(val body: String)

@Serializable
data class CreatePostResponse(val post: PostDto)

@Serializable
data class ProfileResponse(
    val user: UserDto,
    val posts: List<PostDto> = emptyList(),
    val followers: Int = 0,
    val following: Int = 0,
    @SerialName("is_following") val isFollowing: Boolean = false,
)

@Serializable
data class SearchResponse(val users: List<UserDto>)

@Serializable
data class ConversationDto(
    val id: String,
    @SerialName("other_user_id") val otherUserId: String,
    @SerialName("other_username") val otherUsername: String,
    @SerialName("last_message") val lastMessage: String,
    @SerialName("last_message_at") val lastMessageAt: String,
)

@Serializable
data class ConversationsResponse(val conversations: List<ConversationDto>)

@Serializable
data class MessageDto(
    val id: String,
    @SerialName("conversation_id") val conversationId: String,
    @SerialName("sender_id") val senderId: String,
    val body: String,
    @SerialName("created_at") val createdAt: String,
)

@Serializable
data class MessagesResponse(val messages: List<MessageDto>)

@Serializable
data class SendMessageRequest(val body: String)

@Serializable
data class SendMessageResponse(val message: MessageDto)

@Serializable
data class MeResponse(val user: UserDto)

@Serializable
data class StatusResponse(val status: String)
