package main

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	jose "github.com/go-jose/go-jose/v4"
	"github.com/go-jose/go-jose/v4/jwt"
)

const (
	chatGPTIssuer     = "https://auth.openai.com"
	chatGPTResource   = "https://api.openai.com/v1"
	chatGPTPermission = "chatgpt.tokens.use.direct"
	dynamicClient     = "dynamic_agent_client"
)

var (
	errSignedOut     = errors.New("ChatGPT 프로필에서 다시 로그인하세요.")
	errGrantResponse = errors.New("ChatGPT 인증 응답 오류")
	errIdentity      = errors.New("invalid identity")
	chatGPTEmail     = regexp.MustCompile(`^(.).*@`)
)

type chatGPTRegistration struct {
	Client  string `json:"client"`
	Subject string `json:"sub"`
}

type chatGPTAttempt struct {
	state, nonce, verifier, redirect string
	registration                     chatGPTRegistration
	until                            time.Time
}

type ChatGPT struct {
	dir       string
	transport http.RoundTripper
	mu        sync.Mutex
	pending   map[string]*chatGPTAttempt
}

func newChatGPT(dir string) *ChatGPT {
	return &ChatGPT{dir: dir, pending: make(map[string]*chatGPTAttempt)}
}

func (g *ChatGPT) client(timeout time.Duration) *http.Client {
	return &http.Client{Timeout: timeout, Transport: g.transport, CheckRedirect: func(*http.Request, []*http.Request) error {
		return errors.New("ChatGPT redirect rejected")
	}}
}

func (g *ChatGPT) Status(id string) (any, error) {
	s, err := readSession(g.dir, id)
	if err != nil {
		return nil, err
	}
	var account any
	if s != nil {
		account = s.Account
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	a := g.pending[id]
	return map[string]any{"account": account, "pending": a != nil && time.Now().Before(a.until)}, nil
}

func newOAuthSecret() string {
	var b [32]byte
	rand.Read(b[:])
	return base64.RawURLEncoding.EncodeToString(b[:])
}

func createChatGPTFile(path string, data []byte) error {
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	_, err = f.Write(data)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		os.Remove(path)
	}
	return err
}

func (g *ChatGPT) Begin(id, origin string) (string, error) {
	if !sessionProfileID.MatchString(id) {
		return "", errors.New("ChatGPT 프로필 ID 오류")
	}
	if err := os.MkdirAll(g.dir, 0700); err != nil {
		return "", err
	}
	hostPath := filepath.Join(g.dir, "host")
	var b [16]byte
	rand.Read(b[:])
	b[6], b[8] = b[6]&0x0f|0x40, b[8]&0x3f|0x80
	hostID := fmt.Sprintf("urn:uuid:%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
	if err := createChatGPTFile(hostPath, []byte(hostID)); err != nil && !errors.Is(err, os.ErrExist) {
		return "", err
	}
	host, err := os.ReadFile(hostPath)
	if err != nil {
		return "", err
	}
	a := &chatGPTAttempt{
		state: newOAuthSecret(), nonce: newOAuthSecret(), verifier: newOAuthSecret(),
		redirect: origin + "/auth/callback", until: time.Now().Add(5 * time.Minute),
	}
	saved, err := os.ReadFile(filepath.Join(g.dir, id+".json"))
	if err == nil {
		if json.Unmarshal(saved, &a.registration) != nil || a.registration.Client == "" || a.registration.Subject == "" {
			return "", errIdentity
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	challenge := sha256.Sum256([]byte(a.verifier))
	q := url.Values{
		"client_id":             {a.registration.Client},
		"ext_agent_host_id":     {string(host)},
		"response_type":         {"code"},
		"redirect_uri":          {a.redirect},
		"resource":              {chatGPTResource},
		"state":                 {a.state},
		"nonce":                 {a.nonce},
		"scope":                 {"openid profile email offline_access resource.invoke " + chatGPTPermission},
		"code_challenge_method": {"S256"},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(challenge[:])},
	}
	if a.registration.Client == "" {
		q.Set("client_id", dynamicClient)
		q.Set("agent_name_hint", "AA Translator")
	}
	g.mu.Lock()
	g.pending[id] = a
	g.mu.Unlock()
	return chatGPTIssuer + "/api/accounts/authorize?" + q.Encode(), nil
}

func (g *ChatGPT) takeCallback(u *url.URL) (string, *chatGPTAttempt, error) {
	q := u.Query()
	g.mu.Lock()
	defer g.mu.Unlock()
	for id, a := range g.pending {
		if a.state == "" || a.state != q.Get("state") {
			continue
		}
		if time.Now().After(a.until) || a.redirect != u.Scheme+"://"+u.Host+u.EscapedPath() || (q.Has("iss") && q.Get("iss") != chatGPTIssuer) {
			return "", nil, errors.New("invalid callback")
		}
		a.state = ""
		return id, a, nil
	}
	return "", nil, errors.New("invalid state")
}

func (g *ChatGPT) Complete(u *url.URL) error {
	id, a, err := g.takeCallback(u)
	if err != nil {
		return err
	}
	defer func() {
		g.mu.Lock()
		if g.pending[id] == a {
			delete(g.pending, id)
		}
		g.mu.Unlock()
	}()
	q := u.Query()
	client := a.registration.Client
	if q.Has("client_id") {
		client = q.Get("client_id")
	}
	if q.Has("error") || q.Get("code") == "" || client == "" || client == dynamicClient || (a.registration.Client != "" && a.registration.Client != client) {
		return errors.New("invalid grant")
	}
	tokens, err := g.grant(url.Values{
		"grant_type": {"authorization_code"}, "client_id": {client}, "code": {q.Get("code")},
		"code_verifier": {a.verifier}, "redirect_uri": {a.redirect},
	})
	if err != nil {
		return err
	}
	claims, err := g.identity(tokens.IDToken, client, a)
	if err != nil {
		return err
	}
	if a.registration.Client == "" {
		data, err := json.Marshal(chatGPTRegistration{client, claims.Subject})
		if err != nil {
			return err
		}
		if err := createChatGPTFile(filepath.Join(g.dir, id+".json"), data); err != nil {
			return err
		}
	}
	label := "ChatGPT · " + id[:8]
	if email, ok := claims.Email.(string); ok {
		label = chatGPTEmail.ReplaceAllString(email, "${1}***@")
	}
	return withSessionLock(g.dir, id, func() (*Session, error) {
		g.mu.Lock()
		defer g.mu.Unlock()
		if g.pending[id] != a {
			return nil, errors.New("cancelled")
		}
		return &Session{Client: client, Account: label, AccessToken: tokens.Access, RefreshToken: tokens.Refresh, ExpiresAt: tokens.expires}, nil
	})
}

type chatGPTIdentity struct {
	jwt.Claims
	Nonce           string `json:"nonce"`
	AuthorizedParty string `json:"azp"`
	Email           any    `json:"email"`
}

func (g *ChatGPT) identity(raw, client string, a *chatGPTAttempt) (*chatGPTIdentity, error) {
	token, err := jwt.ParseSigned(raw, []jose.SignatureAlgorithm{jose.RS256})
	if err != nil {
		return nil, errIdentity
	}
	key, err := g.signingKey(token.Headers[0].KeyID)
	if err != nil {
		return nil, err
	}
	var claims chatGPTIdentity
	if token.Claims(key, &claims) != nil {
		return nil, errIdentity
	}
	want := jwt.Expected{Issuer: chatGPTIssuer, AnyAudience: jwt.Audience{client}, Subject: a.registration.Subject}
	// jwtVerify requires a numeric iat when present but doesn't set a maximum token age.
	claims.IssuedAt = nil
	if claims.Expiry == nil || claims.ValidateWithLeeway(want, 0) != nil || claims.Subject == "" ||
		claims.Nonce != a.nonce || (claims.AuthorizedParty != "" && claims.AuthorizedParty != client) {
		return nil, errIdentity
	}
	return &claims, nil
}

func (g *ChatGPT) signingKey(kid string) (*rsa.PublicKey, error) {
	res, err := g.client(5 * time.Second).Get(chatGPTIssuer + "/.well-known/jwks.json")
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	var keys struct {
		Keys []json.RawMessage `json:"keys"`
	}
	if res.StatusCode != http.StatusOK || json.NewDecoder(res.Body).Decode(&keys) != nil {
		return nil, errIdentity
	}
	var key *rsa.PublicKey
	for _, raw := range keys.Keys {
		var k jose.JSONWebKey
		if json.Unmarshal(raw, &k) != nil || (kid != "" && kid != k.KeyID) ||
			(k.Use != "" && k.Use != "sig") || (k.Algorithm != "" && k.Algorithm != "RS256") {
			continue
		}
		// go-jose does not expose key_ops on JSONWebKey.
		var meta struct {
			Ops []string `json:"key_ops"`
		}
		if json.Unmarshal(raw, &meta) != nil || (meta.Ops != nil && !slices.Contains(meta.Ops, "verify")) {
			continue
		}
		rsaKey, ok := k.Key.(*rsa.PublicKey)
		if !ok || rsaKey.N.BitLen() < 2048 {
			continue
		}
		if key != nil {
			return nil, errIdentity
		}
		key = rsaKey
	}
	if key == nil {
		return nil, errIdentity
	}
	return key, nil
}

type chatGPTGrant struct {
	Access    string  `json:"access_token"`
	Refresh   string  `json:"refresh_token"`
	Type      string  `json:"token_type"`
	ExpiresIn float64 `json:"expires_in"`
	IDToken   string  `json:"id_token"`
	Scope     *string `json:"scope"`
	Error     any     `json:"error"`
	expires   int64
}

func (g *ChatGPT) grant(fields url.Values) (*chatGPTGrant, error) {
	fields.Set("resource", chatGPTResource)
	res, err := g.client(20*time.Second).PostForm(chatGPTIssuer+"/api/accounts/oauth/token", fields)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	var t chatGPTGrant
	data, err := io.ReadAll(res.Body)
	if err != nil || json.Unmarshal(data, &t) != nil {
		return nil, errGrantResponse
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		code, _ := t.Error.(string)
		if obj, ok := t.Error.(map[string]any); ok {
			code, _ = obj["code"].(string)
		}
		switch code {
		case "invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused":
			return nil, errSignedOut
		}
		return nil, fmt.Errorf("ChatGPT 인증 실패 (HTTP %d)", res.StatusCode)
	}
	if t.Scope != nil || fields.Get("grant_type") == "authorization_code" {
		var scopes []string
		if t.Scope != nil {
			scopes = strings.Split(*t.Scope, " ")
		}
		if !slices.Contains(scopes, chatGPTPermission) || !slices.Contains(scopes, "resource.invoke") {
			return nil, errors.New("ChatGPT 구독 사용 권한이 필요합니다.")
		}
	}
	if t.Access == "" || t.Refresh == "" || t.ExpiresIn <= 0 || !strings.EqualFold(t.Type, "bearer") {
		return nil, errGrantResponse
	}
	t.expires = time.Now().UnixMilli() + int64(t.ExpiresIn*1000)
	return &t, nil
}

func (g *ChatGPT) credentials(id, rejected string) (string, error) {
	usable := func(s *Session) bool {
		return s.ExpiresAt > time.Now().Add(time.Minute).UnixMilli() && s.AccessToken != rejected
	}
	s, err := readSession(g.dir, id)
	if err != nil {
		return "", err
	}
	if s == nil {
		return "", errSignedOut
	}
	if usable(s) {
		return s.AccessToken, nil
	}
	var access string
	err = withSession(g.dir, id, func(s *Session) (*Session, error) {
		if s == nil {
			return nil, errSignedOut
		}
		// Another process may have rotated the token while we waited for the lock.
		if !usable(s) {
			t, err := g.grant(url.Values{"grant_type": {"refresh_token"}, "client_id": {s.Client}, "refresh_token": {s.RefreshToken}})
			if errors.Is(err, errSignedOut) {
				return nil, nil
			}
			if err != nil {
				return nil, err
			}
			s.AccessToken, s.RefreshToken, s.ExpiresAt = t.Access, t.Refresh, t.expires
		}
		access = s.AccessToken
		return s, nil
	})
	if err == nil && access == "" {
		err = errSignedOut
	}
	return access, err
}

func (g *ChatGPT) Do(req *http.Request, id string) (*http.Response, error) {
	if target := req.URL.String(); target != chatGPTResource+"/models" && target != chatGPTResource+"/responses" {
		return nil, errors.New("invalid ChatGPT resource")
	}
	r := req.Clone(req.Context())
	r.Header.Set("Content-Type", "application/json")
	client := g.client(180 * time.Second)
	var rejected string
	for {
		access, err := g.credentials(id, rejected)
		if err != nil {
			return nil, err
		}
		r.Header.Set("Authorization", "Bearer "+access)
		res, err := client.Do(r)
		if err != nil {
			return nil, err
		}
		if res.StatusCode >= 200 && res.StatusCode < 300 {
			return res, nil
		}
		res.Body.Close()
		if res.StatusCode != 401 || rejected != "" {
			return nil, fmt.Errorf("ChatGPT failed: %d", res.StatusCode)
		}
		rejected = access
		if req.Body != nil {
			if req.GetBody == nil {
				return nil, errors.New("ChatGPT request body cannot be replayed")
			}
			r.Body, err = req.GetBody()
			if err != nil {
				return nil, err
			}
		}
	}
}

func (g *ChatGPT) Models(ctx context.Context, id string) (any, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, chatGPTResource+"/models", nil)
	if err != nil {
		return nil, err
	}
	res, err := g.Do(req, id)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	var data struct {
		Models []struct {
			Visibility  string `json:"visibility"`
			Slug        string `json:"slug"`
			DisplayName string `json:"display_name"`
			Levels      []any  `json:"supported_reasoning_levels"`
		} `json:"models"`
	}
	if err := json.NewDecoder(res.Body).Decode(&data); err != nil {
		return nil, err
	}
	var available []map[string]any
	for _, m := range data.Models {
		if m.Visibility != "list" || m.Slug == "" {
			continue
		}
		if m.DisplayName == "" {
			m.DisplayName = m.Slug
		}
		model := map[string]any{"id": m.Slug, "name": m.DisplayName}
		if m.Levels != nil {
			levels := map[string]bool{}
			for _, level := range m.Levels {
				if obj, ok := level.(map[string]any); ok {
					level = obj["effort"]
				}
				if s, ok := level.(string); ok {
					levels[s] = true
				}
			}
			efforts := []string{}
			for _, effort := range []string{"none", "low", "medium", "high", "xhigh", "max"} {
				if levels[effort] {
					efforts = append(efforts, effort)
				}
			}
			model["reasoningEfforts"] = efforts
		}
		available = append(available, model)
	}
	if len(available) == 0 {
		return nil, errors.New("ChatGPT 사용 가능한 모델이 없습니다.")
	}
	return available, nil
}

func (g *ChatGPT) Logout(id string) (bool, error) {
	g.mu.Lock()
	delete(g.pending, id)
	g.mu.Unlock()
	var revoked bool
	err := withSession(g.dir, id, func(s *Session) (*Session, error) {
		revoked = s == nil || g.revoke(s)
		return nil, nil
	})
	if errors.Is(err, errInvalidSession) {
		if removeErr := removeSession(g.dir, id); removeErr != nil {
			return false, removeErr
		}
	}
	return revoked, err
}

func (g *ChatGPT) revoke(s *Session) bool {
	body := url.Values{"token": {s.RefreshToken}, "token_type_hint": {"refresh_token"}, "client_id": {s.Client}}
	for n := 0; n < 2; n++ {
		if n != 0 {
			time.Sleep(500 * time.Millisecond)
		}
		res, err := g.client(5*time.Second).PostForm(chatGPTIssuer+"/api/accounts/oauth/revoke", body)
		if err == nil {
			res.Body.Close()
			if res.StatusCode < 500 {
				return res.StatusCode == http.StatusOK
			}
		}
	}
	return false
}
