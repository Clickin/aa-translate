import { Show } from "solid-js";
import { X, Server, Coins, ArrowUpFromLine, ArrowDownToLine, AlertTriangle } from "@lucide/solid";
import type { ApiUsageStats } from "../types";

interface UsageStatsProps {
  isOpen: boolean;
  onClose: () => void;
  stats: ApiUsageStats;
}

export const UsageStats = (props: UsageStatsProps) => (
  <Show when={props.isOpen}>
    <div class="aa-modal-overlay fixed inset-0 z-[100] flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
      <div class="aa-modal flex w-full max-w-md flex-col rounded-md shadow-2xl">
        <div class="aa-modal-header flex items-center justify-between border-b p-6">
          <h2 class="aa-title flex items-center gap-2 text-lg font-bold">
            <Server class="aa-linkish w-5 h-5" />
            API 사용량 통계 (API Usage)
          </h2>
          <button
            onClick={() => props.onClose()}
            class="aa-muted hover:text-[var(--aa-text)] transition-colors"
          >
            <X class="w-5 h-5" />
          </button>
        </div>

        <div class="p-6 space-y-6">
          <div class="grid grid-cols-2 gap-4">
            <div class="aa-panel-soft rounded-md p-4">
              <div class="aa-muted mb-1 flex items-center gap-2 text-xs">
                <ArrowUpFromLine class="w-3 h-3" />
                입력 토큰 (Input)
              </div>
              <div class="aa-title font-mono text-xl">
                {props.stats.inputTokens.toLocaleString()}
              </div>
            </div>
            <div class="aa-panel-soft rounded-md p-4">
              <div class="aa-muted mb-1 flex items-center gap-2 text-xs">
                <ArrowDownToLine class="w-3 h-3" />
                출력 토큰 (Output)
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
            <div class="flex items-center justify-between mb-2">
              <div>
                <div class="aa-linkish flex items-center gap-2 text-sm font-medium">
                  <Coins class="w-4 h-4" />
                  총 예상 비용
                </div>
                <div class="aa-subtle mt-1 text-xs">기본 Gemini 모델 기준 (추정)</div>
              </div>
              <div class="aa-title font-mono text-3xl font-bold">
                ${props.stats.totalCost.toFixed(6)}
              </div>
            </div>

            <div class="aa-divider mt-3 flex items-start gap-2 border-t pt-3">
              <AlertTriangle class="w-3 h-3 shrink-0 mt-0.5" style={{ color: "var(--aa-warn)" }} />
              <p class="aa-muted text-[10px] leading-tight">
                * 위 비용은 <strong>기본 Gemini 모델 단가</strong>를 기준으로 계산된 추정치입니다.
                <br />
                실제 과금은 Google AI Studio의 현재 가격 정책을 확인하세요.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Show>
);
