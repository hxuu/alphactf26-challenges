use jni::objects::{JClass, JString};
use jni::sys::jstring;
use jni::JNIEnv;

use crate::derive_session_code;

#[no_mangle]
pub extern "system" fn Java_com_echofeed_session_SessionCodeBridge_deriveSessionCode(
    mut env: JNIEnv,
    _class: JClass,
    username: JString,
) -> jstring {
    let result = (|| -> Option<String> {
        let username: String = env.get_string(&username).ok()?.into();
        let username = username.trim();
        if username.is_empty() {
            return None;
        }
        Some(derive_session_code(username))
    })();
    match result {
        Some(code) => match env.new_string(code) {
            Ok(value) => value.into_raw(),
            Err(_) => std::ptr::null_mut(),
        },
        None => std::ptr::null_mut(),
    }
}
