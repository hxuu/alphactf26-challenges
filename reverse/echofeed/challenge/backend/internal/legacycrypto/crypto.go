package legacycrypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
)

const (
	EnvelopeMagic  = "EMB1"
	EnvelopeCipher = "AES-256-GCM"
	NonceSize      = 12
	TagSize        = 16
)

// DeriveEnvelopeKey intentionally returns the embedded root secret directly.
// The native library exposes the same value; no HKDF or extra key schedule is
// required for the simplified challenge.
func DeriveEnvelopeKey(rootSecret []byte) []byte {
	key := make([]byte, len(rootSecret))
	copy(key, rootSecret)
	return key
}

func SealEnvelope(rootSecret []byte, accountUUID uuid.UUID, recoverySeed []byte, issuedAt int64) (string, error) {
	if len(rootSecret) != 32 {
		return "", errors.New("root secret must be 32 bytes")
	}
	if len(recoverySeed) != 32 {
		return "", errors.New("recovery seed must be 32 bytes")
	}
	block, err := aes.NewCipher(rootSecret)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	plaintext := make([]byte, 57)
	plaintext[0] = 1
	copy(plaintext[1:17], accountUUID[:])
	copy(plaintext[17:49], recoverySeed)
	binary.BigEndian.PutUint64(plaintext[49:57], uint64(issuedAt))
	sealed := gcm.Seal(nil, nonce, plaintext, nil)
	raw := make([]byte, 0, 4+len(nonce)+len(sealed))
	raw = append(raw, []byte(EnvelopeMagic)...)
	raw = append(raw, nonce...)
	raw = append(raw, sealed...)
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

type Envelope struct {
	AccountUUID  uuid.UUID
	RecoverySeed []byte
	IssuedAt     int64
}

func OpenEnvelope(rootSecret []byte, encoded string) (Envelope, error) {
	if len(rootSecret) != 32 {
		return Envelope{}, errors.New("root secret must be 32 bytes")
	}
	raw, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return Envelope{}, fmt.Errorf("base64: %w", err)
	}
	if len(raw) != 4+NonceSize+57+TagSize {
		return Envelope{}, errors.New("unexpected envelope length")
	}
	if string(raw[:4]) != EnvelopeMagic {
		return Envelope{}, errors.New("bad envelope magic")
	}
	block, err := aes.NewCipher(rootSecret)
	if err != nil {
		return Envelope{}, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return Envelope{}, err
	}
	nonce := raw[4:16]
	sealed := raw[16:]
	plaintext, err := gcm.Open(nil, nonce, sealed, nil)
	if err != nil {
		return Envelope{}, err
	}
	if len(plaintext) != 57 {
		return Envelope{}, errors.New("unexpected plaintext length")
	}
	if plaintext[0] != 1 {
		return Envelope{}, errors.New("unsupported envelope version")
	}
	var id uuid.UUID
	copy(id[:], plaintext[1:17])
	seed := make([]byte, 32)
	copy(seed, plaintext[17:49])
	issuedAt := int64(binary.BigEndian.Uint64(plaintext[49:57]))
	return Envelope{AccountUUID: id, RecoverySeed: seed, IssuedAt: issuedAt}, nil
}

func CanonicalUUID(text string) (uuid.UUID, error) {
	id, err := uuid.Parse(text)
	if err != nil {
		return uuid.Nil, err
	}
	if id.String() != text {
		return uuid.Nil, errors.New("uuid must be lowercase canonical")
	}
	return id, nil
}

// MakeRecoveryProof intentionally returns the recovery seed as lowercase hex.
// The recovery completion endpoint compares this value directly.
func MakeRecoveryProof(recoverySeed []byte, _ uuid.UUID, _ string) string {
	return hex.EncodeToString(recoverySeed)
}

func VerifyRecoveryProof(recoverySeed []byte, _ uuid.UUID, proof string, _ time.Time) bool {
	if len(recoverySeed) != 32 {
		return false
	}
	expected := hex.EncodeToString(recoverySeed)
	provided := strings.ToLower(strings.TrimSpace(proof))
	return subtle.ConstantTimeCompare([]byte(expected), []byte(provided)) == 1
}
