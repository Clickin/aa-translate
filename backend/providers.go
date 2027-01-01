package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf16"
)

type DictionaryEntry struct {
	ID         string `json:"id"`
	Original   string `json:"original"`
	Translated string `json:"translated"`
}

type TranslationRequest struct {
	ProfileID            string            `json:"profileId"`
	Mode                 string            `json:"mode"`
	Text                 string            `json:"text"`
	Texts                []string          `json:"texts"`
	CustomDictionary     []DictionaryEntry `json:"customDictionary"`
	UseDefaultDictionary *bool             `json:"useDefaultDictionary"`
	SystemInstruction    *string           `json:"systemInstruction"`
}

type translationUsage struct {
	InputTokens  int     `json:"inputTokens"`
	OutputTokens int     `json:"outputTokens"`
	RequestCount int     `json:"requestCount"`
	Cost         float64 `json:"cost"`
}

type translationResult struct {
	Text  string           `json:"text"`
	Usage translationUsage `json:"usage"`
}

type batchResult struct {
	Translations []string         `json:"translations"`
	Usage        translationUsage `json:"usage"`
}

// Keep these defaults in sync with src/shared/prompts.ts.
const defaultSystemPrompt = `You are a specialized translator for Japanese ASCII Art (AA) / Shift-JIS Art context.
Translate the text into natural, concise Korean suitable for internet communities.
Handle internet slang, onomatopoeia, and character dialogue appropriately.
Do not add filler text or explanations.`

const defaultTerms = `やる夫 -> 야루오
やらない夫 -> 야라나이오
できない子 -> 데키나이코
できる夫 -> 데키루오
できる子 -> 데키루코
やらない子 -> 야라나이코
きらない夫 -> 키라나이오
ドクオ -> 도쿠오
独男 -> 도쿠오
ショボーン -> 쇼본
荒巻スカルチノフ -> 아라마키 스칼치노프
モナー -> 모나
ギコ猫 -> 기코네코
ギコ -> 기코
しぃ -> 시이`

func (req TranslationRequest) prompts() (string, string) {
	system := defaultSystemPrompt
	if req.SystemInstruction != nil {
		system = *req.SystemInstruction
	}
	var terms []string
	if req.UseDefaultDictionary == nil || *req.UseDefaultDictionary {
		terms = append(terms, defaultTerms)
	}
	for _, entry := range req.CustomDictionary {
		terms = append(terms, entry.Original+" -> "+entry.Translated)
	}
	if len(terms) == 0 {
		return system, ""
	}
	return system, "\nTERMINOLOGY RULES (Apply strictly):\n" + strings.Join(terms, "\n") + "\n"
}

func promptJSON[T string | []string](value T) string {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(value)
	return strings.TrimSuffix(b.String(), "\n")
}

func indexedBatchContent(texts []string, dict string) string {
	return fmt.Sprintf(`Output one valid JSON object only.
Use zero-based string keys from "0" to "%d".
Each value must be the translation for the input item at the same index.
Do not add explanations.
%s
Input Array: %s`, len(texts)-1, dict, promptJSON(texts))
}

// JS String.length counts UTF-16 code units, not UTF-8 bytes.
func promptLength(s string) int {
	n := 0
	for _, r := range s {
		n += utf16.RuneLen(r)
	}
	return n
}

func promptTokens(system, content string) int {
	return (promptLength(system)+1)/2 + (promptLength(content)+1)/2 + 32
}

func contextTokens(p Profile) int {
	if p.Provider == "chatgpt" {
		return 16384
	}
	if p.MaxContextTokens > 0 {
		return p.MaxContextTokens
	}
	return 4096
}

func splitBatch(p Profile, texts []string, system, dict string) [][]string {
	var chunks [][]string
	limit := max(256, contextTokens(p)-768)
	for len(texts) > 0 {
		n := 1
		if p.Provider == "gemini" {
			chars := promptLength(texts[0])
			for n < min(len(texts), 8) {
				chars += promptLength(texts[n])
				if chars > 3000 {
					break
				}
				n++
			}
		} else {
			for n < min(len(texts), 32) && promptTokens(system, indexedBatchContent(texts[:n+1], dict)) <= limit {
				n++
			}
		}
		chunks = append(chunks, texts[:n])
		texts = texts[n:]
	}
	return chunks
}

var batchMarkup = regexp.MustCompile("(?is)<think>.*?</think>|```(?:json)?")

func parseIndexedBatch(raw string, count int, provider string) ([]string, error) {
	if raw == "" {
		return nil, fmt.Errorf("%s provider returned an empty batch response.", provider)
	}
	// Some models echo the input; retain the last complete matching JSON value.
	var result []string
	source := batchMarkup.ReplaceAllString(raw, "")
	for {
		start := strings.IndexAny(source, "[{")
		if start < 0 {
			break
		}
		source = source[start:]
		d := json.NewDecoder(strings.NewReader(source))
		var value any
		if err := d.Decode(&value); err != nil {
			source = source[1:]
			continue
		}
		source = source[d.InputOffset():]
		items, ok := value.([]any)
		if !ok {
			obj := value.(map[string]any)
			if items, ok = obj["translations"].([]any); ok {
				if len(obj) != 1 {
					continue
				}
			} else {
				if len(obj) != count {
					continue
				}
				for i := range count {
					v, exists := obj[strconv.Itoa(i)]
					if !exists {
						break
					}
					items = append(items, v)
				}
			}
		}
		if len(items) == count {
			candidate := make([]string, count)
			for i, item := range items {
				if candidate[i], ok = item.(string); !ok {
					break
				}
			}
			if ok {
				result = candidate
			}
		}
	}
	if result == nil {
		return nil, fmt.Errorf("%s provider batch response shape mismatch: expected %d translations.", provider, count)
	}
	return result, nil
}

func testProfile(ctx context.Context, g *ChatGPT, p Profile) (any, error) {
	_, err := translate(ctx, g, p, TranslationRequest{Text: "テストです。", UseDefaultDictionary: new(false)})
	if err != nil {
		return nil, err
	}
	return map[string]bool{"ok": true}, nil
}

func translate(ctx context.Context, g *ChatGPT, p Profile, req TranslationRequest) (any, error) {
	system, dict := req.prompts()
	quoted := `"` + req.Text + `"`
	if p.Provider == "chatgpt" {
		if err := selectChatGPTModel(ctx, g, &p); err != nil {
			return nil, err
		}
		quoted = promptJSON(req.Text)
	}
	result, err := infer(ctx, g, p, system, dict+"\nText to translate: "+quoted, 0)
	if err != nil {
		return nil, err
	}
	if result.Text == "" {
		result.Text = req.Text
	}
	return result, nil
}

func infer(ctx context.Context, g *ChatGPT, p Profile, system, content string, batchSize int) (translationResult, error) {
	switch p.Provider {
	case "gemini":
		return geminiContent(ctx, p, system+"\n"+content, batchSize > 0)
	case "openai-compatible":
		return openAIChat(ctx, p, system, content, batchSize)
	case "chatgpt":
		return chatGPTResponse(ctx, g, p, system, content)
	default:
		return translationResult{}, fmt.Errorf("Unsupported provider: %s", p.Provider)
	}
}

func translateBatch(ctx context.Context, g *ChatGPT, p Profile, req TranslationRequest) (any, error) {
	system, dict := req.prompts()
	chunks := splitBatch(p, req.Texts, system, dict)
	workers := 1
	if p.Provider == "chatgpt" {
		if err := selectChatGPTModel(ctx, g, &p); err != nil {
			return nil, err
		}
		workers = p.Parallelism
		if workers != 1 && workers != 2 {
			workers = 3
		}
	}
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	results := make([]batchResult, len(chunks))
	var next atomic.Int64
	var wg sync.WaitGroup
	for range min(workers, len(chunks)) {
		wg.Go(func() {
			for ctx.Err() == nil {
				i := int(next.Add(1)) - 1
				if i >= len(chunks) {
					return
				}
				result, err := translateChunk(ctx, g, p, system, dict, chunks[i], i)
				if err != nil {
					cancel(err)
					return
				}
				results[i] = result
			}
		})
	}
	wg.Wait()
	if err := context.Cause(ctx); err != nil {
		return nil, err
	}
	out := batchResult{Translations: make([]string, 0, len(req.Texts))}
	out.Usage.RequestCount = len(chunks)
	for _, result := range results {
		out.Translations = append(out.Translations, result.Translations...)
		out.Usage.InputTokens += result.Usage.InputTokens
		out.Usage.OutputTokens += result.Usage.OutputTokens
	}
	if p.Provider == "gemini" {
		out.Usage.Cost = geminiCost(out.Usage)
	}
	return out, nil
}

func translateChunk(ctx context.Context, g *ChatGPT, p Profile, system, dict string, texts []string, index int) (batchResult, error) {
	var result batchResult
	content := indexedBatchContent(texts, dict)
	name := "OpenAI-compatible"
	delays := []time.Duration{0}
	switch p.Provider {
	case "chatgpt":
		name = "ChatGPT"
	case "gemini":
		name = "Gemini"
		delays = []time.Duration{0, 4 * time.Second, 8 * time.Second}
		if index > 0 {
			delays[0] = time.Second
		}
	}
	for _, delay := range delays {
		if delay > 0 {
			select {
			case <-ctx.Done():
				return result, ctx.Err()
			case <-time.After(delay):
			}
		}
		response, err := infer(ctx, g, p, system, content, len(texts))
		if err != nil {
			return result, err
		}
		result.Usage.InputTokens += response.Usage.InputTokens
		result.Usage.OutputTokens += response.Usage.OutputTokens
		result.Translations, err = parseIndexedBatch(response.Text, len(texts), name)
		if err == nil || p.Provider != "gemini" {
			return result, err
		}
	}
	result.Translations = texts
	return result, nil
}
