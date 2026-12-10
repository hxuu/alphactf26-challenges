package legacycrypto

import (
	"encoding/hex"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

const testRootHex = "c34bb39061b67939fcd7f45e41f5f74181c1dbda62f59c9787911ecbcd294a34"

func testRoot(t *testing.T) []byte {
	t.Helper()
	root, err := hex.DecodeString(testRootHex)
	if err != nil {
		t.Fatal(err)
	}
	return root
}

func TestDeriveEnvelopeKeyIsRootSecret(t *testing.T) {
	root := testRoot(t)
	if got := hex.EncodeToString(DeriveEnvelopeKey(root)); got != testRootHex {
		t.Fatalf("key = %s, want root secret", got)
	}
}

func TestEnvelopeVector(t *testing.T) {
	encoded := "RU1CMQABAgMEBQYHCAkKC8P3-5Bjbi-f6tcgvDwHzokxoWp1su4Ecbu66b75AiGKA-d5xFMebww7TreN9l0BOaRojVTLHVh9xHi-uNVdDCtQ4saXKbUECSY"
	envelope, err := OpenEnvelope(testRoot(t), encoded)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	if envelope.AccountUUID.String() != "12345678-1234-4234-8234-123456789abc" {
		t.Fatalf("uuid = %s", envelope.AccountUUID)
	}
	for i, b := range envelope.RecoverySeed {
		if b != byte(i) {
			t.Fatalf("seed[%d] = %d", i, b)
		}
	}
	if envelope.IssuedAt != 1765382400 {
		t.Fatalf("issuedAt = %d", envelope.IssuedAt)
	}

	roundTrip, err := SealEnvelope(testRoot(t), envelope.AccountUUID, envelope.RecoverySeed, envelope.IssuedAt)
	if err != nil {
		t.Fatalf("seal: %v", err)
	}
	opened, err := OpenEnvelope(testRoot(t), roundTrip)
	if err != nil {
		t.Fatalf("open round-trip: %v", err)
	}
	if opened.AccountUUID != envelope.AccountUUID {
		t.Fatal("round-trip uuid mismatch")
	}

	tampered := []byte(encoded)
	tampered[len(tampered)-2] ^= 1
	if _, err := OpenEnvelope(testRoot(t), string(tampered)); err == nil {
		t.Fatal("tampered envelope should fail")
	}
}

func TestRecoveryProofIsSeedHex(t *testing.T) {
	seed := make([]byte, 32)
	for i := range seed {
		seed[i] = byte(i)
	}
	account := uuid.MustParse("12345678-1234-4234-8234-123456789abc")
	proof := MakeRecoveryProof(seed, account, "2026-12-10")
	want := "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
	if proof != want {
		t.Fatalf("proof = %s, want %s", proof, want)
	}
	if !VerifyRecoveryProof(seed, account, proof, time.Now()) {
		t.Fatal("seed proof should verify")
	}
	if !VerifyRecoveryProof(seed, account, strings.ToUpper(want), time.Now()) {
		t.Fatal("uppercase hex should verify")
	}
	if VerifyRecoveryProof(seed, account, "00", time.Now()) {
		t.Fatal("wrong proof should not verify")
	}
}
