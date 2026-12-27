package main

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

const sessionTestID = "019a6ac1-32ae-40df-b1c4-77421ca2efaa"

func TestChatGPTSessionPersistence(t *testing.T) {
	dir := filepath.Join(t.TempDir(), ".aa-translator")
	file := filepath.Join(dir, sessionTestID+".json.session")
	want := Session{Client: "agent", Account: "a***@example.org", AccessToken: "first", RefreshToken: "secret", ExpiresAt: 1781234567890}
	err := withSession(dir, sessionTestID, func(old *Session) (*Session, error) {
		if old != nil {
			t.Fatal("unexpected existing session")
		}
		if info, err := os.Stat(file + ".lock"); err != nil || !info.IsDir() {
			t.Fatal("missing proper-lockfile directory during callback")
		}
		return &want, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS == "windows" {
		if bytes.Contains(data, []byte("secret")) {
			t.Fatal("plaintext refresh token on Windows")
		}
	} else {
		if string(data) != `{"client":"agent","label":"a***@example.org","access":"first","refresh":"secret","expires":1781234567890}` {
			t.Fatal("session differs from chatgpt-session.ts format")
		}
		for path, mode := range map[string]os.FileMode{dir: 0700, file: 0600} {
			if info, err := os.Stat(path); err != nil || info.Mode().Perm() != mode {
				t.Fatalf("expected %o for %s", mode, path)
			}
		}
	}
	abort := errors.New("temporary failure")
	err = withSession(dir, sessionTestID, func(old *Session) (*Session, error) {
		if old == nil || *old != want {
			t.Fatal("session did not round trip")
		}
		old.AccessToken = "aborted"
		return old, abort
	})
	if !errors.Is(err, abort) {
		t.Fatal(err)
	}
	if after, err := os.ReadFile(file); err != nil || !bytes.Equal(after, data) {
		t.Fatal("aborted rotation changed session")
	}
	if err := withSession(dir, sessionTestID, func(*Session) (*Session, error) { return nil, nil }); err != nil {
		t.Fatal(err)
	}
	if entries, err := os.ReadDir(dir); err != nil || len(entries) != 0 {
		t.Fatal("logout left session, temporary file or lock")
	}
}

func TestChatGPTSessionInvalidData(t *testing.T) {
	dir := t.TempDir()
	if _, err := readSession(dir, "../"+sessionTestID); err == nil {
		t.Fatal("accepted invalid profile ID")
	}
	file := filepath.Join(dir, sessionTestID+".json.session")
	for _, invalid := range []string{
		`{"refresh":"secret"`,
		`{"client":"agent","label":"a","access":"secret","refresh":null,"expires":0}`,
		`{"client":"agent","label":"a","access":"secret","refresh":"secret"}`,
		`{"client":"agent","label":"a","access":"secret","refresh":"secret","expires":"0"}`,
	} {
		data, err := protectSession([]byte(invalid))
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, data, 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := readSession(dir, sessionTestID); err != errInvalidSession {
			t.Fatal("expected a sanitized invalid session error")
		}
	}
	if err := removeSession(dir, sessionTestID); err != nil {
		t.Fatal(err)
	}
	if session, err := readSession(dir, sessionTestID); err != nil || session != nil {
		t.Fatal("unreadable session not removed")
	}
}

func TestChatGPTSessionRotationLock(t *testing.T) {
	dir := t.TempDir()
	lock := filepath.Join(dir, sessionTestID+".json.session.lock")
	if err := os.Mkdir(lock, 0700); err != nil {
		t.Fatal(err)
	}
	stale := time.Now().Add(-61 * time.Second)
	if err := os.Chtimes(lock, stale, stale); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	err := withSession(dir, sessionTestID, func(*Session) (*Session, error) {
		go func() {
			done <- withSession(dir, sessionTestID, func(s *Session) (*Session, error) {
				if s == nil || s.RefreshToken != "first" {
					return nil, errors.New("second rotation did not read committed token")
				}
				s.RefreshToken = "second"
				return s, nil
			})
		}()
		select {
		case <-done:
			t.Fatal("second rotation bypassed lock")
		case <-time.After(50 * time.Millisecond):
		}
		return &Session{RefreshToken: "first"}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if s, err := readSession(dir, sessionTestID); err != nil || s == nil || s.RefreshToken != "second" {
		t.Fatal("rotation failed")
	}
}
