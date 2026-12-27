package main

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	jose "github.com/go-jose/go-jose/v4"
	"github.com/go-jose/go-jose/v4/jwt"
)

const authProfile = "d28fcdb1-38ad-4b47-8707-86c464788d52"

type authTransport func(*http.Request) (*http.Response, error)

func (f authTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func authResponse(status int, body string) (*http.Response, error) {
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body))}, nil
}

func testIssuer(t *testing.T) (jose.Signer, string) {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	signer, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.RS256, Key: key}, (&jose.SignerOptions{}).WithHeader("kid", "signing"))
	if err != nil {
		t.Fatal(err)
	}
	keys, err := json.Marshal(jose.JSONWebKeySet{Keys: []jose.JSONWebKey{{Key: &key.PublicKey, KeyID: "signing", Use: "sig", Algorithm: "RS256"}}})
	if err != nil {
		t.Fatal(err)
	}
	return signer, string(keys)
}

func TestChatGPTIdentity(t *testing.T) {
	signer, keys := testIssuer(t)
	g := newChatGPT(t.TempDir())
	a := &chatGPTAttempt{nonce: "random", registration: chatGPTRegistration{Client: "client", Subject: "alice"}}
	for _, field := range []string{"valid", "signature", "alg", "kid", "key_ops", "iss", "sub", "aud", "azp", "nonce", "exp", "missing-exp", "missing-sub", "missing-nonce", "nbf"} {
		t.Run(field, func(t *testing.T) {
			g.transport = authTransport(func(r *http.Request) (*http.Response, error) {
				if r.URL.String() != "https://auth.openai.com/.well-known/jwks.json" {
					t.Fatal(r.URL)
				}
				switch field {
				case "kid":
					return authResponse(200, strings.Replace(keys, `"signing"`, `"wrong"`, 1))
				case "key_ops":
					return authResponse(200, strings.Replace(keys, `"kid":`, `"key_ops":["encrypt"],"kid":`, 1))
				}
				return authResponse(200, keys)
			})
			claims := map[string]any{"iss": chatGPTIssuer, "sub": "alice", "aud": []string{"other", "client"}, "azp": "client", "nonce": "random", "exp": time.Now().Add(time.Hour).Unix()}
			switch field {
			case "exp":
				claims[field] = time.Now().Unix() - 1
			case "missing-exp", "missing-sub", "missing-nonce":
				delete(claims, strings.TrimPrefix(field, "missing-"))
			case "nbf":
				claims[field] = time.Now().Add(time.Hour).Unix()
			case "iss", "sub", "aud", "azp", "nonce":
				claims[field] = "mismatch"
			}
			raw, err := jwt.Signed(signer).Claims(claims).Serialize()
			if err != nil {
				t.Fatal(err)
			}
			if field == "signature" {
				raw = raw[:strings.LastIndexByte(raw, '.')+1] + "AAAA"
			}
			if field == "alg" {
				raw = base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"none"}`)) + raw[strings.IndexByte(raw, '.'):]
			}
			_, err = g.identity(raw, "client", a)
			if (err == nil) != (field == "valid") {
				t.Fatalf("unexpected identity result: %v", err)
			}
		})
	}
}

func TestChatGPTOAuth(t *testing.T) {
	signer, keys := testIssuer(t)
	g := newChatGPT(t.TempDir())
	const origin = "http://127.0.0.1:3000"
	if _, err := g.Begin("../invalid", origin); err == nil {
		t.Fatal("accepted invalid profile ID")
	}
	var q url.Values
	begin := func() *url.URL {
		raw, err := g.Begin(authProfile, origin)
		if err != nil {
			t.Fatal(err)
		}
		u, err := url.Parse(raw)
		if err != nil {
			t.Fatal(err)
		}
		q = u.Query()
		if u.Host != "auth.openai.com" || u.Path != "/api/accounts/authorize" || q.Get("resource") != chatGPTResource || q.Get("code_challenge_method") != "S256" || q.Get("nonce") == "" || q.Get("state") == "" {
			t.Fatal("bad authorize request")
		}
		cb, err := url.Parse(q.Get("redirect_uri"))
		if err != nil {
			t.Fatal(err)
		}
		cb.RawQuery = url.Values{"code": {"code"}, "client_id": {"client"}, "state": {q.Get("state")}}.Encode()
		return cb
	}
	status := func(account any, pending bool) {
		t.Helper()
		s, err := g.Status(authProfile)
		if err != nil || !reflect.DeepEqual(s, map[string]any{"account": account, "pending": pending}) {
			t.Fatalf("status = %v, %v", s, err)
		}
	}
	subject, scope := "user", "openid"
	g.transport = authTransport(func(r *http.Request) (*http.Response, error) {
		switch r.URL.String() {
		case chatGPTIssuer + "/api/accounts/oauth/token":
			if err := r.ParseForm(); err != nil {
				t.Fatal(err)
			}
			f := r.PostForm
			challenge := sha256.Sum256([]byte(f.Get("code_verifier")))
			if f.Get("client_id") != "client" || f.Get("redirect_uri") != origin+"/auth/callback" || f.Get("resource") != chatGPTResource || base64.RawURLEncoding.EncodeToString(challenge[:]) != q.Get("code_challenge") {
				t.Fatal("invalid grant request")
			}
			raw, err := jwt.Signed(signer).Claims(map[string]any{"iss": chatGPTIssuer, "sub": subject, "aud": "client", "exp": time.Now().Add(time.Hour).Unix(), "nonce": q.Get("nonce"), "email": "alice@example.org"}).Serialize()
			if err != nil {
				t.Fatal(err)
			}
			return authResponse(200, `{"scope":"`+scope+`","token_type":"Bearer","access_token":"a1","refresh_token":"r1","expires_in":3600,"id_token":"`+raw+`"}`)
		case chatGPTIssuer + "/.well-known/jwks.json":
			return authResponse(200, keys)
		case chatGPTIssuer + "/api/accounts/oauth/revoke":
			if r.FormValue("token") != "r1" || r.FormValue("client_id") != "client" || r.FormValue("token_type_hint") != "refresh_token" {
				t.Fatal("invalid revocation")
			}
			return authResponse(200, "")
		default:
			t.Fatal(r.URL)
			return nil, nil
		}
	})
	cb := begin()
	host := q.Get("ext_agent_host_id")
	if !strings.HasPrefix(host, "urn:uuid:") || q.Get("client_id") != dynamicClient || q.Get("agent_name_hint") != "AA Translator" {
		t.Fatal("invalid dynamic registration")
	}
	status(nil, true)
	previous := cb
	cb = begin()
	if err := g.Complete(previous); err == nil || err.Error() != "invalid state" {
		t.Fatal("accepted superseded state")
	}
	bad := *cb
	bad.Host = "example.org"
	if g.Complete(&bad) == nil {
		t.Fatal("accepted wrong origin")
	}
	bad = *cb
	bad.RawQuery += "&iss=untrusted"
	if g.Complete(&bad) == nil {
		t.Fatal("accepted wrong issuer")
	}
	if err := g.Complete(cb); err == nil || !strings.Contains(err.Error(), "권한") {
		t.Fatalf("missing scopes: %v", err)
	}
	status(nil, false)
	cb = begin()
	scope = q.Get("scope")
	if err := g.Complete(cb); err != nil {
		t.Fatal(err)
	}
	if err := g.Complete(cb); err == nil || err.Error() != "invalid state" {
		t.Fatal("replayed callback")
	}
	status("a***@example.org", false)
	if ok, err := g.Logout(authProfile); err != nil || !ok {
		t.Fatal(ok, err)
	}
	status(nil, false)
	cb = begin()
	if q.Get("client_id") != "client" || q.Get("ext_agent_host_id") != host || q.Has("agent_name_hint") {
		t.Fatal("registration not reused")
	}
	subject = "other"
	if err := g.Complete(cb); !errors.Is(err, errIdentity) {
		t.Fatalf("account change: %v", err)
	}
	status(nil, false)
}

func authSession(t *testing.T, expires int64) *ChatGPT {
	t.Helper()
	g := newChatGPT(t.TempDir())
	err := withSession(g.dir, authProfile, func(*Session) (*Session, error) {
		return &Session{Client: "client", AccessToken: "a1", RefreshToken: "r1", ExpiresAt: expires, Account: "test"}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return g
}

const rotatedGrant = `{"access_token":"a2","refresh_token":"r2","token_type":"bearer","expires_in":3600}`

func TestChatGPTModelsAndRotation(t *testing.T) {
	g := authSession(t, time.Now().Add(30*time.Second).UnixMilli())
	var refreshes atomic.Int32
	g.transport = authTransport(func(r *http.Request) (*http.Response, error) {
		switch r.URL.String() {
		case chatGPTIssuer + "/api/accounts/oauth/token":
			if r.FormValue("grant_type") != "refresh_token" || r.FormValue("refresh_token") != "r1" || r.FormValue("client_id") != "client" {
				t.Error("bad refresh")
			}
			refreshes.Add(1)
			return authResponse(200, rotatedGrant)
		case chatGPTResource + "/models":
			if r.Header.Get("Authorization") != "Bearer a2" {
				t.Error("bad credentials")
			}
			return authResponse(200, `{"models":[{"visibility":"hidden","slug":"hidden"},{"visibility":"list","slug":"test","display_name":"Test"},{"visibility":"list","slug":"other","supported_reasoning_levels":[{"effort":"high"},"low","invalid","low"]}]}`)
		default:
			return nil, errors.New("unexpected request")
		}
	})
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() {
			other := newChatGPT(g.dir)
			other.transport = g.transport
			models, err := other.Models(t.Context(), authProfile)
			want := []map[string]any{{"id": "test", "name": "Test"}, {"id": "other", "name": "other", "reasoningEfforts": []string{"low", "high"}}}
			if err != nil || !reflect.DeepEqual(models, want) {
				t.Errorf("models: %v, %v", models, err)
			}
		})
	}
	wg.Wait()
	if refreshes.Load() != 1 {
		t.Fatal("rotated more than once")
	}
}

func TestChatGPTUnauthorizedReplay(t *testing.T) {
	g := authSession(t, time.Now().Add(time.Hour).UnixMilli())
	calls := 0
	g.transport = authTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		if calls == 2 && r.FormValue("refresh_token") == "r1" {
			return authResponse(200, rotatedGrant)
		}
		data, err := io.ReadAll(r.Body)
		if err != nil || string(data) != "payload" || calls > 3 || r.Header.Get("Authorization") != map[int]string{1: "Bearer a1", 3: "Bearer a2"}[calls] {
			t.Fatal("incorrect replay")
		}
		return authResponse(401, "")
	})
	req, _ := http.NewRequest("POST", chatGPTResource+"/responses", strings.NewReader("payload"))
	if _, err := g.Do(req, authProfile); err == nil || err.Error() != "ChatGPT failed: 401" || calls != 3 {
		t.Fatal(err, calls)
	}
}

func TestChatGPTLogoutAfterRevokeFailure(t *testing.T) {
	g := authSession(t, 0)
	calls := 0
	g.transport = authTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		return authResponse(503, "")
	})
	if ok, err := g.Logout(authProfile); ok || err != nil || calls != 2 {
		t.Fatal(ok, err, calls)
	}
	if s, err := readSession(g.dir, authProfile); err != nil || s != nil {
		t.Fatal("session retained after failed revocation", err)
	}
}

func TestChatGPTRefreshErrorsAndLogout(t *testing.T) {
	g := authSession(t, 0)
	g.transport = authTransport(func(*http.Request) (*http.Response, error) {
		return authResponse(503, `{"error":"temporarily_unavailable"}`)
	})
	if _, err := g.Models(t.Context(), authProfile); err == nil || !strings.Contains(err.Error(), "503") {
		t.Fatal(err)
	}
	g.transport = authTransport(func(*http.Request) (*http.Response, error) {
		return authResponse(400, `{"error":{"code":"refresh_token_reused"}}`)
	})
	if _, err := g.Models(t.Context(), authProfile); !errors.Is(err, errSignedOut) {
		t.Fatal(err)
	}
	if s, err := readSession(g.dir, authProfile); err != nil || s != nil {
		t.Fatal("session not cleared", err)
	}
	file := filepath.Join(g.dir, authProfile+".json.session")
	if err := os.WriteFile(file, []byte("bad"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := g.Logout(authProfile); !errors.Is(err, errInvalidSession) {
		t.Fatal(err)
	}
	if _, err := os.Stat(file); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("corrupt session not cleared")
	}
}
