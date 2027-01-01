import { createEffect, createSignal, Show } from "solid-js";
import { X, MessageSquareQuote, RotateCcw, Save } from "@lucide/solid";
import { DEFAULT_SYSTEM_PROMPT } from "../services/translationService";

interface PromptModalProps {
  isOpen: boolean;
  onClose: () => void;
  systemPrompt: string;
  setSystemPrompt: (prompt: string) => void;
}

export const PromptModal = (props: PromptModalProps) => {
  const [localPrompt, setLocalPrompt] = createSignal(() =>
    props.isOpen ? props.systemPrompt : "",
  );

  createEffect(
    () => props.isOpen,
    (isOpen) => {
      if (!isOpen) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") props.onClose();
      };
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    },
  );

  const handleSave = () => {
    props.setSystemPrompt(localPrompt());
    props.onClose();
  };

  const handleReset = () => {
    setLocalPrompt(DEFAULT_SYSTEM_PROMPT);
  };

  return (
    <Show when={props.isOpen}>
      <div
        class="aa-modal-overlay fixed inset-0 z-[100] flex items-center justify-center p-4 backdrop-blur-sm"
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="prompt-modal-title"
          class="aa-modal flex max-h-[85dvh] w-full max-w-2xl flex-col rounded-md shadow-2xl"
        >
          <div class="aa-modal-header flex items-center justify-between border-b p-5">
            <h2 id="prompt-modal-title" class="aa-title flex items-center gap-2 text-lg font-bold">
              <MessageSquareQuote class="aa-linkish h-5 w-5" />
              번역 프롬프트 설정
            </h2>
            <button
              aria-label="닫기"
              onClick={() => props.onClose()}
              class="aa-muted hover:text-[var(--aa-text)] transition-colors"
            >
              <X class="h-5 w-5" />
            </button>
          </div>

          <div class="flex min-h-0 flex-1 flex-col p-5">
            <p class="aa-muted mb-3 text-sm">
              AI에게 전달될 기본 지시사항(System Prompt)을 수정합니다. 번역의 어조, 스타일, 캐릭터성
              등을 정의할 수 있습니다.
              <br />
              <span class="aa-subtle text-xs">
                * 기술적인 포맷(JSON 등)과 사전 규칙은 자동으로 덧붙여지며, hdTrans 로컬 번역에는
                적용되지 않습니다.
              </span>
            </p>

            <textarea
              value={localPrompt()}
              onInput={(e) => setLocalPrompt(e.currentTarget.value)}
              class="aa-input min-h-[260px] flex-1 w-full resize-y rounded-md p-4 font-mono text-sm leading-relaxed"
              placeholder="AI에게 내릴 지시사항을 입력하세요..."
            />
          </div>

          <div class="aa-modal-footer flex items-center justify-end gap-2 border-t p-4">
            <button
              onClick={handleReset}
              class="aa-button mr-auto flex items-center gap-1.5 rounded px-3 py-2 text-sm transition-colors"
              title="기본값으로 초기화"
            >
              <RotateCcw class="h-4 w-4" />
              초기화
            </button>
            <button
              onClick={() => props.onClose()}
              class="aa-button rounded px-4 py-2 text-sm transition-colors"
            >
              취소
            </button>
            <button
              onClick={handleSave}
              class="aa-button-primary flex items-center gap-2 rounded px-5 py-2 text-sm font-medium transition-colors"
            >
              <Save class="h-4 w-4" />
              설정 저장
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};
