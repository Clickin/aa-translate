import { withFileLock } from "./private-file.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readSession, saveSession, type Session } from "./chatgpt-session.js";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createRemoteJWKSet, jwtVerify } from "jose";

const issuer = "https://auth.openai.com";
export const resource = "https://api.openai.com/v1";
const keys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
const permission = "chatgpt.tokens.use.direct";
const random = () => randomBytes(32).toString("base64url");
const signedOut = "ChatGPT 프로필에서 다시 로그인하세요.";

type Registration = { client: string; sub: string };
type Attempt = {
  state: string;
  registration?: Registration;
  nonce: string;
  verifier: string;
  redirect: string;
  until: number;
};

async function grant(fields: Record<string, string>) {
  const response = await fetch(`${issuer}/api/accounts/oauth/token`, {
    method: "POST",
    body: new URLSearchParams({ ...fields, resource }),
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  const data = (await response.json().catch(() => {
    throw new Error("ChatGPT 인증 응답 오류");
  })) as {
    error: string | { code?: string };
    access_token: string;
    refresh_token: string;
    token_type: string;
    expires_in: number;
    id_token: string;
    scope?: string;
  };
  if (!response.ok) {
    if (
      [
        "invalid_grant",
        "invalid_refresh_token",
        "token_expired",
        "refresh_token_expired",
        "refresh_token_invalidated",
        "refresh_token_reused",
      ].includes(typeof data.error === "string" ? data.error : (data.error?.code ?? ""))
    )
      throw new Error(signedOut);
    throw new Error(`ChatGPT 인증 실패 (HTTP ${response.status})`);
  }
  if (data.scope != null || fields.grant_type === "authorization_code") {
    const scopes = String(data.scope).split(" ");
    if (!scopes.includes(permission) || !scopes.includes("resource.invoke"))
      throw new Error("ChatGPT 구독 사용 권한이 필요합니다.");
  }
  if (
    typeof data.access_token !== "string" ||
    !data.access_token ||
    typeof data.refresh_token !== "string" ||
    !data.refresh_token ||
    !(data.expires_in > 0) ||
    data.token_type?.toLowerCase() !== "bearer"
  )
    throw new Error("ChatGPT 인증 응답 오류");
  return {
    access: data.access_token,
    refresh: data.refresh_token,
    expires: Date.now() + data.expires_in * 1000,
    idToken: data.id_token,
  };
}

export class ChatGPTAccounts {
  private pending = new Map<string, Attempt>();
  constructor(
    private dir = join(homedir(), ".aa-translator"),
    private jwks: import("jose").JWTVerifyGetKey = keys,
  ) {}

  private path(id: string) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error("ChatGPT 프로필 ID 오류");
    return join(this.dir, `${id}.json`);
  }

  async status(id: string) {
    const session = await readSession(this.path(id) + ".session");
    return {
      account: session?.label ?? null,
      pending: (this.pending.get(id)?.until ?? 0) > Date.now(),
    };
  }

  async begin(id: string, origin: string) {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const host = join(this.dir, "host");
    await writeFile(host, `urn:uuid:${randomUUID()}`, { flag: "wx", mode: 0o600 }).catch(
      (error) => {
        if (error.code !== "EEXIST") throw error;
      },
    );
    const saved = await readFile(this.path(id), "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    const registration: Registration | undefined = saved ? JSON.parse(saved) : undefined;
    const state = random(),
      nonce = random(),
      verifier = random();
    const redirect = `${origin}/auth/callback`;
    const params = new URLSearchParams({
      client_id: registration?.client ?? "dynamic_agent_client",
      ext_agent_host_id: await readFile(host, "utf8"),
      response_type: "code",
      redirect_uri: redirect,
      resource,
      state,
      nonce,
      scope: `openid profile email offline_access resource.invoke ${permission}`,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    });
    if (!registration) params.set("agent_name_hint", "AA Translator");
    this.pending.set(id, {
      state,
      registration,
      verifier,
      nonce,
      redirect,
      until: Date.now() + 300000,
    });
    return `${issuer}/api/accounts/authorize?${params}`;
  }

  async complete(url: URL) {
    const q = url.searchParams;
    const match = [...this.pending].find(([, a]) => a.state && a.state === q.get("state"));
    if (!match) throw new Error("invalid state");
    const [id, attempt] = match;
    const { registration, nonce, redirect, verifier, until } = attempt;
    if (
      until < Date.now() ||
      redirect !== url.origin + url.pathname ||
      (q.has("iss") && q.get("iss") !== issuer)
    )
      throw new Error("invalid callback");
    attempt.state = "";
    try {
      const code = q.get("code");
      const client = q.get("client_id") ?? registration?.client;
      if (
        q.has("error") ||
        !code ||
        !client ||
        client === "dynamic_agent_client" ||
        (registration && registration.client !== client)
      )
        throw new Error("invalid grant");
      const tokens = await grant({
        grant_type: "authorization_code",
        client_id: client,
        code,
        code_verifier: verifier,
        redirect_uri: redirect,
      });
      const { payload } = await jwtVerify(tokens.idToken, this.jwks, {
        algorithms: ["RS256"],
        issuer,
        audience: client,
        requiredClaims: ["exp", "sub", "nonce"],
      });
      if (
        !payload.sub ||
        payload.nonce !== nonce ||
        (registration && registration.sub !== payload.sub) ||
        (payload.azp && payload.azp !== client)
      )
        throw new Error("invalid identity");
      if (!registration)
        await writeFile(this.path(id), JSON.stringify({ client, sub: payload.sub }), {
          flag: "wx",
          mode: 0o600,
        });
      if (this.pending.get(id) !== attempt) throw new Error("cancelled");
      const label =
        typeof payload.email === "string"
          ? payload.email.replace(/^(.).*@/, "$1***@")
          : `ChatGPT · ${id.slice(0, 8)}`;
      const file = this.path(id) + ".session";
      await withFileLock(file, async () => {
        if (this.pending.get(id) !== attempt) throw new Error("cancelled");
        await saveSession(file, {
          client,
          label,
          access: tokens.access,
          refresh: tokens.refresh,
          expires: tokens.expires,
        });
      });
    } finally {
      if (this.pending.get(id) === attempt) this.pending.delete(id);
    }
  }

  private async credentials(file: string, rejected?: string): Promise<Session> {
    const usable = (s: Session) => s.expires > Date.now() + 60000 && s.access !== rejected;
    const saved = await readSession(file);
    if (!saved) throw new Error(signedOut);
    if (usable(saved)) return saved;

    return withFileLock(file, async () => {
      // Another process may already have rotated the token while we waited.
      const session = await readSession(file);
      if (!session) throw new Error(signedOut);
      if (usable(session)) return session;
      const { access, refresh, expires } = await grant({
        grant_type: "refresh_token",
        client_id: session.client,
        refresh_token: session.refresh,
      }).catch(async (error) => {
        if (error.message === signedOut) await rm(file, { force: true });
        throw error;
      });
      const updated = { ...session, access, refresh, expires };
      await saveSession(file, updated);
      return updated;
    });
  }

  async request(id: string, path: "models" | "responses", body?: unknown, signal?: AbortSignal) {
    const file = this.path(id) + ".session";
    const { access } = await this.credentials(file);
    const send = (token: string) =>
      fetch(`${resource}/${path}`, {
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        method: body ? "POST" : "GET",
        body: JSON.stringify(body),
        redirect: "error",
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(180000)])
          : AbortSignal.timeout(180000),
      });
    let response = await send(access);
    if (response.status === 401) {
      await response.body?.cancel();
      const replacement = await this.credentials(file, access);
      response = await send(replacement.access);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`ChatGPT failed: ${response.status}`);
    }
    return response;
  }

  async logout(id: string) {
    this.pending.delete(id);
    const file = this.path(id) + ".session";
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    return withFileLock(file, async () => {
      try {
        const session = await readSession(file);
        if (!session) return true;
        return await this.revoke(session);
      } finally {
        await rm(file, { force: true });
      }
    });
  }

  private async revoke(session: Session) {
    const body = new URLSearchParams({
      token: session.refresh,
      token_type_hint: "refresh_token",
      client_id: session.client,
    });
    for (let n = 0; n < 2; n++) {
      if (n) await new Promise((resolve) => setTimeout(resolve, 500));
      const result = await fetch(`${issuer}/api/accounts/oauth/revoke`, {
        method: "POST",
        body,
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
      if (result && result.status < 500) return result.status === 200;
    }
    return false;
  }
}
