package main

import (
	"errors"
	"os"
	"path/filepath"
	"sync"
	"time"
)

func writePrivateFile(file string, data []byte) error {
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

// proper-lockfile uses an empty sibling directory, refreshed every half-stale interval.
const fileLockStale = time.Minute

func acquireFileLock(lock string) (*os.File, error) {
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
			return nil, errors.New("파일 잠금 오류")
		}
		if time.Since(info.ModTime()) > fileLockStale {
			if err := os.Remove(lock); err != nil && !errors.Is(err, os.ErrNotExist) {
				return nil, err
			}
			continue
		}
		time.Sleep(delay)
		delay = min(2*delay, 500*time.Millisecond)
	}
}

func withFileLock(file string, fn func(owned func() bool) error) (err error) {
	if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
		return err
	}
	lock := file + ".lock"
	handle, err := acquireFileLock(lock)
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
		ticker := time.NewTicker(fileLockStale / 2)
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
	return fn(owned)
}
