// Deliberately recoverable client-side root material. This is a CTF artifact,
// not a production secret. The backend uses the same value from its private env.
static ROOT_SECRET: [u8; 32] = [
    0xc3, 0x4b, 0xb3, 0x90, 0x61, 0xb6, 0x79, 0x39, 0xfc, 0xd7, 0xf4, 0x5e, 0x41, 0xf5, 0xf7, 0x41,
    0x81, 0xc1, 0xdb, 0xda, 0x62, 0xf5, 0x9c, 0x97, 0x87, 0x91, 0x1e, 0xcb, 0xcd, 0x29, 0x4a, 0x34,
];

// Keep the simplified format clues visible for static analysis.
#[used]
static ENVELOPE_MAGIC: [u8; 4] = *b"EMB1";
#[used]
static ENVELOPE_CIPHER: &[u8] = b"AES-256-GCM";

pub fn derive_envelope_key() -> [u8; 32] {
    ROOT_SECRET
}

// The simplified recovery proof is the recovery seed itself, encoded as
// lowercase hex. The UUID and date are accepted for API compatibility but are
// not part of the proof.
pub fn make_recovery_proof(seed: &[u8], _account_uuid: &str, _utc_day: &str) -> Option<String> {
    if seed.len() != 32 {
        return None;
    }
    Some(seed.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn envelope_key_is_root_secret() {
        assert_eq!(
            hex(&derive_envelope_key()),
            "c34bb39061b67939fcd7f45e41f5f74181c1dbda62f59c9787911ecbcd294a34"
        );
    }

    #[test]
    fn recovery_proof_is_seed_hex() {
        let seed: Vec<u8> = (0..32).collect();
        let proof = make_recovery_proof(&seed, "12345678-1234-4234-8234-123456789abc", "2026-12-10")
            .expect("proof");
        assert_eq!(
            proof,
            "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
        );
    }

    #[test]
    fn malformed_seed_is_rejected() {
        let seed: Vec<u8> = (0..31).collect();
        assert!(make_recovery_proof(&seed, "12345678-1234-4234-8234-123456789abc", "2026-12-10").is_none());
    }

    fn hex(value: &[u8]) -> String {
        value.iter().map(|byte| format!("{byte:02x}")).collect()
    }
}

mod jni_bridge;
