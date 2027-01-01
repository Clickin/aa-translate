package main

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"unicode/utf8"
)

const geminiProfileURL = "https://generativelanguage.googleapis.com"

type Profile struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	Provider         string `json:"provider"`
	BaseURL          string `json:"baseUrl"`
	Model            string `json:"model"`
	MaxContextTokens int    `json:"maxContextTokens,omitempty"`
	ReasoningEffort  string `json:"reasoningEffort,omitempty"`
	Parallelism      int    `json:"parallelism,omitempty"`
	APIKey           string `json:"-"`
	IsDefault        bool   `json:"isDefault"`
}

func (p Profile) Public() any {
	hasKey := p.APIKey != ""
	p.APIKey = ""
	return struct {
		Profile
		HasAPIKey bool `json:"hasApiKey"`
	}{p, hasKey}
}

// Keep environment credentials out of profiles.json and off custom endpoints.
func (p Profile) withDefaultKey() Profile {
	if p.APIKey == "" && p.ID == "default-gemini" && p.Provider == "gemini" && p.BaseURL == geminiProfileURL {
		p.APIKey = os.Getenv("GEMINI_API_KEY")
		if p.APIKey == "" {
			p.APIKey = os.Getenv("API_KEY")
		}
	}
	return p
}

type ProfileStore struct {
	path string
	mu   sync.Mutex
}

func newProfileStore(dir string) *ProfileStore {
	return &ProfileStore{path: filepath.Join(dir, "profiles.json")}
}

// A model may be explicitly empty until the user discovers the available models.
type profileInput struct {
	ID               string  `json:"id"`
	Name             string  `json:"name"`
	Provider         string  `json:"provider"`
	BaseURL          *string `json:"baseUrl"`
	Model            *string `json:"model"`
	MaxContextTokens float64 `json:"maxContextTokens"`
	ReasoningEffort  string  `json:"reasoningEffort"`
	Parallelism      float64 `json:"parallelism"`
	APIKey           string  `json:"apiKey"`
	IsDefault        *bool   `json:"isDefault"`
}

func (in profileInput) profile() (Profile, error) {
	if in.BaseURL == nil || in.Model == nil || strings.TrimSpace(in.Name) == "" {
		return Profile{}, errors.New("Profile name, baseUrl and model are required.")
	}
	p := Profile{ID: in.ID, Name: strings.TrimSpace(in.Name), Provider: in.Provider,
		BaseURL: strings.TrimSpace(*in.BaseURL), Model: strings.TrimSpace(*in.Model)}
	if in.IsDefault != nil {
		p.IsDefault = *in.IsDefault
	}
	if tokens := int(in.MaxContextTokens); tokens > 0 {
		p.MaxContextTokens = tokens
	}
	switch p.Provider {
	case "gemini", "openai-compatible":
		p.APIKey = strings.TrimSpace(in.APIKey)
	case "chatgpt":
		p.Parallelism = 3
		if in.Parallelism == 1 || in.Parallelism == 2 {
			p.Parallelism = int(in.Parallelism)
		}
		switch in.ReasoningEffort {
		case "none", "low", "medium", "high", "xhigh", "max":
			p.ReasoningEffort = in.ReasoningEffort
		}
	default:
		return Profile{}, errors.New("Invalid profile provider.")
	}
	return p, nil
}

func decodeProfiles(data []byte, err error) ([]Profile, error) {
	var records []profileInput
	invalid := errors.New("Invalid profiles.json.")
	if err == nil {
		decoder := json.NewDecoder(bytes.NewReader(data))
		decoder.DisallowUnknownFields()
		if !utf8.Valid(data) || !json.Valid(data) || decoder.Decode(&records) != nil || records == nil {
			return nil, invalid
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	if len(records) == 0 {
		return []Profile{{ID: "default-gemini", Name: "Gemini Flash", Provider: "gemini",
			BaseURL: geminiProfileURL, Model: "gemini-3.1-flash-lite", IsDefault: true}}, nil
	}
	seen := make(map[string]bool)
	profiles := make([]Profile, len(records))
	for i, record := range records {
		p, err := record.profile()
		if err != nil || strings.TrimSpace(p.ID) == "" || seen[p.ID] || record.IsDefault == nil {
			return nil, invalid
		}
		seen[p.ID] = true
		profiles[i] = p
	}
	return profiles, nil
}

func (s *ProfileStore) List() ([]Profile, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	profiles, err := decodeProfiles(os.ReadFile(s.path))
	for i, p := range profiles {
		profiles[i] = p.withDefaultKey()
	}
	return profiles, err
}

func (s *ProfileStore) Get(id string) (Profile, error) {
	profiles, err := s.List()
	if err != nil {
		return Profile{}, err
	}
	for _, p := range profiles {
		if p.ID == id || (id == "" && p.IsDefault) {
			return p, nil
		}
	}
	if id == "" {
		return Profile{}, errors.New("Default profile not found.")
	}
	return Profile{}, fmt.Errorf("Profile not found: %s", id)
}

func (s *ProfileStore) Save(id string, data json.RawMessage) (Profile, error) {
	var in profileInput
	if !utf8.Valid(data) || json.Unmarshal(data, &in) != nil {
		return Profile{}, errors.New("Invalid profile input.")
	}
	p, err := in.profile()
	if err != nil {
		return Profile{}, err
	}
	if p.Provider != "chatgpt" || p.BaseURL != "" {
		u, err := url.Parse(p.BaseURL)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil || strings.ContainsAny(p.BaseURL, "?#") {
			return Profile{}, errors.New("Invalid profile baseUrl.")
		}
	}
	err = s.change(func(profiles []Profile) ([]Profile, error) {
		if id == "" {
			var uuid [16]byte
			rand.Read(uuid[:])
			uuid[6] = uuid[6]&0x0f | 0x40
			uuid[8] = uuid[8]&0x3f | 0x80
			p.ID = fmt.Sprintf("%x-%x-%x-%x-%x", uuid[:4], uuid[4:6], uuid[6:8], uuid[8:10], uuid[10:])
			profiles = append(profiles, p)
		} else {
			i := slices.IndexFunc(profiles, func(old Profile) bool { return old.ID == id })
			if i < 0 {
				return nil, fmt.Errorf("Profile not found: %s", id)
			}
			old := profiles[i]
			if (old.Provider == "chatgpt") != (p.Provider == "chatgpt") {
				return nil, errors.New("ChatGPT는 별도 프로필로 등록하세요.")
			}
			p.ID = id
			if p.APIKey == "" && sameEndpoint(old, p) {
				p.APIKey = old.APIKey
			}
			if in.IsDefault == nil {
				p.IsDefault = old.IsDefault
			}
			profiles[i] = p
		}
		if p.IsDefault {
			for i := range profiles {
				profiles[i].IsDefault = profiles[i].ID == p.ID
			}
		}
		return profiles, nil
	})
	if err != nil {
		return Profile{}, err
	}
	return p.withDefaultKey(), nil
}

func sameEndpoint(a, b Profile) bool {
	if a.Provider != b.Provider {
		return false
	}
	u, err := url.Parse(a.BaseURL)
	v, otherErr := url.Parse(b.BaseURL)
	if err != nil || otherErr != nil || u.Scheme != v.Scheme || !strings.EqualFold(u.Hostname(), v.Hostname()) {
		return false
	}
	port := func(u *url.URL) string {
		if u.Port() != "" {
			return u.Port()
		}
		if u.Scheme == "https" {
			return "443"
		}
		return "80"
	}
	return port(u) == port(v)
}

func (s *ProfileStore) Delete(id string) error {
	return s.change(func(profiles []Profile) ([]Profile, error) {
		i := slices.IndexFunc(profiles, func(p Profile) bool { return p.ID == id })
		if i < 0 {
			return nil, fmt.Errorf("Profile not found: %s", id)
		}
		profiles = slices.Delete(profiles, i, i+1)
		if len(profiles) > 0 && !slices.ContainsFunc(profiles, func(p Profile) bool { return p.IsDefault }) {
			profiles[0].IsDefault = true
		}
		return profiles, nil
	})
}

func (s *ProfileStore) change(mutate func([]Profile) ([]Profile, error)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return withFileLock(s.path, func(owned func() bool) error {
		data, readErr := os.ReadFile(s.path)
		profiles, err := decodeProfiles(data, readErr)
		if err != nil {
			return err
		}
		profiles, err = mutate(profiles)
		if err != nil {
			return err
		}
		type storedProfile struct {
			Profile
			Key string `json:"apiKey,omitempty"`
		}
		records := make([]storedProfile, len(profiles))
		for i, p := range profiles {
			records[i] = storedProfile{p, p.APIKey}
		}
		next, err := json.MarshalIndent(records, "", "  ")
		if err != nil {
			return err
		}
		if !owned() {
			return errors.New("프로필 잠금 오류")
		}
		if readErr == nil {
			if err := writePrivateFile(s.path+".bak", data); err != nil {
				return err
			}
		}
		return writePrivateFile(s.path, append(next, '\n'))
	})
}
