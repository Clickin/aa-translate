package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"testing"
)

const localProfileInput = `{"name":" Local ","provider":"openai-compatible","baseUrl":" http://127.0.0.1:11434 ","model":" llama3.1 ","apiKey":" secret ","maxContextTokens":4096.9,"isDefault":true,"parallelism":2,"id":"forged"}`

func TestProfileStoreCRUD(t *testing.T) {
	t.Setenv("GEMINI_API_KEY", "environment-secret")
	t.Setenv("API_KEY", "fallback-secret")
	dir := filepath.Join(t.TempDir(), "data")
	s := newProfileStore(dir)
	gemini, err := s.Get("")
	if err != nil || gemini.ID != "default-gemini" || gemini.Model != "gemini-3.1-flash-lite" || gemini.APIKey != "environment-secret" {
		t.Fatalf("unexpected default: %+v, %v", gemini, err)
	}
	p, err := s.Save("", json.RawMessage(localProfileInput))
	if err != nil || !regexp.MustCompile(`^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$`).MatchString(p.ID) {
		t.Fatalf("create: %q, %v", p.ID, err)
	}
	if p.Name != "Local" || p.Model != "llama3.1" || p.BaseURL != "http://127.0.0.1:11434" || p.MaxContextTokens != 4096 || p.Parallelism != 0 || p.APIKey != "secret" {
		t.Fatalf("untrimmed profile: %+v", p)
	}
	public, err := json.Marshal(p.Public())
	if err != nil || bytes.Contains(public, []byte("secret")) || bytes.Contains(public, []byte(`"apiKey"`)) || !bytes.Contains(public, []byte(`"hasApiKey":true`)) {
		t.Fatalf("unsafe response: %s, %v", public, err)
	}
	path := filepath.Join(dir, "profiles.json")
	disk, err := os.ReadFile(path)
	if err != nil || bytes.Contains(disk, []byte("environment-secret")) || bytes.Contains(disk, []byte("hasApiKey")) {
		t.Fatalf("unexpected file contents, %v", err)
	}
	if info, err := os.Stat(path); err != nil || runtime.GOOS != "windows" && info.Mode().Perm() != 0600 {
		t.Fatalf("private file: %v, %v", info, err)
	}
	s = newProfileStore(dir)
	if profiles, err := s.List(); err != nil || len(profiles) != 2 || profiles[0].IsDefault || profiles[1] != p {
		t.Fatalf("reloaded: %+v, %v", profiles, err)
	}
	updated, err := s.Save(p.ID, json.RawMessage(`{"name":"New","provider":"openai-compatible","baseUrl":"http://127.0.0.1:11434","model":"","apiKey":"  ","maxContextTokens":-10}`))
	if err != nil || updated.APIKey != "secret" || updated.ID != p.ID || !updated.IsDefault || updated.MaxContextTokens != 0 {
		t.Fatalf("update: %+v, %v", updated, err)
	}
	if err := s.Delete(p.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Get(p.ID); err == nil || s.Delete(p.ID) == nil {
		t.Fatal("deleted profile still found")
	}
	if got, err := s.Get(""); err != nil || got != gemini {
		t.Fatalf("default not promoted: %+v, %v", got, err)
	}
	if err := s.Delete(gemini.ID); err != nil {
		t.Fatal(err)
	}
	t.Setenv("GEMINI_API_KEY", "")
	if got, err := s.Get(""); err != nil || got.APIKey != "fallback-secret" {
		t.Fatalf("empty list fallback: %+v, %v", got, err)
	}
	got, err := s.Save(gemini.ID, json.RawMessage(`{"name":"Local","provider":"openai-compatible","baseUrl":"http://localhost","model":"m"}`))
	if err != nil || got.APIKey != "" {
		t.Fatal("default key followed a provider change", err)
	}
}

func TestProfileStoreChatGPT(t *testing.T) {
	dir := t.TempDir()
	s := newProfileStore(dir)
	input := json.RawMessage(`{"provider":"chatgpt","name":"Plan","baseUrl":"","model":"","apiKey":"ignored","parallelism":999,"reasoningEffort":"unknown"}`)
	p, err := s.Save("", input)
	if err != nil || p.IsDefault || p.APIKey != "" || p.Parallelism != 3 || p.ReasoningEffort != "" {
		t.Fatalf("new plan: %+v, %v", p, err)
	}
	public, err := json.Marshal(p.Public())
	if err != nil || !bytes.Contains(public, []byte(`"hasApiKey":false`)) || bytes.Contains(public, []byte("reasoningEffort")) {
		t.Fatalf("public plan: %s, %v", public, err)
	}
	if _, err := s.Save(p.ID, json.RawMessage(localProfileInput)); err == nil {
		t.Fatal("converted from ChatGPT")
	}
	if _, err := s.Save("default-gemini", input); err == nil {
		t.Fatal("converted to ChatGPT")
	}
	if _, err := s.Save(p.ID, json.RawMessage(`{"name":"Plan","provider":"chatgpt","baseUrl":"","model":"gpt-6-luna","reasoningEffort":"none","parallelism":2}`)); err != nil {
		t.Fatal(err)
	}
	if got, err := newProfileStore(dir).Get(p.ID); err != nil || got.Parallelism != 2 || got.ReasoningEffort != "none" {
		t.Fatalf("saved settings: %+v, %v", got, err)
	}
}

func TestProfileStoreFileFormat(t *testing.T) {
	dir := t.TempDir()
	s := newProfileStore(dir)
	path := filepath.Join(dir, "profiles.json")
	const record = `{"id":"old-gemini","name":"Gemini","provider":"gemini","baseUrl":"https://generativelanguage.googleapis.com","model":" gemini-3-flash-preview ","isDefault":true}`
	if err := os.WriteFile(path, []byte("["+record+"]"), 0600); err != nil {
		t.Fatal(err)
	}
	if p, err := s.Get(""); err != nil || p.Model != "gemini-3-flash-preview" {
		t.Fatalf("legacy model changed: %+v, %v", p, err)
	}
	for _, bad := range []string{"", "null", "{}", "[{}]", "[null]", "[] []", "[" + record + "," + record + "]", `[{"apiKey":"secret"`, `[{"extra":true,` + record[1:] + `]`} {
		if err := os.WriteFile(path, []byte(bad), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := s.Save("", json.RawMessage(localProfileInput)); err == nil {
			t.Errorf("accepted malformed profiles.json: %s", bad)
		}
		if data, err := os.ReadFile(path); err != nil || string(data) != bad {
			t.Fatal("overwrote malformed file", err)
		}
	}
}

func TestProfileStoreConcurrentSaves(t *testing.T) {
	s := newProfileStore(t.TempDir())
	const n = 8
	results := make(chan error, n)
	for range n {
		go func() {
			_, err := s.Save("", json.RawMessage(localProfileInput))
			results <- err
		}()
	}
	for range n {
		if err := <-results; err != nil {
			t.Error(err)
		}
	}
	profiles, err := s.List()
	if err != nil || len(profiles) != n+1 {
		t.Fatalf("lost updates: %d profiles, %v", len(profiles), err)
	}
}

func TestProfileStoreInvalidInput(t *testing.T) {
	s := newProfileStore(t.TempDir())
	for _, bad := range []string{
		`null`, `[]`, `{}`, `{"name":"X","provider":"chatgpt","baseUrl":""}`,
		`{"name":"X","provider":"other","baseUrl":"http://localhost","model":"m"}`,
		`{"name":"X","provider":"gemini","baseUrl":"file:///tmp","model":"m"}`,
		`{"name":"X","provider":"openai-compatible","baseUrl":"http://user:pass@example.com","model":"m"}`,
	} {
		if _, err := s.Save("", json.RawMessage(bad)); err == nil {
			t.Errorf("accepted %s", bad)
		}
	}
	if _, err := s.Save("missing", json.RawMessage(localProfileInput)); err == nil {
		t.Error("updated missing profile")
	}
}

func TestProfileBackupAndEndpointChange(t *testing.T) {
	s := newProfileStore(t.TempDir())
	p, err := s.Save("", json.RawMessage(localProfileInput))
	if err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(s.path)
	if err != nil {
		t.Fatal(err)
	}
	updated, err := s.Save(p.ID, json.RawMessage(`{"name":"New","provider":"openai-compatible","baseUrl":"http://localhost:1234","model":"m"}`))
	if err != nil || updated.APIKey != "" {
		t.Fatal("key followed endpoint change", err)
	}
	if backup, err := os.ReadFile(s.path + ".bak"); err != nil || !bytes.Equal(before, backup) {
		t.Fatal("missing previous version", err)
	}
}
