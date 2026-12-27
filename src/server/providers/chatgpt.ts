import { EventSourceParserStream } from "eventsource-parser/stream";
import { efforts, parallelism } from "../../shared/chatgpt-settings.js";
import { generateDictionaryPrompt } from "../../shared/prompts.js";
import {
  buildIndexedBatchContent,
  parseIndexedBatchTranslations,
  splitBatchByOpenAICompatibleContext,
} from "../../shared/provider-utils.js";
import type {
  ProviderBatchTranslateOptions,
  ProviderListModelsOptions,
  ProviderTranslateOptions,
} from "./types.js";

function local({ chatgpt }: ProviderListModelsOptions) {
  if (!chatgpt) throw new Error("ChatGPT 구독은 127.0.0.1 로컬 실행에서만 지원합니다.");
  return chatgpt;
}

export async function chatGPTModels(options: ProviderListModelsOptions) {
  const response = await local(options).request(options.profile.id, "models");
  const { models } = (await response.json()) as {
    models: {
      visibility: string;
      slug: string;
      display_name: string;
      supported_reasoning_levels?: (string | { effort: string })[];
    }[];
  };
  const available = models
    .filter((m) => m.visibility === "list" && m.slug)
    .map((m) => {
      const levels = m.supported_reasoning_levels?.map((level) =>
        typeof level === "string" ? level : level.effort,
      );
      return {
        id: m.slug,
        name: m.display_name || m.slug,
        ...(levels && { reasoningEfforts: efforts.filter((effort) => levels.includes(effort)) }),
      };
    });
  if (!available.length) throw new Error("ChatGPT 사용 가능한 모델이 없습니다.");
  return available;
}

async function infer(
  options: ProviderTranslateOptions | ProviderBatchTranslateOptions,
  model: string,
  content: string,
  signal?: AbortSignal,
) {
  const response = await local(options).request(
    options.profile.id,
    "responses",
    {
      model,
      ...(options.profile.reasoningEffort && {
        reasoning: { effort: options.profile.reasoningEffort },
      }),
      instructions: options.systemInstruction,
      input: [{ role: "user", content }],
      store: false,
      stream: true,
    },
    signal,
  );
  if (!response.body) throw new Error("ChatGPT 응답 없음");
  const events = response.body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(new EventSourceParserStream());
  let text = "";
  for await (const message of events) {
    if (message.data === "[DONE]") break;
    let event;
    try {
      event = JSON.parse(message.data);
    } catch {
      throw new Error("ChatGPT 응답 미완료");
    }
    if (event.type === "response.output_text.delta" && typeof event.delta === "string")
      text += event.delta;
    if (event.type === "response.completed") {
      if (!text.trim() || (event.response?.status && event.response.status !== "completed")) break;
      const usage = event.response?.usage;
      return {
        text: text.trim(),
        usage: {
          inputTokens: usage?.input_tokens ?? 0,
          outputTokens: usage?.output_tokens ?? 0,
          requestCount: 1,
          cost: 0,
        },
      };
    }
    if (["response.failed", "response.incomplete", "error"].includes(event.type)) {
      const code = event.response?.error?.code ?? event.code ?? event.error?.code;
      if (code === "subscription_sharing_usage_limit_exceeded")
        throw new Error("ChatGPT failed: 429");
      if (code === "subscription_sharing_usage_unavailable")
        throw new Error("ChatGPT 구독 사용 불가");
      break;
    }
  }
  throw new Error("ChatGPT 응답 미완료");
}

async function selectedModel(options: ProviderListModelsOptions) {
  return options.profile.model || (await chatGPTModels(options))[0].id;
}

export async function chatGPTSingle(options: ProviderTranslateOptions) {
  const dict = generateDictionaryPrompt(options.customDictionary, options.useDefaultDictionary);
  return infer(
    options,
    await selectedModel(options),
    `${dict}\nText to translate: ${JSON.stringify(options.text)}`,
  );
}

export async function chatGPTBatch(options: ProviderBatchTranslateOptions) {
  const dict = generateDictionaryPrompt(options.customDictionary, options.useDefaultDictionary);
  const chunks = splitBatchByOpenAICompatibleContext(
    options.texts,
    dict,
    options.systemInstruction,
    16384,
  );
  const model = await selectedModel(options);
  const usage = { inputTokens: 0, outputTokens: 0, requestCount: 0, cost: 0 };
  const results: string[][] = [];
  const controller = new AbortController();
  let next = 0;
  const worker = async () => {
    while (next < chunks.length && !controller.signal.aborted) {
      const index = next++;
      const chunk = chunks[index];
      try {
        const result = await infer(
          options,
          model,
          buildIndexedBatchContent(chunk, dict),
          controller.signal,
        );
        results[index] = parseIndexedBatchTranslations(result.text, chunk.length, "ChatGPT");
        usage.inputTokens += result.usage.inputTokens;
        usage.outputTokens += result.usage.outputTokens;
        usage.requestCount++;
      } catch (error) {
        controller.abort(error);
        throw error;
      }
    }
  };
  const count = Math.min(chunks.length, parallelism(options.profile.parallelism));
  await Promise.all(Array.from({ length: count }, worker));
  return { translations: results.flat(), usage };
}
