package com.echofeed.ui

import retrofit2.HttpException

fun friendlyError(error: Throwable): String {
    if (error is HttpException) {
        val body = error.response()?.errorBody()?.string()
        if (!body.isNullOrBlank()) {
            return body.take(300)
        }
        return "Request failed (${error.code()})"
    }
    return error.message ?: "Network error"
}
