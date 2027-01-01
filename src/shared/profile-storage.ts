import type { TranslationProfileInput } from "../../types.js";

export function sameEndpoint(a: TranslationProfileInput, b: TranslationProfileInput) {
  if (a.provider !== b.provider) return false;
  try {
    const origin = new URL(a.baseUrl).origin;
    return origin !== "null" && origin === new URL(b.baseUrl).origin;
  } catch {
    return false;
  }
}

export function parseProfiles(raw: string) {
  try {
    const profiles = JSON.parse(raw) as (TranslationProfileInput & {
      id: string;
      isDefault: boolean;
    })[];
    const ids = new Set<string>();
    for (const p of profiles) {
      if (
        typeof p.id !== "string" ||
        !p.id.trim() ||
        ids.has(p.id) ||
        typeof p.name !== "string" ||
        !p.name.trim() ||
        !["gemini", "openai-compatible", "chatgpt"].includes(p.provider) ||
        typeof p.baseUrl !== "string" ||
        typeof p.model !== "string" ||
        typeof p.isDefault !== "boolean" ||
        (p.apiKey !== undefined && typeof p.apiKey !== "string")
      )
        throw new Error();
      ids.add(p.id);
    }
    if (Array.isArray(profiles)) return profiles;
  } catch {
    // JSON syntax errors can contain part of a key.
  }
  throw new Error("프로필 데이터가 손상되었습니다. 저장본을 확인하세요.");
}
