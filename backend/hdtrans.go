package main

import (
	"archive/tar"
	"compress/gzip"
	"crypto/sha512"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"
)

type hdPackage struct{ Version, Digest string }

// Verify even a previously cached package before serving executable WASM from it.
func (p hdPackage) valid(src io.Reader) bool {
	h := sha512.New()
	const maxBytes = 64 << 20
	n, err := io.Copy(h, io.LimitReader(src, maxBytes+1))
	return err == nil && n <= maxBytes && base64.StdEncoding.EncodeToString(h.Sum(nil)) == p.Digest
}

func (p hdPackage) open() (*os.File, error) {
	root, err := os.UserCacheDir()
	if err != nil {
		return nil, err
	}
	dir := filepath.Join(root, "aa-translator")
	name := "hdtrans-" + p.Version + ".tgz"
	path := filepath.Join(dir, name)
	if f, err := os.Open(path); err == nil {
		if p.valid(f) {
			if _, err = f.Seek(0, 0); err == nil {
				return f, nil
			}
		}
		f.Close()
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	client := http.Client{Timeout: 2 * time.Minute}
	res, err := client.Get("https://registry.npmjs.org/hdtrans/-/" + name)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, errors.New("hdTrans download failed")
	}
	f, err := os.CreateTemp(dir, ".hdtrans-*")
	if err != nil {
		return nil, err
	}
	defer os.Remove(f.Name())
	verified := p.valid(io.TeeReader(res.Body, f))
	if err := f.Close(); err != nil {
		return nil, err
	}
	if !verified {
		return nil, errors.New("invalid hdTrans package")
	}
	if err := os.Rename(f.Name(), path); err != nil {
		return nil, err
	}
	return os.Open(path)
}

func registerHDTrans(m *http.ServeMux) {
	data, err := assets.ReadFile("client/hdtrans/package.json")
	// Offline builds serve the embedded files directly.
	if err != nil {
		return
	}
	var p hdPackage
	if json.Unmarshal(data, &p) != nil || p.Digest == "" || p.Version == "" {
		panic("invalid hdTrans metadata")
	}
	var mu sync.Mutex
	for path, entry := range map[string]string{"hdtrans_engine.wasm": "hdtrans_engine.wasm", "dicts.bin": "dicts.hdsnap"} {
		m.HandleFunc("GET /hdtrans/"+path, func(w http.ResponseWriter, r *http.Request) {
			mu.Lock()
			f, err := p.open()
			mu.Unlock()
			if err != nil {
				http.Error(w, "hdTrans 다운로드 또는 캐시 검증 실패", 502)
				return
			}
			defer f.Close()
			gz, err := gzip.NewReader(f)
			if err != nil {
				http.Error(w, "Invalid hdTrans archive", 500)
				return
			}
			defer gz.Close()
			tr := tar.NewReader(gz)
			for {
				h, err := tr.Next()
				if err != nil {
					http.Error(w, "Missing hdTrans asset", 500)
					return
				}
				if h.Name != "package/dist/"+entry {
					continue
				}
				if path == "dicts.bin" {
					w.Header().Set("Content-Type", "application/octet-stream")
					out, _ := gzip.NewWriterLevel(w, gzip.BestSpeed)
					defer out.Close()
					io.Copy(out, tr)
				} else {
					w.Header().Set("Content-Type", "application/wasm")
					io.Copy(w, tr)
				}
				return
			}
		})
	}
}
