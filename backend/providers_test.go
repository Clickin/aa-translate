package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func TestIndexedBatch(t *testing.T) {
	for _, raw := range []string{`[null]`, `[{}]`, `{"0":"a","1":"b"}`, `{"translations":["a"],"1":"b"}`} {
		if _, err := parseIndexedBatch(raw, 1, "Test"); err == nil {
			t.Errorf("accepted %s", raw)
		}
	}
	for _, text := range []string{
		`Input Array: ["こんにちは","世界"] Output: {"1":"둘","0":"하나"}`,
		"```json\n{\"translations\":[\"하나\",\"둘\"]}\n```",
		`["하나","둘"] <think>["ignore","this"]</think> ["wrong length"]`,
	} {
		got, err := parseIndexedBatch(text, 2, "Test")
		if err != nil || !slices.Equal(got, []string{"하나", "둘"}) {
			t.Fatalf("%q: got %q, %v", text, got, err)
		}
	}
	if _, err := parseIndexedBatch(`{"0":"하나","2":"셋"}`, 2, "Test"); err == nil {
		t.Fatal("accepted missing index")
	}
	p := Profile{Provider: "openai-compatible", MaxContextTokens: 1200}
	line := strings.Repeat("あ", 260)
	if chunks := splitBatch(p, []string{line, line, line}, "Translate to Korean.", ""); len(chunks) != 2 {
		t.Fatalf("expected two context-sized chunks, got %d", len(chunks))
	}
	p.Provider = "gemini"
	if chunks := splitBatch(p, append([]string{strings.Repeat("😀", 1500), "あ"}, make([]string, 8)...), "", ""); len(chunks) != 3 || len(chunks[1]) != 8 {
		t.Fatalf("Gemini ignored UTF-16 or item limits")
	}
}

func TestOpenAICompatibleProvider(t *testing.T) {
	var calls atomic.Int32
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer secret" {
			t.Error("missing bearer")
		}
		switch r.URL.Path {
		case "/v1/models":
			io.WriteString(w, `{"data":[{"id":"z"},{"id":"x/embedding-1"},{"id":"a"}]}`)
		case "/v1/chat/completions":
			var body struct {
				Messages []struct{ Content string }
				Format   json.RawMessage `json:"response_format"`
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body.Messages) != 2 {
				t.Error("bad request")
				return
			}
			content := body.Messages[1].Content
			switch calls.Add(1) {
			case 1:
				if !strings.Contains(string(body.Format), `"required":["0","1"]`) || !strings.Contains(content, "やる夫 -> 야루오") || !strings.Contains(content, "猫 -> 고양이") {
					t.Errorf("bad format or dictionary: %s %s", body.Format, content)
				}
				w.WriteHeader(422)
			case 2:
				if body.Format != nil {
					t.Error("schema retry still includes response_format")
				}
				io.WriteString(w, `{"choices":[{"message":{"content":"[\"하나\",\"둘\"]"}}],"usage":{"prompt_tokens":10,"completion_tokens":2}}`)
			case 3:
				if content != "\nText to translate: \"テストです。\"" || body.Messages[0].Content != defaultSystemPrompt {
					t.Errorf("bad profile test: %q", content)
				}
				io.WriteString(w, `{"choices":[{"message":{"content":"번역"}}]}`)
			default:
				t.Error("unexpected call")
			}
		default:
			t.Errorf("unexpected path %s", r.URL.Path)
		}
	}))
	defer s.Close()
	p := Profile{Provider: "openai-compatible", BaseURL: s.URL + "/v1///", APIKey: " secret "}
	models, err := listModels(t.Context(), nil, p)
	if err != nil || !slices.Equal(models.([]providerModel), []providerModel{{ID: "a", Name: "a"}, {ID: "z", Name: "z"}}) {
		t.Fatalf("models: %v %v", models, err)
	}
	v, err := translateBatch(t.Context(), nil, p, TranslationRequest{Texts: []string{"一", "二"}, CustomDictionary: []DictionaryEntry{{Original: "猫", Translated: "고양이"}}})
	if err != nil {
		t.Fatal(err)
	}
	got := v.(batchResult)
	if !slices.Equal(got.Translations, []string{"하나", "둘"}) || got.Usage != (translationUsage{10, 2, 1, 0}) {
		t.Fatalf("batch: %+v", got)
	}
	ok, err := testProfile(t.Context(), nil, p)
	if err != nil || !ok.(map[string]bool)["ok"] {
		t.Fatalf("profile: %v %v", ok, err)
	}
	if _, err = translate(t.Context(), nil, p, TranslationRequest{Text: strings.Repeat("長", 8192)}); err == nil || !strings.Contains(err.Error(), "too large") {
		t.Fatalf("context check: %v", err)
	}
}

type providerTransport func(*http.Request) (*http.Response, error)

func (f providerTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func providerReply(body string) (*http.Response, error) {
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
}

func TestGeminiProvider(t *testing.T) {
	t.Setenv("GEMINI_API_KEY", "key")
	previous := providerClient.Transport
	defer func() { providerClient.Transport = previous }()
	synctest.Test(t, func(t *testing.T) {
		var calls int
		providerClient.Transport = providerTransport(func(r *http.Request) (*http.Response, error) {
			if r.URL.Host != "generativelanguage.googleapis.com" || r.Header.Get("X-Goog-Api-Key") != "key" {
				t.Error("incorrect host or key")
			}
			if r.Method == "GET" {
				if r.URL.Query().Get("pageToken") == "next" {
					return providerReply(`{"models":[{"name":"models/a","supportedGenerationMethods":["generateContent"]}]}`)
				}
				return providerReply(`{"models":[{"name":"models/z","displayName":"Z","supportedGenerationMethods":["generateContent"]},{"name":"models/skip"}],"nextPageToken":"next"}`)
			}
			if r.URL.Path != "/v1beta/models/flash:generateContent" {
				t.Error(r.URL.Path)
			}
			calls++
			if calls == 1 {
				return providerReply(`{"candidates":[{"content":{"parts":[{"thought":true,"text":"skip"},{"text":" 번역 "}]}}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":2}}`)
			}
			return providerReply(`{"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":2}}`)
		})
		p := Profile{Provider: "gemini", BaseURL: "https://not-google.invalid", Model: "models/flash"}
		if _, err := listModels(t.Context(), nil, p); err == nil {
			t.Fatal("unexpected environment key for custom profile")
		}
		p.APIKey = "key"
		models, err := listModels(t.Context(), nil, p)
		if err != nil || !slices.Equal(models.([]providerModel), []providerModel{{ID: "a", Name: "a"}, {ID: "z", Name: "Z"}}) {
			t.Fatalf("models: %v %v", models, err)
		}
		single, err := translate(t.Context(), nil, p, TranslationRequest{Text: "翻訳"})
		if err != nil || single.(translationResult).Text != "번역" {
			t.Fatalf("single: %v %v", single, err)
		}
		start := time.Now()
		v, err := translateBatch(t.Context(), nil, p, TranslationRequest{Texts: []string{"翻訳"}})
		if err != nil {
			t.Fatal(err)
		}
		got := v.(batchResult)
		if got.Translations[0] != "翻訳" || got.Usage != (translationUsage{30, 6, 1, 0.000033}) || calls != 4 || time.Since(start) != 12*time.Second {
			t.Fatalf("Gemini retries: %+v, %d calls", got, calls)
		}
	})
}

func TestChatGPTStream(t *testing.T) {
	delta := "data: {\"type\":\"response.output_text.delta\",\"delta\":\"번\"}\r\n\r\n"
	stream := delta + `: keepalive

data: {"type":"response.output_text.delta",
data: "delta":"역"}

data: {"type":"response.completed","response":{"status":"completed"}}

`
	got, err := readChatGPTStream(strings.NewReader(stream))
	if err != nil || got.Text != "번역" || got.Usage.RequestCount != 1 {
		t.Fatalf("delta stream: %+v %v", got, err)
	}
	for event, want := range map[string]string{
		`[DONE]`: "미완료",
		`bad`:    "미완료",
		`{"type":"response.completed","response":{"status":"incomplete"}}`:                                     "미완료",
		`{"type":"response.failed","response":{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}}`: "429",
		`{"type":"error","code":"subscription_sharing_usage_unavailable"}`:                                     "사용 불가",
	} {
		if _, err := readChatGPTStream(strings.NewReader(delta + "data: " + event + "\n\n")); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v", event, err)
		}
	}
}

func TestChatGPTBatch(t *testing.T) {
	g := newChatGPT(t.TempDir())
	p := Profile{ID: strings.Repeat("a", 36), Provider: "chatgpt", Parallelism: 2, ReasoningEffort: "none"}
	if err := withSessionLock(g.dir, p.ID, func() (*Session, error) {
		return &Session{AccessToken: "test", ExpiresAt: time.Now().Add(time.Hour).UnixMilli()}, nil
	}); err != nil {
		t.Fatal(err)
	}
	texts := make([]string, 97)
	for i := range texts {
		texts[i] = strconv.Itoa(i)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	second := make(chan struct{})
	g.transport = providerTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path == "/v1/models" {
			return providerReply(`{"models":[{"slug":"selected","visibility":"list"}]}`)
		}
		var body struct {
			Model         string
			Reasoning     struct{ Effort string }
			Input         []struct{ Content string }
			Stream, Store bool
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			return nil, err
		}
		if body.Model != "selected" || body.Reasoning.Effort != "none" || !body.Stream || body.Store {
			t.Errorf("bad request %+v", body)
		}
		_, raw, _ := strings.Cut(body.Input[0].Content, "Input Array: ")
		var items []string
		if err := json.Unmarshal([]byte(raw), &items); err != nil {
			return nil, err
		}
		switch items[0] {
		case "0":
			select {
			case <-second:
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		case "32":
			close(second)
		}
		return providerReply(fmt.Sprintf("data: {\"type\":\"response.output_text.delta\",\"delta\":%s}\n\ndata: {\"type\":\"response.completed\",\"response\":{\"usage\":{\"input_tokens\":3,\"output_tokens\":2}}}\n\n", promptJSON(raw)))
	})
	v, err := translateBatch(ctx, g, p, TranslationRequest{Texts: texts})
	if err != nil {
		t.Fatal(err)
	}
	got := v.(batchResult)
	if !slices.Equal(got.Translations, texts) || got.Usage != (translationUsage{12, 8, 4, 0}) {
		t.Fatalf("order or usage: %+v", got)
	}
	var starts atomic.Int32
	p.Model = "selected"
	g.transport = providerTransport(func(r *http.Request) (*http.Response, error) {
		if starts.Add(1) == 2 {
			return providerReply("data: [DONE]\n\n")
		}
		<-r.Context().Done()
		return nil, r.Context().Err()
	})
	if _, err = translateBatch(ctx, g, p, TranslationRequest{Texts: texts}); err == nil || !strings.Contains(err.Error(), "미완료") || starts.Load() != 2 {
		t.Fatalf("did not cancel sibling: %v, calls: %d", err, starts.Load())
	}
}
