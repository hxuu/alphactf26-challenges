package sessioncode

import "testing"

func TestDeriveAlice(t *testing.T) {
	got := Derive("echofeed-session-secret-2026", "alice")
	want := "2cd1f0c2e888aa4a98d72be19122a04f91e873c46a0856f5ab06f2370c783d07"
	if got != want {
		t.Fatalf("code = %s, want %s", got, want)
	}
	if !Verify("echofeed-session-secret-2026", "alice", want) {
		t.Fatal("expected code to verify")
	}
	if Verify("echofeed-session-secret-2026", "alice", "00") {
		t.Fatal("wrong code should not verify")
	}
}
