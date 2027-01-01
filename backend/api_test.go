package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestLocalAPI(t *testing.T) {
	t.Setenv("AA_TRANSLATOR_UPDATES", "0")
	const addr = "127.0.0.1:3000"
	app := newServer(addr, t.TempDir(), t.TempDir())
	for _, tc := range []struct{ host, origin string }{{"other.invalid", ""}, {addr, "http://localhost:4000"}} {
		r := httptest.NewRequest("POST", "http://"+tc.host+"/api/profiles", nil)
		r.Header.Set("Origin", tc.origin)
		w := httptest.NewRecorder()
		app.ServeHTTP(w, r)
		if w.Code != 403 {
			t.Fatalf("unexpected origin accepted: %+v", tc)
		}
	}
	call := func(method, path, body string, status int) map[string]any {
		t.Helper()
		r := httptest.NewRequest(method, "http://"+addr+path, strings.NewReader(body))
		r.Header.Set("Origin", "http://"+addr)
		w := httptest.NewRecorder()
		app.ServeHTTP(w, r)
		if w.Code != status || strings.Contains(w.Body.String(), "dummy-secret") {
			t.Fatalf("%s %s returned %d or leaked key", method, path, w.Code)
		}
		var out map[string]any
		if status != 204 {
			if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
				t.Fatal(err)
			}
		}
		return out
	}
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer dummy-secret" {
			w.WriteHeader(401)
			return
		}
		switch r.URL.Path {
		case "/v1/models":
			fmt.Fprint(w, `{"data":[{"id":"local"}]}`)
		case "/v1/chat/completions":
			fmt.Fprint(w, `{"choices":[{"message":{"content":"안녕"}}]}`)
		default:
			w.WriteHeader(404)
		}
	}))
	defer provider.Close()
	profile := call("POST", "/api/profiles", fmt.Sprintf(`{"name":"test","provider":"openai-compatible","baseUrl":%q,"apiKey":"dummy-secret","model":"local","isDefault":true}`, provider.URL), 201)["profile"].(map[string]any)
	path := "/api/profiles/" + profile["id"].(string)
	call("GET", "/api/profiles", "", 200)
	call("GET", path+"/models", "", 200)
	call("POST", path+"/test", "", 200)
	j := call("POST", "/api/translation-jobs", `{"mode":"single","text":"こんにちは"}`, 202)
	deadline := time.Now().Add(5 * time.Second)
	for j["status"] == "running" && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
		j = call("GET", "/api/translation-jobs/"+j["id"].(string), "", 200)
	}
	if j["status"] != "completed" || j["result"].(map[string]any)["text"] != "안녕" {
		t.Fatalf("unexpected result: %v", j)
	}
	call("DELETE", path, "", 204)
}

func TestJobCapacityProtectsRunningJobs(t *testing.T) {
	s := &server{jobs: make(map[string]job), profiles: newProfileStore(t.TempDir())}
	for i := range 100 {
		id := fmt.Sprint(i)
		s.order = append(s.order, id)
		s.jobs[id] = job{ID: id, Status: "running"}
	}
	submit := func() int {
		w := httptest.NewRecorder()
		s.translation(w, httptest.NewRequest("POST", "/api/translation-jobs", strings.NewReader(`{}`)))
		return w.Code
	}
	if submit() != 503 {
		t.Fatal("expected overload response")
	}
	s.jobs["1"] = job{ID: "1", Status: "completed"}
	if submit() != 202 {
		t.Fatal("expected completed job to be evicted")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.jobs) != 100 || s.jobs["0"].Status != "running" || s.jobs["1"].ID != "" {
		t.Fatal("wrong job evicted")
	}
}
