import { createEffect, Show } from "solid-js";
import { X, Zap, Layers, Terminal, Coins } from "@lucide/solid";
import { DEFAULT_GEMINI_MODEL } from "../src/shared/gemini-models";
import {
  DEFAULT_OPENAI_COMPATIBLE_CONTEXT_TOKENS,
  GEMINI_BATCH_MAX_CHARACTERS,
  GEMINI_BATCH_MAX_ITEMS,
  MAX_OPENAI_COMPATIBLE_BATCH_ITEMS,
  RESPONSE_TOKEN_RESERVE,
} from "../src/shared/provider-utils";

interface SystemReportProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SystemReport = (props: SystemReportProps) => {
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
          aria-labelledby="system-report-title"
          class="aa-modal flex max-h-[85dvh] w-full max-w-2xl flex-col rounded-md shadow-2xl"
        >
          <div class="aa-modal-header flex items-center justify-between border-b p-5">
            <h2 id="system-report-title" class="aa-title flex items-center gap-2 text-lg font-bold">
              <Terminal class="aa-linkish h-5 w-5" />
              시스템 정보 · 동작 방식
            </h2>
            <button
              aria-label="닫기"
              onClick={() => props.onClose()}
              class="aa-muted hover:text-[var(--aa-text)] transition-colors"
            >
              <X class="h-5 w-5" />
            </button>
          </div>

          <div class="aa-muted space-y-6 overflow-y-auto p-5 leading-relaxed">
            <section>
              <h3 class="aa-title mb-2 flex items-center gap-2 text-base font-semibold">
                <Layers class="h-4 w-4" style={{ color: "var(--aa-success)" }} />
                1. 스마트 텍스트 분할 (Segmentation)
              </h3>
              <p class="aa-muted text-sm">
                아스키 아트(AA)의 구조를 밀도 휴리스틱과 여백·구분선 분석으로 파악해 캐릭터 대사와
                그림 선(Drawing strokes)을 구분합니다. 반복되는 오인식은 [설정 → 선택 규칙]에서
                고정할 수 있습니다.
              </p>
            </section>

            <section>
              <h3 class="aa-title mb-2 flex items-center gap-2 text-base font-semibold">
                <Zap class="h-4 w-4" style={{ color: "var(--aa-warn)" }} />
                2. 엔진별 배치 번역 (Batch Translation)
              </h3>
              <div class="aa-panel-soft space-y-1 rounded-md p-4 font-mono text-xs">
                <p>
                  Gemini:{" "}
                  <span class="aa-linkish">
                    최대 {GEMINI_BATCH_MAX_CHARACTERS.toLocaleString()}자 / {GEMINI_BATCH_MAX_ITEMS}
                    항목
                  </span>{" "}
                  (기본 모델 {DEFAULT_GEMINI_MODEL})
                </p>
                <p>
                  OpenAI 호환 · ChatGPT 구독:{" "}
                  <span class="aa-linkish">
                    컨텍스트 토큰(기본 {DEFAULT_OPENAI_COMPATIBLE_CONTEXT_TOKENS.toLocaleString()} −{" "}
                    {RESPONSE_TOKEN_RESERVE}) / 최대 {MAX_OPENAI_COMPATIBLE_BATCH_ITEMS}항목
                  </span>
                </p>
                <p>
                  hdTrans: <span class="aa-linkish">브라우저 로컬 WASM 처리 (외부 API 미사용)</span>
                </p>
              </div>
              <ul class="aa-muted ml-2 mt-3 list-inside list-disc space-y-1.5 text-sm">
                <li>
                  <strong class="aa-title">원자적 그룹화:</strong> 문장은 중간에 자르지 않고 통째로
                  묶어 보내며, 현재 배치 한도를 넘기면 다음 배치로 넘깁니다.
                </li>
                <li>
                  <strong class="aa-title">오류 복구:</strong> 배치 응답 형식 오류나 시간 초과가
                  발생하면 청크를 더 작게 나누거나 재시도하며, 실패한 대사는 원문과 선택 상태를
                  유지합니다.
                </li>
                <li>
                  <strong class="aa-title">병렬 처리:</strong> ChatGPT 구독 프로필은 설정한 병렬
                  요청 수(최대 3개)만큼 동시에 처리합니다.
                </li>
              </ul>
            </section>

            <section>
              <h3 class="aa-title mb-2 flex items-center gap-2 text-base font-semibold">
                <Coins class="h-4 w-4" style={{ color: "var(--aa-warn)" }} />
                3. 사용량 및 예상 비용
              </h3>
              <p class="aa-muted text-sm">
                AI 번역 시 공급자가 반환한 입력·출력 토큰 수와 요청 횟수를 세션 단위로 집계합니다.
              </p>
              <div class="aa-panel-soft mt-2 space-y-1 rounded p-3 font-mono text-xs">
                <p>Gemini 예상 단가: 입력 $0.50 / 출력 $3.00 (100만 토큰당 추정치)</p>
                <p class="aa-subtle">
                  * OpenAI 호환(로컬 LLM 포함) 및 ChatGPT 구독은 비용을 $0으로 집계하며, hdTrans
                  로컬 번역은 API 사용량에 포함되지 않습니다.
                </p>
              </div>
            </section>
          </div>

          <div class="aa-modal-footer flex justify-end border-t p-4">
            <button
              onClick={() => props.onClose()}
              class="aa-button rounded px-4 py-2 text-sm font-medium transition-colors"
            >
              닫기
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};
