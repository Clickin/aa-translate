package main

import (
	"crypto/sha512"
	"encoding/base64"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestHDPackageCache(t *testing.T) {
	root := t.TempDir()
	for _, key := range []string{"HOME", "XDG_CACHE_HOME", "LocalAppData"} {
		t.Setenv(key, root)
	}
	cache, err := os.UserCacheDir()
	if err != nil || !strings.HasPrefix(cache, root) {
		t.Fatal("test cache not isolated")
	}
	dir := filepath.Join(cache, "aa-translator")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	hash := sha512.Sum512([]byte("package"))
	p := hdPackage{Version: "0.9.10", Digest: base64.StdEncoding.EncodeToString(hash[:])}
	if p.valid(strings.NewReader("tampered")) {
		t.Fatal("accepted bad package")
	}
	if err := os.WriteFile(filepath.Join(dir, "hdtrans-0.9.10.tgz"), []byte("package"), 0600); err != nil {
		t.Fatal(err)
	}
	f, err := p.open()
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	data, err := io.ReadAll(f)
	if err != nil || string(data) != "package" {
		t.Fatal("cache was not rewound")
	}
}
