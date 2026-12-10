package sessioncode

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"strings"
)

// Derive returns the lowercase-hex session code for a username.
func Derive(secret, username string) string {
	sum := sha256.Sum256([]byte(secret + ":" + strings.ToLower(username)))
	return hex.EncodeToString(sum[:])
}

func Verify(secret, username, code string) bool {
	expected := Derive(secret, username)
	provided := strings.ToLower(strings.TrimSpace(code))
	return subtle.ConstantTimeCompare([]byte(expected), []byte(provided)) == 1
}
