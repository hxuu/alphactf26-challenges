package legacycrypto

import (
	"encoding/hex"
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

func TestHKDFVector(t *testing.T) {
	got := hex.EncodeToString(DeriveEnvelopeKey(testRoot(t)))
	want := "cdc7981a8670975510c8eb150ec49f84aa9691f4f91c834aa10231e4c28bd860"
	if got != want {
		t.Fatalf("K_env = %s, want %s", got, want)
	}
}

func TestRecoveryProofVector(t *testing.T) {
	seed := make([]byte, 32)
	for i := range seed {
		seed[i] = byte(i)
	}
	account := uuid.MustParse("12345678-1234-4234-8234-123456789abc")
	day := "2026-12-10"
	got := MakeRecoveryProof(seed, account, day)
	want := "aDaKWVkhmXLFbjOwN6-KAHXaybw38Lf8XKpPnVyvIqk"
	if got != want {
		t.Fatalf("proof = %s, want %s", got, want)
	}
	now := time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC)
	if !VerifyRecoveryProof(seed, account, got, now) {
		t.Fatal("current-day proof should verify")
	}
	if !VerifyRecoveryProof(seed, account, got, now.Add(24*time.Hour)) {
		t.Fatal("previous-day proof should verify")
	}
	if VerifyRecoveryProof(seed, account, got, now.Add(48*time.Hour)) {
		t.Fatal("expired proof should not verify")
	}
	if VerifyRecoveryProof(seed, uuid.New(), got, now) {
		t.Fatal("proof for another account should not verify")
	}
}

func TestEnvelopeVector(t *testing.T) {
	encoded := "RU1CMQABAgMEBQYHCAkKC1TEtgcKIpc1n-N7QhByBnBztSVGglV7wsIfkhMcR454mM42nV1kmePcmIgdjBAZXPNUjdthruJ_0BmuOx1oVn43QORGsIVDPY0"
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
