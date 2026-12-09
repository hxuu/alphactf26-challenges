package media

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"fmt"
)

// RoundKey is the fresh AES-256-GCM material generated for one (session, round).
// Exactly 32 key bytes and 12 IV bytes; both are transported as standard Base64.
type RoundKey struct {
	Key []byte
	IV  []byte
}

// NewRoundKey generates cryptographically random key and IV material.
func NewRoundKey() (RoundKey, error) {
	key := make([]byte, 32)
	iv := make([]byte, 12)
	if _, err := rand.Read(key); err != nil {
		return RoundKey{}, fmt.Errorf("generate round key: %w", err)
	}
	if _, err := rand.Read(iv); err != nil {
		return RoundKey{}, fmt.Errorf("generate round iv: %w", err)
	}
	return RoundKey{Key: key, IV: iv}, nil
}

// Seal encrypts plaintext with gcm.Seal(nil, iv, plaintext, nil) — empty AAD —
// matching the browser's Web Crypto AES-GCM defaults.
func Seal(key, iv, plaintext []byte) ([]byte, error) {
	gcm, err := newGCM(key)
	if err != nil {
		return nil, err
	}
	if len(iv) != gcm.NonceSize() {
		return nil, fmt.Errorf("invalid iv length %d", len(iv))
	}
	return gcm.Seal(nil, iv, plaintext, nil), nil
}

// Open decrypts a sealed payload. Used by Go tests and the fixture command.
func Open(key, iv, ciphertext []byte) ([]byte, error) {
	gcm, err := newGCM(key)
	if err != nil {
		return nil, err
	}
	if len(iv) != gcm.NonceSize() {
		return nil, fmt.Errorf("invalid iv length %d", len(iv))
	}
	return gcm.Open(nil, iv, ciphertext, nil)
}

func newGCM(key []byte) (cipher.AEAD, error) {
	if len(key) != 32 {
		return nil, fmt.Errorf("AES-256 requires a 32-byte key, got %d", len(key))
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// SealRound is the one-shot preparation used by the session actor.
func SealRound(rk RoundKey, plaintext []byte) ([]byte, error) {
	return Seal(rk.Key, rk.IV, plaintext)
}
