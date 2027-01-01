import { createEffect, Show } from "solid-js";
import { X, Server, Coins, ArrowUpFromLine, ArrowDownToLine, AlertTriangle } from "@lucide/solid";
import type { ApiUsageStats } from "../types";

interface UsageStatsProps {
  isOpen: boolean;
  onClose: () => void;
  stats: ApiUsageStats;
}

export const UsageStats = (props: UsageStatsProps) => {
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
          aria-labelledby="usage-stats-title"
          class="aa-modal flex max-h-[85dvh] w-full max-w-md flex-col rounded-md shadow-2xl"
        >
          <div class="aa-modal-header flex items-center justify-between border-b p-5">
            <h2 id="usage-stats-title" class="aa-title flex items-center gap-2 text-lg font-bold">
              <Server class="aa-linkish h-5 w-5" />
              AI 사용량 통계
            </h2>
            <button
              aria-label="닫기"
              onClick={() => props.onClose()}
              class="aa-muted hover:text-[var(--aa-text)] transition-colors"
            >
              <X class="h-5 w-5" />
            </button>
          </div>

          <div class="space-y-4 overflow-y-auto p-5">
            <div class="grid grid-cols-2 gap-3">
              <div class="aa-panel-soft rounded-md p-4">
                <div class="aa-muted mb-1 flex items-center gap-2 text-xs">
                  <ArrowUpFromLine class="h-3 w-3" />
                  입력 토큰
                </div>
                <div class="aa-title font-mono text-xl">
                  {props.stats.inputTokens.toLocaleString()}
                </div>
              </div>
              <div class="aa-panel-soft rounded-md p-4">
                <div class="aa-muted mb-1 flex items-center gap-2 text-xs">
                  <ArrowDownToLine class="h-3 w-3" />
                  출력 토큰
                </div>
                <div class="aa-title font-mono text-xl">
                  {props.stats.outputTokens.toLocaleString()}
                </div>
              </div>
            </div>

            <div class="aa-panel-soft flex items-center justify-between rounded-md p-4">
              <div class="aa-muted text-sm">API 요청 횟수</div>
              <div class="aa-title text-lg font-bold">{props.stats.requestCount}회</div>
            </div>

            <div class="aa-panel-soft rounded-md p-5">
              <div class="mb-2 flex items-center justify-between gap-2">
                <div>
                  <div class="aa-linkish flex items-center gap-2 text-sm font-medium">
                    <Coins class="h-4 w-4" />
                    예상 비용 (Gemini)
                  </div>
                  <div class="aa-subtle mt-1 text-xs">기본 단가 기준 추정치</div>
                </div>
                <div class="aa-title font-mono text-2xl font-bold sm:text-3xl">
                  ${props.stats.totalCost.toFixed(6)}
                </div>
              </div>

              <div class="aa-divider mt-3 flex items-start gap-2 border-t pt-3">
                <AlertTriangle
                  class="mt-0.5 h-3.5 w-3.5 shrink-0"
                  style={{ color: "var(--aa-warn)" }}
                />
                <p class="aa-muted text-[11px] leading-relaxed">
                  예상 비용은 <strong>Gemini 프로필</strong> 사용 시 기본 단가($0.50 / $3.00 per 1M
                  토큰)로 계산됩니다. OpenAI 호환·ChatGPT 구독은 토큰과 요청 횟수만 집계되며 비용은
                  $0으로 표시됩니다. hdTrans 로컬 번역은 집계되지 않습니다.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Show>
  );
};
