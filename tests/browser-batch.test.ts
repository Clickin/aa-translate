import assert from "node:assert/strict";
import test from "node:test";
import {
  translateBatchWithBrowserProfile,
  type BrowserBatchTranslateOptions,
} from "../services/browserProviderService";

const batch = (texts: string[], model = "local"): BrowserBatchTranslateOptions => ({
  profile: {
    id: "test",
    name: "Test",
    provider: model === "local" ? "openai-compatible" : "gemini",
    model,
    baseUrl: "http://localhost:1234",
    apiKey: "test-key",
    isDefault: true,
  },
  texts,
  customDictionary: [],
  useDefaultDictionary: false,
  systemInstruction: "Translate.",
});

const chat = (content: string) =>
  Response.json({
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 10, completion_tokens: 3 },
  });

const inputs = (init: RequestInit): string[] =>
  JSON.parse(JSON.parse(String(init.body)).messages[1].content.split("Input Array: ")[1]);

test("failed chunks split with bounded concurrency and preserve order, originals and usage", async (t) => {
  let active = 0;
  let peak = 0;
  const calls: string[][] = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const items = inputs(init);
    calls.push(items);
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setTimeout(resolve, items[0] === "一" ? 10 : 1));
    active--;
    if (items.length === 4) return new Response("", { status: 503 });
    if (items.length === 2)
      return chat(items[0] === "一" ? '["누락"]' : '{"0":"셋","1":"넷","2":"초과"}');
    if (items[0] === "三") return chat("invalid");
    return chat(JSON.stringify({ 0: { 一: "하나", 二: "둘", 四: "넷" }[items[0]] }));
  });
  const result = await translateBatchWithBrowserProfile(batch(["一", "二", "三", "四"]));
  assert.deepEqual(result.translations, ["하나", "둘", "三", "넷"]);
  assert.equal(peak, 2);
  assert.equal(calls.length, 7);
  assert.deepEqual(result.usage, { inputTokens: 60, outputTokens: 18, requestCount: 7, cost: 0 });
});

test("only bad items are retried; tool output, Japanese and non-strings never replace originals", async (t) => {
  const calls: string[][] = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const items = inputs(init);
    calls.push(items);
    const outputs = {
      一: "하나",
      二: "둘です",
      三: "<tool_call>run()</tool_call>",
      四: null,
      五: " ",
      六: "漢字",
    };
    if (items.length === 1 && items[0] === "二") return chat('```json\n{"0":"둘"}\n```');
    if (items.length === 1 && items[0] === "三") return chat('```tool_output\n["가짜"]\n```');
    return chat(JSON.stringify({ translations: items.map((item) => outputs[item]) }));
  });
  const result = await translateBatchWithBrowserProfile(
    batch(["一", "二", "三", "四", "五", "六"]),
  );
  assert.deepEqual(result.translations, ["하나", "둘", "三", "四", "五", "六"]);
  assert.equal(calls.flat().filter((text) => text === "一").length, 1);
});

test("abortable deadlines scale with input and a timed-out request recovers in smaller chunks", async (t) => {
  const deadlines: number[] = [];
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    deadlines.push(ms);
    return deadlines.length === 1
      ? AbortSignal.abort(new DOMException("timeout", "TimeoutError"))
      : new AbortController().signal;
  });
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    init.signal.throwIfAborted();
    return chat('["번역"]');
  });
  const result = await translateBatchWithBrowserProfile(batch(["一".repeat(1000), "二"]));
  assert.deepEqual(result.translations, ["번역", "번역"]);
  assert.equal(deadlines.length, 3);
  assert.ok(deadlines[0] > deadlines[1] && deadlines[1] > deadlines[2]);
});

test("Gemini retries unsupported thinking once without it, including the failed attempt in usage", async (t) => {
  const configs = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    configs.push(JSON.parse(init.body).generationConfig?.thinkingConfig);
    if (configs.length === 1)
      return Response.json(
        { error: { message: "thinkingLevel is not supported" } },
        { status: 400 },
      );
    return Response.json({
      candidates: [{ content: { parts: [{ text: '{"0":"하나","1":"둘"}' }] } }],
      usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 4 },
    });
  });
  const result = await translateBatchWithBrowserProfile(
    batch(["一", "二"], "gemini-3.1-flash-lite"),
  );
  assert.deepEqual(configs, [{ thinkingLevel: "LOW" }, undefined]);
  assert.deepEqual(result.translations, ["하나", "둘"]);
  assert.equal(result.usage.requestCount, 2);
  assert.equal(result.usage.inputTokens, 7);
  assert.equal(result.usage.outputTokens, 4);
  assert.ok(result.usage.cost > 0);
});

test("neither provider retries or splits authentication and quota errors", async (t) => {
  let status = 401;
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      { error: { message: status === 400 ? "API key not valid" : "thinkingLevel error" } },
      { status },
    ),
  );
  for (const model of ["local", "gemini-3.1-flash-lite"]) {
    for (status of [400, 401, 403, 429]) {
      fetch.mock.resetCalls();
      await assert.rejects(translateBatchWithBrowserProfile(batch(["一", "二"], model)));
      assert.equal(fetch.mock.callCount(), 1);
    }
  }
});

test("tool parameters are rejected only when introduced by the translation", async (t) => {
  t.mock.method(globalThis, "fetch", async (_url, init) =>
    chat(
      JSON.stringify(
        inputs(init).map((text) =>
          text.includes("一") ? "yield_time_ms 값" : "max_output_tokens 값",
        ),
      ),
    ),
  );
  const result = await translateBatchWithBrowserProfile(
    batch(["一", "二", "一 yield_time_ms", "二 max_output_tokens"]),
  );
  assert.deepEqual(result.translations, ["一", "二", "yield_time_ms 값", "max_output_tokens 값"]);
  assert.equal(result.usage.requestCount, 3);
});

test("persistent timeouts split once and disconnected requests do not fan out", async (t) => {
  const texts = Array(16).fill("一");
  let error: Error = new DOMException("timeout", "TimeoutError");
  t.mock.method(globalThis, "fetch", async () => {
    throw error;
  });
  const slow = await translateBatchWithBrowserProfile(batch(texts));
  assert.deepEqual(slow.translations, texts);
  assert.equal(slow.usage.requestCount, 3);
  error = new TypeError("Failed to fetch");
  const offline = await translateBatchWithBrowserProfile(batch(texts));
  assert.deepEqual(offline.translations, texts);
  assert.equal(offline.usage.requestCount, 1);
});
