use jni::objects::{JByteArray, JClass, JString};
use jni::sys::{jbyteArray, jstring};
use jni::JNIEnv;

use crate::{derive_envelope_key, make_recovery_proof};

#[no_mangle]
pub extern "system" fn Java_com_echofeed_legacy_migration_LegacyMigrationBridge_deriveEnvelopeKey(
    env: JNIEnv,
    _class: JClass,
) -> jbyteArray {
    let key = derive_envelope_key();
    match env.byte_array_from_slice(&key) {
        Ok(array) => array.into_raw(),
        Err(_) => std::ptr::null_mut(),
    }
}

#[no_mangle]
pub extern "system" fn Java_com_echofeed_legacy_migration_LegacyMigrationBridge_makeRecoveryProof(
    mut env: JNIEnv,
    _class: JClass,
    seed: JByteArray,
    account_uuid: JString,
    utc_day: JString,
) -> jstring {
    let result = (|| -> Option<String> {
        let seed = env.convert_byte_array(seed).ok()?;
        let account_uuid: String = env.get_string(&account_uuid).ok()?.into();
        let utc_day: String = env.get_string(&utc_day).ok()?.into();
        make_recovery_proof(&seed, &account_uuid, &utc_day)
    })();
    match result {
        Some(proof) => match env.new_string(proof) {
            Ok(value) => value.into_raw(),
            Err(_) => std::ptr::null_mut(),
        },
        None => std::ptr::null_mut(),
    }
}
