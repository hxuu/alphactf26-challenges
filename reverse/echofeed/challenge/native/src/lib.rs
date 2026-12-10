use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use hmac::{Hmac, Mac};
use sha2::Sha256;

type HmacSha256 = Hmac<Sha256>;

const HKDF_SALT: &[u8] = b"EchoFeed/legacy-migration/v1";
const HKDF_INFO: &[u8] = b"recovery-envelope";

// Deliberately recoverable client-side root material. This is a CTF artifact,
// not a production secret. The backend uses the same value from its private env.
static ROOT_SECRET: [u8; 32] = [
    0xc3, 0x4b, 0xb3, 0x90, 0x61, 0xb6, 0x79, 0x39, 0xfc, 0xd7, 0xf4, 0x5e, 0x41, 0xf5, 0xf7, 0x41,
    0x81, 0xc1, 0xdb, 0xda, 0x62, 0xf5, 0x9c, 0x97, 0x87, 0x91, 0x1e, 0xcb, 0xcd, 0x29, 0x4a, 0x34,
];

// Keep the format clues visible for static analysis.
#[used]
static ENVELOPE_MAGIC: [u8; 4] = *b"EMB1";
#[used]
static ENVELOPE_AAD: [u8; 27] = *b"echofeed:legacy-envelope:v1";
#[used]
static PROOF_PREFIX: &[u8] = b"echofeed-recovery-v1";

fn hkdf_sha256(ikm: &[u8], salt: &[u8], info: &[u8], length: usize) -> Vec<u8> {
    let mut extract = HmacSha256::new_from_slice(salt).expect("hmac key");
    extract.update(ikm);
    let prk = extract.finalize().into_bytes();
    let mut output = Vec::with_capacity(length);
    let mut previous: Vec<u8> = Vec::new();
    let mut counter: u8 = 1;
    while output.len() < length {
        let mut expand = HmacSha256::new_from_slice(&prk).expect("hmac key");
        expand.update(&previous);
        expand.update(info);
        expand.update(&[counter]);
        previous = expand.finalize().into_bytes().to_vec();
        output.extend_from_slice(&previous);
        counter = counter.wrapping_add(1);
    }
    output.truncate(length);
    output
}

pub fn derive_envelope_key() -> [u8; 32] {
    let key = hkdf_sha256(&ROOT_SECRET, HKDF_SALT, HKDF_INFO, 32);
    let mut out = [0u8; 32];
    out.copy_from_slice(&key);
    out
}

pub fn make_recovery_proof(seed: &[u8], account_uuid: &str, utc_day: &str) -> Option<String> {
    if seed.len() != 32 || !valid_uuid(account_uuid) || !valid_day(utc_day) {
        return None;
    }
    let mut mac = HmacSha256::new_from_slice(seed).ok()?;
    mac.update(PROOF_PREFIX);
    mac.update(b"\n");
    mac.update(account_uuid.as_bytes());
    mac.update(b"\n");
    mac.update(utc_day.as_bytes());
    Some(URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes()))
}

fn valid_uuid(value: &str) -> bool {
    if value.len() != 36 {
        return false;
    }
    for (index, byte) in value.bytes().enumerate() {
        match index {
            8 | 13 | 18 | 23 => {
                if byte != b'-' {
                    return false;
                }
            }
            _ => {
                if !(byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)) {
                    return false;
                }
            }
        }
    }
    true
}

fn valid_day(value: &str) -> bool {
    if value.len() != 10 {
        return false;
    }
    for (index, byte) in value.bytes().enumerate() {
        match index {
            4 | 7 => {
                if byte != b'-' {
                    return false;
                }
            }
            _ => {
                if !byte.is_ascii_digit() {
                    return false;
                }
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn envelope_key_vector() {
        assert_eq!(
            hex(&derive_envelope_key()),
            "cdc7981a8670975510c8eb150ec49f84aa9691f4f91c834aa10231e4c28bd860"
        );
    }

    #[test]
    fn proof_vector() {
        let seed: Vec<u8> = (0..32).collect();
        let proof = make_recovery_proof(&seed, "12345678-1234-4234-8234-123456789abc", "2026-12-10")
            .expect("proof");
        assert_eq!(proof, "aDaKWVkhmXLFbjOwN6-KAHXaybw38Lf8XKpPnVyvIqk");
    }

    #[test]
    fn malformed_inputs_are_rejected() {
        let seed: Vec<u8> = (0..32).collect();
        assert!(make_recovery_proof(&seed, "12345678-1234-4234-8234-123456789ABC", "2026-12-10").is_none());
        assert!(make_recovery_proof(&seed, "12345678-1234-4234-8234-123456789abc", "2026-2-10").is_none());
        assert!(make_recovery_proof(&seed[..31], "12345678-1234-4234-8234-123456789abc", "2026-12-10").is_none());
    }

    fn hex(value: &[u8]) -> String {
        value.iter().map(|byte| format!("{byte:02x}")).collect()
    }
}

mod jni_bridge;
