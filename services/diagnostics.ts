import { createSignal } from "solid-js";

type Level = "정보" | "경고" | "오류";
interface Entry {
  level: Level;
  text: string;
}

export const [entries, setEntries] = createSignal<Entry[]>([]);
export const [logOpen, setLogOpen] = createSignal(false);

// Only pass app-generated labels and counts. Provider messages can echo prompts and keys.
export function logEvent(message: string, level: Level = "정보") {
  const time = new Date().toTimeString().slice(0, 8);
  const text = `${time} [${level}] ${message}`;
  setEntries((prev) => [{ level, text }, ...prev.slice(0, 199)]);
}

export function errorReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const status =
    (error as { status?: number })?.status ??
    Number(message.match(/(?:failed: |"code":\s*|^)([45]\d\d)\b/)?.[1]);
  if (
    /quotaexceeded|storage|저장소/i.test(message) ||
    (error instanceof Error && error.name === "QuotaExceededError")
  )
    return "저장 공간 또는 브라우저 권한 확인";
  if (message.startsWith("ChatGPT 프로필") || message.startsWith("ChatGPT 구독은"))
    return "ChatGPT 프로필에서 다시 로그인하세요.";
  if (message === "ChatGPT 응답 미완료") return "ChatGPT 응답 중단 · 결과 미적용";
  if (message === "ChatGPT 구독 사용 불가") return "ChatGPT 구독 사용 권한을 확인하세요.";
  if (message.startsWith("ChatGPT failed:"))
    return `ChatGPT HTTP ${status} · ${status === 429 ? "구독 사용량을 확인하세요." : "계정과 사용 가능한 모델을 확인하세요."}`;
  if (status === 429) return "HTTP 429 · 요청 한도 초과 · 할당량과 요청 간격 확인";
  if (status === 401 || status === 403) return `HTTP ${status} · API 키와 모델 접근 권한 확인`;
  if (status === 404) return "HTTP 404 · 서버 주소 및 모델 이름 확인";
  if (/quota|rate.limit|RESOURCE_EXHAUSTED/i.test(message))
    return "요청 한도 초과 · 할당량과 요청 간격 확인";
  if (/api[ _-]?key|unauthorized|permission.denied/i.test(message))
    return "인증 실패 · API 키와 모델 접근 권한 확인";
  if (/profile not found/i.test(message)) return "프로필 없음 · 번역 프로필 설정 필요";
  if (/timeout|timed out|abort/i.test(message)) return "시간 초과 또는 요청 취소";
  if (/fetch failed|failed to fetch|network|CORS|ECONNREFUSED/i.test(message))
    return "연결 실패 · 서버 실행 상태, 주소, 네트워크 및 CORS 확인";
  if (/엔진을 불러오지|wasm/i.test(message)) return "hdTrans 엔진 로드 실패";
  if (error instanceof SyntaxError || /JSON|parse|batch response/i.test(message))
    return "응답 또는 파일 형식 오류";
  if (Number.isInteger(status) && status >= 400 && status <= 599) return `HTTP ${status}`;
  return "원인 미확인";
}

export function logFailure(action: string, error: unknown) {
  logEvent(`${action} 실패 · ${errorReason(error)}`, "오류");
}
