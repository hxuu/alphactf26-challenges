package media

import (
	"strings"
	"testing"
	"time"
)

func TestSignedTokenExpiry(t *testing.T) {
	signer, err := NewSigner("secret")
	if err != nil {
		t.Fatal(err)
	}
	url, exp := signer.SummaryURL("team", "client", "team-01", "session-1", "image-1")
	tok := strings.TrimPrefix(url, "/media/summary/")
	if _, err := signer.Verify(tok); err != nil {
		t.Fatalf("fresh token: %v", err)
	}
	signer.now = func() time.Time { return time.Unix(exp+1, 0) }
	if _, err := signer.Verify(tok); err != ErrTokenExpired {
		t.Fatalf("expired token error = %v", err)
	}
}
