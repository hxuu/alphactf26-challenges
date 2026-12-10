package com.echofeed.legacy.migration

object LegacyMigrationContract {
    const val ROUTE = "/api/legacy/v1/migration/directory"
    const val FILTER_PARAMETER = "filter"
    const val TABLE = "legacy_migration_records"
    const val ACCOUNT_COLUMN = "account_uuid"
    const val DISPLAY_NAME_COLUMN = "display_name"
    const val ENVELOPE_COLUMN = "envelope_b64"
    const val FORMAT_VERSION = 1
    const val ENVELOPE_MAGIC = "EMB1"
}
