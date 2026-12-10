package com.echofeed.data

object Session {
    var user: UserDto? = null
        private set
    var refreshToken: String = ""
        private set

    fun apply(auth: AuthResponse) {
        user = auth.user
        refreshToken = auth.refreshToken
        Api.accessToken = auth.accessToken
    }

    fun updateUser(value: UserDto) {
        user = value
    }

    fun clear() {
        user = null
        refreshToken = ""
        Api.accessToken = ""
    }

    fun isLoggedIn(): Boolean = user != null && Api.accessToken.isNotBlank()
}
