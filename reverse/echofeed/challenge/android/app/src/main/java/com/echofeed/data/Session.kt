package com.echofeed.data

object Session {
    var user: UserDto? = null
        private set

    fun apply(response: SessionResponse) {
        user = response.user
        Api.accessToken = response.accessToken
    }

    fun updateUser(value: UserDto) {
        user = value
    }

    fun clear() {
        user = null
        Api.accessToken = ""
    }

    fun isLoggedIn(): Boolean = user != null && Api.accessToken.isNotBlank()
}
