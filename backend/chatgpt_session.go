package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"sync"
	"time"
)

type Session struct {
	Client       string `json:"client"`
	Account      string `json:"label"`
	AccessToken  string `json:"access"`
	RefreshToken string `json:"refresh"`
	ExpiresAt    int64  `json:"expires"` // Unix milliseconds
}

var errInvalidSession = errors.New("ChatGPT 로그인 정보를 읽을 수 없습니다.")
var sessionProfileID = regexp.MustCompile(`^[a-fA-F0-9-]{36}$`)

func sessionPath(dir, id string) (string, error) {
	if !sessionProfileID.MatchString(id) {
		return "", errors.New("ChatGPT 프로필 ID 오류")
	}
	return filepath.Join(dir, id+".json.session"), nil
}

func readSession(dir, id string) (*Session, error) {
	file, err := sessionPath(dir, id)
	if err != nil {
		return nil, err
	}
	data, err := os.ReadFile(file)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	data, err = unprotectSession(data)
	if err != nil {
		return nil, errInvalidSession
	}
	// Check exact field names and types without exposing token fragments in JSON errors.
	var fields map[string]any
	if json.Unmarshal(data, &fields) != nil {
		return nil, errInvalidSession
	}
	client, hasClient := fields["client"].(string)
	label, hasLabel := fields["label"].(string)
	access, hasAccess := fields["access"].(string)
	refresh, hasRefresh := fields["refresh"].(string)
	expires, hasExpiry := fields["expires"].(float64)
	if !hasClient || !hasLabel || !hasAccess || !hasRefresh || !hasExpiry {
		return nil, errInvalidSession
	}
	return &Session{Client: client, Account: label, AccessToken: access, RefreshToken: refresh, ExpiresAt: int64(expires)}, nil
}

func saveSession(file string, session *Session) error {
	data, err := json.Marshal(session)
	if err != nil {
		return err
	}
	data, err = protectSession(data)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(file), filepath.Base(file)+".*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err = tmp.Write(data); err == nil {
		err = tmp.Sync()
	}
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), file)
}

func withSession(dir, id string, fn func(*Session) (*Session, error)) error {
	return withSessionLock(dir, id, func() (*Session, error) {
		session, err := readSession(dir, id)
		if err != nil {
			return nil, err
		}
		return fn(session)
	})
}

// Logout may discard an unreadable session, but not a replacement saved meanwhile.
func removeSession(dir, id string) error {
	return withSessionLock(dir, id, func() (*Session, error) {
		session, err := readSession(dir, id)
		if errors.Is(err, errInvalidSession) {
			return nil, nil
		}
		if session != nil {
			return nil, errors.New("ChatGPT 로그인 정보가 변경되었습니다.")
		}
		return nil, err
	})
}

// proper-lockfile uses an empty sibling directory, refreshed every half-stale interval.
const sessionLockStale = time.Minute

func acquireSessionLock(lock string) (*os.File, error) {
	delay := 30 * time.Millisecond
	for attempt := 0; ; attempt++ {
		err := os.Mkdir(lock, 0700)
		if err == nil {
			// Keep the directory identity even if a stale lock is taken over.
			handle, err := os.Open(lock)
			if err != nil {
				os.Remove(lock)
			}
			return handle, err
		}
		if !errors.Is(err, os.ErrExist) || attempt == 90 {
			return nil, err
		}
		info, err := os.Lstat(lock)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if !info.IsDir() {
			return nil, errors.New("ChatGPT 로그인 잠금 오류")
		}
		if time.Since(info.ModTime()) > sessionLockStale {
			if err := os.Remove(lock); err != nil && !errors.Is(err, os.ErrNotExist) {
				return nil, err
			}
			continue
		}
		time.Sleep(delay)
		delay = min(2*delay, 500*time.Millisecond)
	}
}

func withSessionLock(dir, id string, fn func() (*Session, error)) (err error) {
	file, err := sessionPath(dir, id)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	lock := file + ".lock"
	handle, err := acquireSessionLock(lock)
	if err != nil {
		return err
	}
	owned := func() bool {
		owner, err := handle.Stat()
		if err != nil {
			return false
		}
		info, err := os.Lstat(lock)
		return err == nil && os.SameFile(owner, info)
	}
	stop := make(chan struct{})
	var heartbeat sync.WaitGroup
	heartbeat.Go(func() {
		ticker := time.NewTicker(sessionLockStale / 2)
		defer ticker.Stop()
		for {
			select {
			case <-stop:
				return
			case <-ticker.C:
				now := time.Now()
				if !owned() || os.Chtimes(lock, now, now) != nil {
					return
				}
			}
		}
	})
	defer func() {
		close(stop)
		heartbeat.Wait()
		ours := owned()
		handle.Close()
		if ours {
			if releaseErr := os.Remove(lock); err == nil {
				err = releaseErr
			}
		}
	}()
	session, err := fn()
	if err != nil {
		return err
	}
	if !owned() {
		return errors.New("ChatGPT 로그인 잠금 오류")
	}
	if session == nil {
		if err := os.Remove(file); !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	}
	return saveSession(file, session)
}
