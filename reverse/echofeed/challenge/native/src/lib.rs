use sha2::{Digest, Sha256};

// Hardcoded client-side session-code material. This is a CTF artifact and is
// intentionally recoverable from the shipped library.
static SESSION_SECRET: &[u8] = b"echofeed-session-secret-2026";

#[used]
static SESSION_CODE_LABEL: &[u8] = b"session-code-v1";

pub fn derive_session_code(username: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(SESSION_SECRET);
    hasher.update(b":");
    hasher.update(username.trim().to_lowercase().as_bytes());
    hex(hasher.finalize().as_slice())
}

fn hex(value: &[u8]) -> String {
    value.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alice_code_matches_vector() {
        assert_eq!(
            derive_session_code("alice"),
            "2cd1f0c2e888aa4a98d72be19122a04f91e873c46a0856f5ab06f2370c783d07"
        );
    }

    #[test]
    fn username_is_case_insensitive() {
        assert_eq!(derive_session_code("ALICE"), derive_session_code("alice"));
    }
}

mod jni_bridge;
