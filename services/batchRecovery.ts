import { logEvent, errorReason } from "./diagnostics";
import { findBalancedJsonValues } from "../src/shared/provider-utils";

const japanese = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
const toolOutput =
  /<\/?\|?(?:tool|function)|(?:tool|function)[ _-]?(?:call|code|output|response|result)|\b(?:default_api\.|print\s*\()/i;

const hasToolOutput = (value: string, source = "") =>
  toolOutput.test(value) ||
  ["yield_time_ms", "max_output_tokens"].some(
    (marker) => value.toLowerCase().includes(marker) && !source.toLowerCase().includes(marker),
  );

export const isPermanentProviderError = (error: unknown) => {
  const status = (error as { status?: number })?.status;
  return (
    [401, 402, 403, 404, 407, 429].includes(status) ||
    /api[ _-]?key|unauthenticated|unauthorized|authentication|forbidden|invalid[ _-]?token|permission[ _-]?denied|quota|rate[ _-]?limit|resource[ _-]?exhausted|too many requests/i.test(
      String(error),
    )
  );
};

// Unlike the shared permissive parser, never coerce non-strings or discard extra indices.
const batchValues = (raw: string, count: number): unknown[] => {
  const parsed = findBalancedJsonValues(raw).at(-1);
  if (!parsed || typeof parsed !== "object") return [];
  const indexed = parsed as Record<string, unknown>;
  const keys = Object.keys(indexed);
  let values: unknown[];
  if (keys.length === 1 && Array.isArray(indexed.translations)) {
    values = indexed.translations;
  } else {
    if (keys.length !== count || keys.some((key, i) => key !== String(i))) return [];
    values = Object.values(indexed);
  }
  if (values.length !== count) return [];
  // A tool envelope around JSON is not a translation. Inline markers can be isolated by index.
  if (
    hasToolOutput(raw) &&
    !values.some((value) => typeof value === "string" && hasToolOutput(value))
  ) {
    return [];
  }
  return values;
};

export const recoverBatch = async (
  texts: string[],
  request: (items: string[]) => Promise<string | undefined>,
): Promise<string[]> => {
  const translations = [...texts];
  const pending = [texts.map((_, i) => i)];

  const translate = async (indices: number[]) => {
    let values: unknown[] = [];
    try {
      const raw = await request(indices.map((i) => texts[i]));
      if (raw) values = batchValues(raw, indices.length);
    } catch (error) {
      if (isPermanentProviderError(error)) throw error;
      logEvent(`일괄 요청 ${indices.length}건 실패 · ${errorReason(error)}`, "경고");
      const message = String(error);
      if (/network|failed to fetch|fetch failed|CORS|connection reset/i.test(message)) return;
      // Give a timed-out chunk one split, not a full tree of slow retries.
      if (
        indices.length < texts.length &&
        /timeout|timed out|abort|\b(?:408|504)\b/i.test(message)
      ) {
        return;
      }
    }

    if (!values.length && indices.length > 1) {
      logEvent(`유효한 응답 없음 · ${indices.length}건 분할 재시도`, "경고");
      const middle = Math.ceil(indices.length / 2);
      pending.push(indices.slice(0, middle), indices.slice(middle));
      return;
    }
    values.forEach((value, i) => {
      if (
        typeof value === "string" &&
        value.trim() &&
        !japanese.test(value) &&
        !hasToolOutput(value, texts[indices[i]])
      ) {
        translations[indices[i]] = value;
      } else if (indices.length > 1) {
        pending.push([indices[i]]);
      }
    });
  };

  while (pending.length) {
    await Promise.all(pending.splice(0, 2).map(translate));
  }
  return translations;
};
