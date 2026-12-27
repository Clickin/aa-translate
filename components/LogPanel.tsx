import { createSignal, For, onSettled, Show } from "solid-js";
import {
  entries,
  setEntries,
  logOpen,
  setLogOpen,
  logEvent,
  logFailure,
} from "../services/diagnostics";
import { isBrowserDeployTarget } from "../src/shared/runtime";

export function LogPanel() {
  const [feedback, setFeedback] = createSignal("");
  onSettled(() => {
    logEvent(
      `앱 시작 · ${isBrowserDeployTarget() ? "Pages" : "서버 / SEA"} · ${import.meta.env.VITE_SOURCE_REVISION.slice(0, 8)}`,
    );
    const onError = (event: ErrorEvent) => logFailure("화면 처리", event.error);
    const onRejection = (event: PromiseRejectionEvent) => logFailure("비동기 작업", event.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        entries()
          .map((e) => e.text)
          .reverse()
          .join("\n"),
      );
      setFeedback("복사됨");
    } catch {
      setFeedback("직접 선택해서 복사하세요.");
    }
  };

  return (
    <Show when={logOpen()}>
      <section
        class="aa-panel-soft shrink-0 border-b px-3 py-2 text-xs sm:px-6"
        aria-label="진단 로그"
      >
        <div class="mb-1 flex flex-wrap items-center gap-2">
          <strong class="aa-title">실시간 로그</strong>
          <span class="aa-muted">현재 탭 · 최근 200건</span>
          <span class="aa-muted ml-auto">{feedback()}</span>
          <button class="aa-button rounded px-2 py-1" onClick={copy} disabled={!entries().length}>
            전체 복사
          </button>
          <button
            class="aa-button rounded px-2 py-1"
            onClick={() => {
              setEntries([]);
              setFeedback("");
            }}
          >
            비우기
          </button>
          <button
            class="aa-button rounded px-2 py-1"
            onClick={() => {
              setLogOpen(false);
              setFeedback("");
            }}
          >
            접기
          </button>
        </div>
        <div
          role="log"
          aria-label="작업 기록"
          tabindex="0"
          class="max-h-[22vh] overflow-y-auto font-mono leading-5"
        >
          <For each={entries()} fallback={<p class="aa-muted">아직 기록이 없습니다.</p>}>
            {(entry) => (
              <div
                style={{
                  color:
                    entry.level === "오류"
                      ? "var(--aa-danger)"
                      : entry.level === "경고"
                        ? "var(--aa-warn)"
                        : "var(--aa-text)",
                }}
              >
                {entry.text}
              </div>
            )}
          </For>
        </div>
      </section>
    </Show>
  );
}
