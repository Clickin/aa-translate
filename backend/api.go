package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"sync"
	"time"
)

type server struct {
	profiles *ProfileStore
	chat     *ChatGPT
	mu       sync.Mutex
	jobs     map[string]job
	order    []string
}

type job struct {
	ID     string `json:"id"`
	Status string `json:"status"`
	Result any    `json:"result,omitempty"`
	Error  string `json:"error,omitempty"`
}

func failure(w http.ResponseWriter, status int, message string) {
	respond(w, status, map[string]string{"error": message})
}

func (s *server) routes(m *http.ServeMux) {
	m.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) { respond(w, 200, map[string]bool{"ok": true}) })
	m.HandleFunc("GET /api/profiles", func(w http.ResponseWriter, r *http.Request) {
		profiles, err := s.profiles.List()
		if err != nil {
			failure(w, 500, "프로필 읽기 실패")
			return
		}
		public := make([]any, len(profiles))
		for i, p := range profiles {
			public[i] = p.Public()
		}
		respond(w, 200, map[string]any{"profiles": public})
	})
	save := func(w http.ResponseWriter, r *http.Request) {
		var input json.RawMessage
		if json.NewDecoder(r.Body).Decode(&input) != nil {
			failure(w, 400, "Invalid profile")
			return
		}
		id := r.PathValue("id")
		p, err := s.profiles.Save(id, input)
		if err != nil {
			failure(w, 400, err.Error())
			return
		}
		status := 200
		if id == "" {
			status = 201
		}
		respond(w, status, map[string]any{"profile": p.Public()})
	}
	m.HandleFunc("POST /api/profiles", save)
	m.HandleFunc("PUT /api/profiles/{id}", save)
	m.HandleFunc("DELETE /api/profiles/{id}", s.profile)
	m.HandleFunc("GET /api/profiles/{id}/models", s.profile)
	m.HandleFunc("POST /api/profiles/{id}/test", s.profile)
	m.HandleFunc("POST /api/translate", s.translation)
	m.HandleFunc("POST /api/translate/batch", s.translation)
	m.HandleFunc("POST /api/translation-jobs", s.translation)
	m.HandleFunc("GET /api/translation-jobs/{id}", func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		j, ok := s.jobs[r.PathValue("id")]
		s.mu.Unlock()
		if !ok {
			failure(w, 404, "Translation job not found.")
			return
		}
		respond(w, 200, j)
	})
}

func (s *server) profile(w http.ResponseWriter, r *http.Request) {
	p, err := s.profiles.Get(r.PathValue("id"))
	if err != nil {
		failure(w, 404, "Profile not found.")
		return
	}
	if p.Provider == "chatgpt" && s.chat == nil {
		failure(w, 403, "ChatGPT는 127.0.0.1에서 사용하세요.")
		return
	}
	var result any
	switch r.Method {
	case http.MethodDelete:
		if p.Provider == "chatgpt" {
			_, err = s.chat.Logout(p.ID)
		}
		if err == nil {
			err = s.profiles.Delete(p.ID)
		}
		if err != nil {
			failure(w, 500, "프로필 삭제 실패")
			return
		}
		w.WriteHeader(204)
		return
	case http.MethodGet:
		var models any
		models, err = listModels(r.Context(), s.chat, p)
		result = map[string]any{"models": models}
	case http.MethodPost:
		result, err = testProfile(r.Context(), s.chat, p)
	}
	if err != nil {
		failure(w, 502, err.Error())
		return
	}
	respond(w, 200, result)
}

func (s *server) translate(ctx context.Context, req TranslationRequest) (any, error) {
	p, err := s.profiles.Get(req.ProfileID)
	if err != nil {
		return nil, errors.New("Profile not found.")
	}
	if p.Provider == "chatgpt" && s.chat == nil {
		return nil, errors.New("ChatGPT는 127.0.0.1에서 사용하세요.")
	}
	if req.Mode == "single" && req.Text != "" {
		return translate(ctx, s.chat, p, req)
	}
	if req.Mode == "batch" && len(req.Texts) > 0 {
		return translateBatch(ctx, s.chat, p, req)
	}
	return nil, errors.New("Translation text is required.")
}

func (s *server) translation(w http.ResponseWriter, r *http.Request) {
	var req TranslationRequest
	if json.NewDecoder(r.Body).Decode(&req) != nil {
		failure(w, 400, "Invalid translation request")
		return
	}
	if r.URL.Path != "/api/translation-jobs" {
		req.Mode = "single"
		if r.URL.Path == "/api/translate/batch" {
			req.Mode = "batch"
		}
		result, err := s.translate(r.Context(), req)
		if err != nil {
			failure(w, 502, err.Error())
			return
		}
		respond(w, 200, result)
		return
	}
	j := job{ID: rand.Text(), Status: "running"}
	s.mu.Lock()
	if len(s.order) >= 100 {
		i := slices.IndexFunc(s.order, func(id string) bool {
			status := s.jobs[id].Status
			return status == "completed" || status == "failed"
		})
		if i < 0 {
			s.mu.Unlock()
			failure(w, 503, "번역 작업이 가득 찼습니다. 잠시 후 다시 시도하세요.")
			return
		}
		delete(s.jobs, s.order[i])
		s.order = slices.Delete(s.order, i, i+1)
	}
	s.order = append(s.order, j.ID)
	s.jobs[j.ID] = j
	s.mu.Unlock()
	respond(w, 202, j)
	// The browser polls this job after the submitting request has finished.
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
		defer cancel()
		result, err := s.translate(ctx, req)
		if err != nil {
			j.Status = "failed"
			j.Error = err.Error()
		} else {
			j.Status = "completed"
			j.Result = result
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if _, ok := s.jobs[j.ID]; ok {
			s.jobs[j.ID] = j
		}
	}()
}

func (s *server) account(w http.ResponseWriter, r *http.Request) {
	origin := "http://" + r.Host
	p, err := s.profiles.Get(r.PathValue("id"))
	if r.Header.Get("Origin") != origin || err != nil || p.Provider != "chatgpt" {
		failure(w, 403, "ChatGPT 프로필을 선택하세요.")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	var result any
	switch r.PathValue("action") {
	case "login":
		var url string
		url, err = s.chat.Begin(p.ID, origin)
		if err == nil {
			http.Redirect(w, r, url, 303)
			return
		}
	case "status":
		result, err = s.chat.Status(p.ID)
	case "logout":
		var revoked bool
		revoked, err = s.chat.Logout(p.ID)
		result = map[string]bool{"revoked": revoked}
	default:
		http.NotFound(w, r)
		return
	}
	if err != nil {
		failure(w, 500, "ChatGPT 계정 처리 실패")
		return
	}
	respond(w, 200, result)
}

func (s *server) callback(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	u := *r.URL
	u.Scheme = "http"
	u.Host = r.Host
	if s.chat.Complete(&u) != nil {
		http.Error(w, "ChatGPT 연결 실패. 구독 사용 권한과 계정을 확인하고 다시 시도하세요.", 400)
		return
	}
	w.Write([]byte("ChatGPT 연결 완료. 이 탭을 닫고 AA Translator에서 모델을 선택하세요."))
}
