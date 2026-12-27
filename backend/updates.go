package main

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"go/version"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sync"
	"time"
)

const repository = "Clickin/aa-translate"

var releaseTag = regexp.MustCompile(`^v(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$`)

type buildInfo struct {
	Tag   string
	Built int64
}
type releaseAsset struct {
	Name, Digest string
	Size         int64
}
type releaseInfo struct {
	Tag               string    `json:"tag_name"`
	Published         time.Time `json:"published_at"`
	Draft, Prerelease bool
	Assets            []releaseAsset
}

func (r releaseInfo) newer(b buildInfo) bool {
	if r.Draft || r.Prerelease || !releaseTag.MatchString(r.Tag) {
		return false
	}
	if b.Tag == "" {
		return b.Built > 0 && r.Published.UnixMilli() > b.Built
	}
	return releaseTag.MatchString(b.Tag) && version.Compare("go"+r.Tag[1:], "go"+b.Tag[1:]) > 0
}

func registerUpdates(m *http.ServeMux) {
	path, _ := os.Executable()
	original, _ := os.Stat(path)
	var mu sync.Mutex
	var checked, installed bool
	var tag string
	var asset releaseAsset
	m.HandleFunc("GET /api/update", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if !checked {
			client := http.Client{Timeout: 10 * time.Second}
			res, err := client.Get("https://api.github.com/repos/" + repository + "/releases/latest")
			if err != nil {
				failure(w, 502, "check")
				return
			}
			defer res.Body.Close()
			var build buildInfo
			var rel releaseInfo
			data, _ := assets.ReadFile("client/aa-build.json")
			if json.Unmarshal(data, &build) != nil || (res.StatusCode != 404 && (res.StatusCode != 200 || json.NewDecoder(res.Body).Decode(&rel) != nil)) {
				failure(w, 502, "check")
				return
			}
			if rel.newer(build) {
				tag = rel.Tag
				name := "aa-translator-go-"
				if _, err := assets.ReadFile("client/hdtrans/package.json"); err != nil {
					name += "offline-"
				}
				name += runtime.GOOS + "-x64"
				if runtime.GOOS == "windows" {
					name += ".exe"
				}
				for _, a := range rel.Assets {
					if runtime.GOARCH == "amd64" && a.Name == name && a.Size > 0 && a.Size <= 300<<20 && len(a.Digest) == 71 {
						asset = a
						break
					}
				}
			}
			checked = true
		}
		respond(w, 200, map[string]any{"tag": tag, "canInstall": asset.Name != "" && original != nil, "installed": installed})
	})
	m.HandleFunc("POST /api/update", func(w http.ResponseWriter, r *http.Request) {
		if !mu.TryLock() {
			failure(w, 409, "busy")
			return
		}
		defer mu.Unlock()
		if r.Header.Get("Origin") != "http://"+r.Host || asset.Name == "" || original == nil || r.Header.Get("X-AA-Update") != tag {
			failure(w, 403, "install")
			return
		}
		if !installed {
			client := http.Client{Timeout: 3 * time.Minute}
			res, err := client.Get("https://github.com/" + repository + "/releases/download/" + tag + "/" + asset.Name)
			if err != nil {
				failure(w, 502, "install")
				return
			}
			defer res.Body.Close()
			if res.StatusCode != 200 || install(path, original, asset, res.Body) != nil {
				failure(w, 500, "install")
				return
			}
			installed = true
		}
		respond(w, 200, map[string]bool{"installed": true})
	})
}

// Keep the download on the same filesystem; never execute a partial or unverified file.
func install(path string, original os.FileInfo, a releaseAsset, src io.Reader) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".aa-update-*")
	if err != nil {
		return err
	}
	tmp := f.Name()
	defer os.Remove(tmp)
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(src, a.Size+1))
	closed := f.Close()
	if err != nil {
		return err
	}
	if closed != nil {
		return closed
	}
	if n != a.Size || fmt.Sprintf("sha256:%x", h.Sum(nil)) != a.Digest {
		return errors.New("invalid download")
	}
	if err = os.Chmod(tmp, original.Mode().Perm()); err != nil {
		return err
	}
	current, err := os.Stat(path)
	if err != nil || !os.SameFile(original, current) || !current.ModTime().Equal(original.ModTime()) {
		return errors.New("executable changed")
	}
	if runtime.GOOS != "windows" {
		return os.Rename(tmp, path)
	}
	backup := tmp + ".previous"
	if err = os.Rename(path, backup); err != nil {
		return err
	}
	if err = os.Rename(tmp, path); err != nil {
		return errors.Join(err, os.Rename(backup, path))
	}
	return nil
}
