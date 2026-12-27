package main

import (
	"bufio"
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
)

var errChatGPTLocal = errors.New("ChatGPT 구독은 127.0.0.1 로컬 실행에서만 지원합니다.")

func selectChatGPTModel(ctx context.Context, g *ChatGPT, p *Profile) error {
	if g == nil {
		return errChatGPTLocal
	}
	if p.Model != "" {
		return nil
	}
	available, err := g.Models(ctx, p.ID)
	if err != nil {
		return err
	}
	models, _ := available.([]map[string]any)
	if len(models) > 0 {
		p.Model, _ = models[0]["id"].(string)
	}
	if p.Model == "" {
		return errors.New("ChatGPT 사용 가능한 모델이 없습니다.")
	}
	return nil
}

func chatGPTResponse(ctx context.Context, g *ChatGPT, p Profile, system, content string) (translationResult, error) {
	body := map[string]any{
		"model": p.Model, "instructions": system, "store": false, "stream": true,
		"input": []map[string]string{{"role": "user", "content": content}},
	}
	if p.ReasoningEffort != "" {
		body["reasoning"] = map[string]string{"effort": p.ReasoningEffort}
	}
	req, err := providerRequest(ctx, chatGPTResource+"/responses", body)
	if err != nil {
		return translationResult{}, err
	}
	res, err := g.Do(req, p.ID)
	if err != nil {
		return translationResult{}, err
	}
	defer res.Body.Close()
	return readChatGPTStream(res.Body)
}

func readChatGPTStream(r io.Reader) (translationResult, error) {
	scan := bufio.NewScanner(r)
	scan.Buffer(nil, 16<<20)
	var data bytes.Buffer
	var text strings.Builder
	incomplete := errors.New("ChatGPT 응답 미완료")
	for scan.Scan() {
		line := scan.Text()
		if line != "" {
			if field, ok := strings.CutPrefix(line, "data:"); ok {
				data.WriteString(strings.TrimPrefix(field, " "))
				data.WriteByte('\n')
			}
			continue
		}
		if data.Len() == 0 {
			continue
		}
		var event struct {
			Type, Code string
			Delta      any
			Error      struct{ Code string }
			Response   struct {
				Status string
				Error  struct{ Code string }
				Usage  struct {
					Input  int `json:"input_tokens"`
					Output int `json:"output_tokens"`
				}
			}
		}
		if json.Unmarshal(data.Bytes(), &event) != nil {
			return translationResult{}, incomplete
		}
		data.Reset()
		switch event.Type {
		case "response.output_text.delta":
			delta, _ := event.Delta.(string)
			text.WriteString(delta)
		case "response.completed":
			answer := strings.TrimSpace(text.String())
			if answer == "" || (event.Response.Status != "" && event.Response.Status != "completed") {
				return translationResult{}, incomplete
			}
			u := event.Response.Usage
			return translationResult{answer, translationUsage{InputTokens: u.Input, OutputTokens: u.Output, RequestCount: 1}}, nil
		case "response.failed", "response.incomplete", "error":
			switch cmp.Or(event.Response.Error.Code, event.Code, event.Error.Code) {
			case "subscription_sharing_usage_limit_exceeded":
				return translationResult{}, errors.New("ChatGPT failed: 429")
			case "subscription_sharing_usage_unavailable":
				return translationResult{}, errors.New("ChatGPT 구독 사용 불가")
			}
			return translationResult{}, incomplete
		}
	}
	if err := scan.Err(); err != nil {
		return translationResult{}, err
	}
	return translationResult{}, incomplete
}
