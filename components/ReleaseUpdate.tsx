import { createSignal, onSettled, Show } from "solid-js";
import { logEvent } from "../services/diagnostics";

export function ReleaseUpdate() {
  const [release, setRelease] = createSignal<{
    tag: string;
    canInstall: boolean;
    installed: boolean;
  }>();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);

  const check = async () => {
    try {
      const response = await fetch("/api/update");
      if (response.status === 404) return;
      if (!response.ok) throw Error();
      const result = await response.json();
      if (result.tag) setRelease(result);
      logEvent(result.tag ? `새 정식 버전 ${result.tag}` : "새 정식 릴리스 없음");
    } catch {
      logEvent("GitHub 릴리스 확인 실패 · 번역은 계속 사용할 수 있습니다.", "경고");
    }
  };
  onSettled(() => {
    void check();
  });

  const install = async () => {
    const next = release();
    if (
      !next ||
      busy() ||
      !confirm(
        `${next.tag} 실행 파일을 GitHub에서 내려받아 현재 파일을 교체할까요? 작업은 계속할 수 있으며 다음 실행부터 적용됩니다.`,
      )
    )
      return;
    setBusy(true);
    try {
      const response = await fetch("/api/update", {
        method: "POST",
        headers: { "X-AA-Update": next.tag },
      });
      if (!response.ok) throw Error();
      setRelease({ ...next, installed: true });
      logEvent("업데이트 설치 완료 · 다음 실행부터 적용");
    } catch {
      setFailed(true);
      logEvent("업데이트 설치 실패 · GitHub 릴리스에서 직접 다운로드하세요.", "경고");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Show when={release()}>
      {(next) => (
        <div class="aa-panel-soft flex flex-wrap items-center gap-3 p-2 text-xs" role="status">
          <a
            href={`https://github.com/Clickin/aa-translate/releases/tag/${next().tag}`}
            target="_blank"
            rel="noopener noreferrer"
            class="aa-linkish underline"
          >
            {next().tag} 릴리스 보기
          </a>
          <Show
            when={next().installed}
            fallback={
              <Show
                when={next().canInstall && !failed()}
                fallback={
                  <span>{failed() ? "설치 실패 · " : ""}릴리스에서 직접 다운로드하세요.</span>
                }
              >
                <button
                  class="aa-button-primary rounded px-2 py-1"
                  disabled={busy()}
                  onClick={install}
                >
                  {busy() ? "다운로드 및 검증 중…" : "업데이트 설치"}
                </button>
              </Show>
            }
          >
            설치 완료 · 실행 파일을 다시 시작하면 적용됩니다.
          </Show>
          <button class="aa-muted ml-auto" disabled={busy()} onClick={() => setRelease(undefined)}>
            {next().installed ? "확인" : "나중에"}
          </button>
        </div>
      )}
    </Show>
  );
}
