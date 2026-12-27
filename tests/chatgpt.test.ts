import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { generateKeyPair, SignJWT } from "jose";
import { ChatGPTAccounts, resource } from "../src/server/chatgpt-auth";
import { saveSession } from "../src/server/chatgpt-session";
import { ProfileStore } from "../src/server/profiles/store";
import { modelEfforts } from "../src/shared/chatgpt-settings";
import { createApp } from "../src/server/app";
import { chatGPTModels, chatGPTBatch, chatGPTSingle } from "../src/server/providers/chatgpt";

const origin = "http://127.0.0.1:3000";

test("ChatGPT settings persist, respect model support and bound parallelism", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "aat-settings-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "profiles.json");
  const store = new ProfileStore(path);
  const profile = await store.save({
    provider: "chatgpt",
    name: "Test",
    model: "gpt-6-luna",
    baseUrl: "",
  });
  assert.equal(profile.parallelism, 3);
  assert.equal(profile.reasoningEffort, undefined);
  await store.update(profile.id, { ...profile, reasoningEffort: "none", parallelism: 2 });
  const saved = (await new ProfileStore(path).list()).find((p) => p.id === profile.id)!;
  assert.equal(saved.parallelism, 2);
  assert.equal(saved.reasoningEffort, "none");
  assert.equal((await store.update(profile.id, { ...profile, parallelism: 999 })).parallelism, 3);
  assert.ok(modelEfforts(profile.model).includes("none"));
  assert.ok(!modelEfforts("gpt-6.3-astra").includes("none"));
  assert.deepEqual(modelEfforts("gpt-6-luna", ["low"]), ["low"]);
});

test("ChatGPT workers preserve source order and stop dispatching on errors", async () => {
  const chatgpt = new ChatGPTAccounts();
  const options = {
    chatgpt,
    profile: {
      id: "test",
      provider: "chatgpt" as const,
      name: "Test",
      baseUrl: "",
      model: "gpt-6-luna",
      reasoningEffort: "none" as const,
      parallelism: 2,
      isDefault: false,
    },
    customDictionary: [],
    useDefaultDictionary: false,
    systemInstruction: "translate",
    texts: Array.from({ length: 97 }, (_, i) => String(i)),
  };
  let active = 0,
    peak = 0;
  const finished: number[] = [];
  chatgpt.request = async (_id, _path, body) => {
    const { reasoning, input } = body as {
      reasoning: { effort: string };
      input: { content: string }[];
    };
    assert.equal(reasoning.effort, "none");
    const items: string[] = JSON.parse(input[0].content.split("Input Array: ")[1]);
    peak = Math.max(peak, ++active);
    if (items[0] === "0") await new Promise((resolve) => setTimeout(resolve, 15));
    active--;
    finished.push(Number(items[0]));
    const events = [
      { type: "response.output_text.delta", delta: JSON.stringify(items.map((s) => "번역" + s)) },
      { type: "response.completed", response: { usage: { input_tokens: 3, output_tokens: 2 } } },
    ];
    return new Response(events.map((e) => "data: " + JSON.stringify(e) + "\n\n").join(""));
  };
  const result = await chatGPTBatch(options);
  assert.equal(peak, 2);
  assert.equal(finished[0], 32);
  assert.deepEqual(
    result.translations,
    options.texts.map((s) => "번역" + s),
  );
  assert.deepEqual(result.usage, { inputTokens: 12, outputTokens: 8, requestCount: 4, cost: 0 });
  peak = 0;
  await chatGPTBatch({ ...options, profile: { ...options.profile, parallelism: 1 } });
  assert.equal(peak, 1);
  let calls = 0;
  chatgpt.request = async (_id, _path, _body, signal) => {
    if (++calls === 1) throw new Error("ChatGPT failed: 429");
    return new Promise<Response>((_, reject) =>
      signal!.addEventListener("abort", () => reject(signal!.reason)),
    );
  };
  await assert.rejects(chatGPTBatch(options), /429/);
  assert.equal(calls, 2);
});

test("ChatGPT routes are local-only and reject cross-site login and usage", async () => {
  const local = createApp({ localChatGPT: true });
  for (const path of ["/api/chatgpt/a/login", "/api/translation-jobs", "/api/profiles/a/test"]) {
    const res = await local.request(origin + path, {
      method: "POST",
      headers: { origin: "https://example.org" },
    });
    assert.equal(res.status, 403);
  }
  assert.equal(
    (await createApp().request(origin + "/api/chatgpt/a/status", { method: "POST" })).status,
    404,
  );
  assert.equal((await local.request(origin + "/auth/callback?code=invalid")).status, 400);
});

test("ChatGPT registration, PKCE, identity, scopes, rotation, streamed translation and logout", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "aat-auth-"));
  const prev = globalThis.fetch;
  t.after(async () => {
    globalThis.fetch = prev;
    await rm(dir, { recursive: true, force: true });
  });
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const chatgpt = new ChatGPTAccounts(dir, async () => publicKey);
  const id = randomUUID();
  const options = {
    chatgpt,
    profile: {
      id,
      provider: "chatgpt" as const,
      model: "test",
      name: "plan",
      baseUrl: "https://example.org",
      isDefault: false,
    },
    customDictionary: [],
    useDefaultDictionary: false,
    systemInstruction: "translate",
    text: "日本語",
  };
  let q: URLSearchParams;
  const login = async () => {
    q = new URL(await chatgpt.begin(id, origin)).searchParams;
    const callback = new URL(q.get("redirect_uri")!);
    callback.search = new URLSearchParams({
      code: "code",
      state: q.get("state")!,
      client_id: "client",
    }).toString();
    return callback;
  };
  let callback = await login();
  const host = q!.get("ext_agent_host_id");
  assert.equal(q!.get("client_id"), "dynamic_agent_client");
  assert.equal(q!.get("resource"), resource);
  await assert.rejects(chatgpt.complete(new URL(origin + "/auth/callback?state=bad")), /state/);
  let badNonce = true,
    hasScope = true,
    subject = "user",
    refreshes = 0,
    revoked = false;
  let output = "한국어",
    terminal = "response.completed";
  globalThis.fetch = async (url, init) => {
    const form = init?.body as URLSearchParams;
    if (String(url).endsWith("/revoke")) {
      assert.equal(form.get("token"), "r2");
      revoked = true;
      return new Response(null);
    }
    if (String(url).endsWith("/token")) {
      const refresh = form.get("grant_type") === "refresh_token";
      assert.equal(form.get("client_id"), "client");
      if (refresh) {
        assert.equal(form.get("refresh_token"), "r1");
        refreshes++;
      } else {
        assert.equal(
          createHash("sha256").update(form.get("code_verifier")!).digest("base64url"),
          q.get("code_challenge"),
        );
        assert.equal(form.get("redirect_uri"), origin + "/auth/callback");
      }
      const idToken = await new SignJWT({
        nonce: badNonce ? "other" : q.get("nonce"),
        email: "alice@example.org",
      })
        .setProtectedHeader({ alg: "RS256" })
        .setExpirationTime("1h")
        .setIssuer("https://auth.openai.com")
        .setAudience("client")
        .setSubject(subject)
        .sign(privateKey);
      return Response.json({
        scope: hasScope ? q.get("scope") : "openid",
        access_token: refresh ? "a2" : "a1",
        refresh_token: refresh ? "r2" : "r1",
        id_token: idToken,
        token_type: "Bearer",
        expires_in: refresh ? 3600 : 30,
      });
    }
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer a2");
    if (url === resource + "/models")
      return Response.json({
        models: [
          { visibility: "list", slug: "test", display_name: "Test" },
          { visibility: "hidden", slug: "hidden" },
        ],
      });
    assert.equal(url, resource + "/responses");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.store, false);
    assert.equal("reasoning" in body, false);
    assert.equal(body.stream, true);
    assert.equal(body.input[0].role, "user");
    const events = [
      { type: "response.output_text.delta", delta: output },
      {
        type: terminal,
        response: {
          usage: { input_tokens: 3, output_tokens: 2 },
          error: { code: "subscription_sharing_usage_limit_exceeded" },
        },
      },
    ];
    return new Response(events.map((e) => "data: " + JSON.stringify(e) + "\r\n\r\n").join(""));
  };
  await assert.rejects(chatgpt.complete(callback), /identity/);
  badNonce = false;
  hasScope = false;
  await assert.rejects(chatgpt.complete(await login()), /권한/);
  hasScope = true;
  callback = await login();
  await chatgpt.complete(callback);
  await assert.rejects(chatgpt.complete(callback), /state/);
  const restarted = new ChatGPTAccounts(dir);
  assert.equal((await restarted.status(id)).account, "a***@example.org");
  const file = join(dir, id + ".json.session");
  if (process.platform === "win32") {
    assert.ok(!(await readFile(file, "utf8")).includes('"refresh"'));
  } else {
    assert.equal((await stat(file)).mode & 0o777, 0o600);
  }
  assert.deepEqual(JSON.parse(await readFile(join(dir, id + ".json"), "utf8")), {
    client: "client",
    sub: "user",
  });
  const [models, single] = await Promise.all([
    chatGPTModels({ ...options, chatgpt: restarted }),
    chatGPTSingle(options),
  ]);
  assert.equal(refreshes, 1);
  assert.equal(single.text, output);
  assert.deepEqual(models, [{ id: "test", name: "Test" }]);
  output = '{"0":"한국어","1":"번역"}';
  const batch = await chatGPTBatch({
    ...options,
    chatgpt: new ChatGPTAccounts(dir),
    texts: ["日本語", "翻訳"],
  });
  assert.deepEqual(batch.translations, ["한국어", "번역"]);
  assert.equal(batch.usage.inputTokens, 3);
  terminal = "response.failed";
  await assert.rejects(chatGPTSingle(options), /429/);
  terminal = "missing";
  await assert.rejects(chatGPTSingle(options), /미완료/);
  assert.equal(refreshes, 1);
  assert.equal(await new ChatGPTAccounts(dir).logout(id), true);
  assert.equal((await new ChatGPTAccounts(dir).status(id)).account, null);
  await assert.rejects(stat(file), { code: "ENOENT" });
  assert.ok(revoked);
  await assert.rejects(chatGPTSingle(options), /로그인/);
  callback = await login();
  assert.equal(q!.get("client_id"), "client");
  assert.equal(q!.get("ext_agent_host_id"), host);
  subject = "someone-else";
  await assert.rejects(chatgpt.complete(callback), /identity/);
});

test("temporary failures keep the session; rejected refresh grants require sign-in", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "aat-refresh-"));
  const prev = globalThis.fetch;
  t.after(async () => {
    globalThis.fetch = prev;
    await rm(dir, { recursive: true, force: true });
  });
  const id = randomUUID();
  await saveSession(join(dir, id + ".json.session"), {
    label: "test",
    client: "client",
    access: "expired",
    refresh: "renew",
    expires: 0,
  });
  globalThis.fetch = async () =>
    Response.json({ error: "temporarily_unavailable" }, { status: 503 });
  await assert.rejects(new ChatGPTAccounts(dir).request(id, "models"), /503/);
  assert.equal((await new ChatGPTAccounts(dir).status(id)).account, "test");
  globalThis.fetch = async () => Response.json({ error: "invalid_grant" }, { status: 400 });
  await assert.rejects(new ChatGPTAccounts(dir).request(id, "models"), /로그인/);
  assert.equal((await new ChatGPTAccounts(dir).status(id)).account, null);
});
