package main

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

const geminiModelsURL = geminiProfileURL + "/v1beta/models"

var providerClient = &http.Client{
	Timeout: 3 * time.Minute,
	// Never forward credentials (notably X-Goog-Api-Key) to a redirect target.
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func openAIBase(base string) string {
	base = strings.TrimRight(base, "/")
	if !strings.HasSuffix(base, "/v1") {
		base += "/v1"
	}
	return base
}

func providerRequest(ctx context.Context, endpoint string, body any) (*http.Request, error) {
	method := http.MethodGet
	var data []byte
	if body != nil {
		method = http.MethodPost
		var err error
		data, err = json.Marshal(body)
		if err != nil {
			return nil, err
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint, bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	return req, nil
}

func providerJSON(ctx context.Context, p Profile, path string, body, out any) (int, error) {
	base := openAIBase(p.BaseURL)
	name := "OpenAI-compatible"
	key := strings.TrimSpace(p.APIKey)
	if p.Provider == "gemini" {
		base = geminiModelsURL
		name = "Gemini"
		key = cmp.Or(key, os.Getenv("GEMINI_API_KEY"), os.Getenv("API_KEY"))
		if key == "" {
			return 0, errors.New("Gemini API key is not configured for this profile.")
		}
	}
	req, err := providerRequest(ctx, base+path, body)
	if err != nil {
		return 0, err
	}
	if p.Provider == "gemini" {
		req.Header.Set("X-Goog-Api-Key", key)
	} else if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	res, err := providerClient.Do(req)
	if err != nil {
		return 0, err
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		var failure struct{ Error struct{ Message string } }
		_ = json.NewDecoder(res.Body).Decode(&failure)
		message := cmp.Or(failure.Error.Message, http.StatusText(res.StatusCode))
		action := "provider"
		if body == nil {
			action = "model discovery"
		}
		return res.StatusCode, fmt.Errorf("%s %s failed: %d %s", name, action, res.StatusCode, message)
	}
	return res.StatusCode, json.NewDecoder(res.Body).Decode(out)
}

type providerModel struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
}

var nonGenerationModel = regexp.MustCompile(`(?i)(^|[-_/])(embed|embedding|rerank|re-rank|moderation|whisper|tts|stt)([-_/]|$)`)

func listModels(ctx context.Context, g *ChatGPT, p Profile) (any, error) {
	models := []providerModel{}
	switch p.Provider {
	case "chatgpt":
		if g == nil {
			return nil, errChatGPTLocal
		}
		return g.Models(ctx, p.ID)
	case "gemini":
		path := ""
		for {
			var page struct {
				Models []struct {
					Name, DisplayName, Description string
					SupportedGenerationMethods     []string
				}
				NextPageToken string
			}
			if _, err := providerJSON(ctx, p, path, nil, &page); err != nil {
				return nil, err
			}
			for _, m := range page.Models {
				id := strings.TrimPrefix(m.Name, "models/")
				if id == "" || !slices.Contains(m.SupportedGenerationMethods, "generateContent") {
					continue
				}
				models = append(models, providerModel{id, cmp.Or(m.DisplayName, id), m.Description})
			}
			if page.NextPageToken == "" {
				break
			}
			path = "?pageToken=" + url.QueryEscape(page.NextPageToken)
		}
	case "openai-compatible":
		var res struct{ Data []struct{ ID string } }
		if _, err := providerJSON(ctx, p, "/models", nil, &res); err != nil {
			return nil, err
		}
		for _, m := range res.Data {
			if m.ID != "" && !nonGenerationModel.MatchString(m.ID) {
				models = append(models, providerModel{ID: m.ID, Name: m.ID})
			}
		}
	default:
		return nil, fmt.Errorf("Unsupported provider: %s", p.Provider)
	}
	slices.SortFunc(models, func(a, b providerModel) int { return strings.Compare(a.ID, b.ID) })
	return models, nil
}

func geminiCost(u translationUsage) float64 {
	return float64(u.InputTokens)/1e6*0.5 + float64(u.OutputTokens)/1e6*3
}

func geminiContent(ctx context.Context, p Profile, content string, batch bool) (translationResult, error) {
	body := map[string]any{"contents": []map[string]any{
		{"role": "user", "parts": []map[string]string{{"text": content}}},
	}}
	if batch {
		body["generationConfig"] = map[string]any{"responseMimeType": "application/json", "temperature": 0}
	}
	var res struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text    string
					Thought bool
				}
			}
		}
		UsageMetadata struct{ PromptTokenCount, CandidatesTokenCount int }
	}
	path := "/" + url.PathEscape(strings.TrimPrefix(p.Model, "models/")) + ":generateContent"
	if _, err := providerJSON(ctx, p, path, body, &res); err != nil {
		return translationResult{}, err
	}
	var text strings.Builder
	if len(res.Candidates) > 0 {
		for _, part := range res.Candidates[0].Content.Parts {
			if !part.Thought {
				text.WriteString(part.Text)
			}
		}
	}
	usage := translationUsage{InputTokens: res.UsageMetadata.PromptTokenCount, OutputTokens: res.UsageMetadata.CandidatesTokenCount, RequestCount: 1}
	usage.Cost = geminiCost(usage)
	return translationResult{strings.TrimSpace(text.String()), usage}, nil
}

func indexedBatchFormat(n int) map[string]any {
	keys := make([]string, n)
	properties := make(map[string]any, n)
	for i := range n {
		keys[i] = strconv.Itoa(i)
		properties[keys[i]] = map[string]string{"type": "string", "description": fmt.Sprintf("Korean translation for input item %d.", i)}
	}
	return map[string]any{"type": "json_schema", "json_schema": map[string]any{
		"name": "indexed_batch_translations", "strict": true,
		"schema": map[string]any{"type": "object", "properties": properties, "required": keys, "additionalProperties": false},
	}}
}

func openAIChat(ctx context.Context, p Profile, system, content string, batchSize int) (translationResult, error) {
	limit, estimate := contextTokens(p), promptTokens(system, content)
	if estimate > max(256, limit-768) {
		return translationResult{}, fmt.Errorf("Request is too large for %s (%d estimated prompt tokens, %d context tokens). Increase the profile context tokens, select fewer segments, or use a larger-context model.", p.Name, estimate, limit)
	}
	body := map[string]any{
		"model": p.Model, "temperature": 0.2,
		"messages": []map[string]string{{"role": "system", "content": system}, {"role": "user", "content": content}},
	}
	if batchSize > 0 {
		body["temperature"] = 0
		body["response_format"] = indexedBatchFormat(batchSize)
	}
	var res struct {
		Choices []struct{ Message struct{ Content string } }
		Usage   struct {
			PromptTokens     int `json:"prompt_tokens"`
			CompletionTokens int `json:"completion_tokens"`
		}
	}
	status, err := providerJSON(ctx, p, "/chat/completions", body, &res)
	if batchSize > 0 && (status == 400 || status == 422) {
		delete(body, "response_format")
		_, err = providerJSON(ctx, p, "/chat/completions", body, &res)
	}
	if err != nil {
		return translationResult{}, err
	}
	var text string
	if len(res.Choices) > 0 {
		text = strings.TrimSpace(res.Choices[0].Message.Content)
	}
	return translationResult{text, translationUsage{InputTokens: res.Usage.PromptTokens, OutputTokens: res.Usage.CompletionTokens, RequestCount: 1}}, nil
}
