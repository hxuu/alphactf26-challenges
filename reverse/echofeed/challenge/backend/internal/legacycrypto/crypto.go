package legacycrypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
)

const (
	envelopeMagic = "EMB1"
	envelopeAAD   = "echofeed:legacy-envelope:v1"
	hkdfSalt      = "EchoFeed/legacy-migration/v1"
	hkdfInfo      = "recovery-envelope"
	proofPrefix   = "echofeed-recovery-v1"
	proofDayFmt   = "2006-01-02"
)

func hkdfExtract(salt, ikm []byte) []byte {
	mac := hmac.New(sha256.New, salt)
	mac.Write(ikm)
	return mac.Sum(nil)
}

func hkdfExpand(prk, info []byte, length int) []byte {
	var out []byte
	var previous []byte
	for counter := 1; len(out) < length; counter++ {
		mac := hmac.New(sha256.New, prk)
		mac.Write(previous)
		mac.Write(info)
		mac.Write([]byte{byte(counter)})
		previous = mac.Sum(nil)
		out = append(out, previous...)
	}
	return out[:length]
}

func DeriveEnvelopeKey(rootSecret []byte) []byte {
	prk := hkdfExtract([]byte(hkdfSalt), rootSecret)
	return hkdfExpand(prk, []byte(hkdfInfo), 32)
}

func SealEnvelope(rootSecret []byte, accountUUID uuid.UUID, recoverySeed []byte, issuedAt int64) (string, error) {
	if len(rootSecret) != 32 {
		return "", errors.New("root secret must be 32 bytes")
	}
	if len(recoverySeed) != 32 {
		return "", errors.New("recovery seed must be 32 bytes")
	}
	key := DeriveEnvelopeKey(rootSecret)
	block, err := aes.NewCipher(key)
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
	sealed := gcm.Seal(nil, nonce, plaintext, []byte(envelopeAAD))
	raw := make([]byte, 0, 4+len(nonce)+len(sealed))
	raw = append(raw, []byte(envelopeMagic)...)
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
	if len(raw) != 4+12+57+16 {
		return Envelope{}, errors.New("unexpected envelope length")
	}
	if string(raw[:4]) != envelopeMagic {
		return Envelope{}, errors.New("bad envelope magic")
	}
	key := DeriveEnvelopeKey(rootSecret)
	block, err := aes.NewCipher(key)
	if err != nil {
		return Envelope{}, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return Envelope{}, err
	}
	nonce := raw[4:16]
	sealed := raw[16:]
	plaintext, err := gcm.Open(nil, nonce, sealed, []byte(envelopeAAD))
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

func ProofPayload(accountUUID uuid.UUID, utcDay string) []byte {
	return []byte(proofPrefix + "\n" + accountUUID.String() + "\n" + utcDay)
}

func MakeRecoveryProof(recoverySeed []byte, accountUUID uuid.UUID, utcDay string) string {
	mac := hmac.New(sha256.New, recoverySeed)
	mac.Write(ProofPayload(accountUUID, utcDay))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func VerifyRecoveryProof(recoverySeed []byte, accountUUID uuid.UUID, proof string, now time.Time) bool {
	provided, err := base64.RawURLEncoding.DecodeString(proof)
	if err != nil {
		return false
	}
	current := now.UTC()
	days := []string{
		current.Format(proofDayFmt),
		current.AddDate(0, 0, -1).Format(proofDayFmt),
	}
	for _, day := range days {
		mac := hmac.New(sha256.New, recoverySeed)
		mac.Write(ProofPayload(accountUUID, day))
		expected := mac.Sum(nil)
		if hmac.Equal(provided, expected) {
			return true
		}
	}
	return false
}
