package main

import (
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestReleaseCheck(t *testing.T) {
	r := releaseInfo{Tag: "v0.10.0", Published: time.UnixMilli(200)}
	if !r.newer(buildInfo{Tag: "v0.9.0"}) || r.newer(buildInfo{Tag: r.Tag}) || r.newer(buildInfo{Built: 201}) || !r.newer(buildInfo{Built: 199}) {
		t.Fatal("unexpected release order")
	}
	r.Tag = "v0.11.0-beta"
	if r.newer(buildInfo{Built: 199}) {
		t.Fatal("accepted prerelease")
	}
}

func TestInstallVerifiedGoAsset(t *testing.T) {
	path := filepath.Join(t.TempDir(), "app")
	if err := os.WriteFile(path, []byte("old"), 0700); err != nil {
		t.Fatal(err)
	}
	old, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	asset := releaseAsset{Size: 3, Digest: fmt.Sprintf("sha256:%x", sha256.Sum256([]byte("new")))}
	for _, payload := range []string{"bad", "new!", "new"} {
		err := install(path, old, asset, strings.NewReader(payload))
		want := "old"
		if payload == "new" {
			want = "new"
		}
		data, readErr := os.ReadFile(path)
		if (err == nil) != (payload == "new") || readErr != nil || string(data) != want {
			t.Fatalf("install %s: %v %v %s", payload, err, readErr, data)
		}
	}
}
