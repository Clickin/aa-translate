import { createEffect, Show } from "solid-js";
import { X, History, GitCommit } from "@lucide/solid";

interface ChangelogModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface Version {
  version: string;
  date: string;
  changes: string[];
}

const changelogData: Version[] = [
  {
    version: "0.3.1",
    date: "2027.01.01",
    changes: [
      "원문 검수 팝업에서 대사 원문을 복사하거나 검색할 부분만 드래그해 복사할 수 있습니다.",
      "화면 상단에 TXT 다운로드 버튼을 추가했습니다.",
    ],
  },
  {
    version: "0.3.0",
    date: "2027.01.01",
    changes: [
      "Windows·Linux x64용 Go 경량판만 배포합니다. 기존 Node 사용자도 Go 실행 파일을 내려받아 같은 작업 폴더에서 실행할 수 있습니다.",
      "서버가 시작되면 접속 링크를 표시하고 기본 브라우저를 한 번 엽니다.",
      "프로필을 저장할 때 동시 변경을 막고 직전 파일을 백업합니다. 서버 출처가 바뀌면 API 키를 다시 입력해야 합니다.",
      "Windows 문서의 선택 번역 위치와 수동 교정 후 되돌리기 문제를 수정했습니다.",
    ],
  },
  {
    version: "0.2.0",
    date: "2026.12.28",
    changes: [
      "Windows·Linux용 Go 경량판을 추가했습니다. hdTrans 엔진과 사전은 처음 쓸 때만 내려받아 검증한 뒤 저장합니다.",
      "Go 경량판은 기존 프로필과 ChatGPT 로그인 저장 형식을 사용합니다. Windows에서는 DPAPI를 직접 호출합니다.",
      "첫 실행부터 오프라인으로 번역하려면 hdTrans를 내장한 Node SEA를 선택하세요.",
    ],
  },
  {
    version: "0.1.0",
    date: "2026.12.27",
    changes: [
      "Clickin/aa-translate 첫 정식 릴리스입니다. 아래 v1.x 항목은 원본 프로젝트의 이전 기록입니다.",
      "hdTrans 로컬 번역, 사용자 사전 저장, 작업 자동 복구 및 원문 비교를 지원합니다.",
      "스마트 모드에서 0으로 자동 선택하고, 드래그로 감지되지 않은 글자도 복사할 수 있습니다.",
      "Windows·Linux 실행 파일에서 ChatGPT 구독 번역과 새 릴리스 확인을 지원합니다.",
    ],
  },
  {
    version: "1.12.0",
    date: "2025.11.21",
    changes: [
      "대량 번역 안정성 강화: 순차적 처리(Sequential Processing) 및 속도 조절(Throttling) 로직 적용으로 '과잉 요구' 오류 방지",
      "번역 누락 방지: 엄격한 길이 검증(Length Validation) 및 청크 단위 자동 재시도(Auto-Retry) 기능 추가",
      "청크 설정 복구: 텍스트 처리 단위를 기존 값(4000자/200항목)으로 유지하면서 안정성 확보",
    ],
  },
  {
    version: "1.11.0",
    date: "2025.11.20",
    changes: [
      "AI 모델 기본값 정비: Gemini Flash 계열 기본 모델을 현재 사용 가능한 모델로 유지",
      "비용 계산기 정확도 개선: 최신 Flash 모델 기준으로 예상 비용 계산 로직 수정 및 추정치(Estimate) 명시",
    ],
  },
  {
    version: "1.10.0",
    date: "2025.11.20",
    changes: [
      "API Key 사용자 지정 기능 추가: 기본 제공 키 대신 자신의 Gemini API Key를 입력하여 사용할 수 있습니다. (설정값은 브라우저에만 저장됨)",
      "번역 엔진 유연성 확보: 클라우드 배포 환경에서도 사용자가 직접 키를 제공하여 개인 쿼터로 이용 가능",
    ],
  },
  {
    version: "1.9.0",
    date: "2025.11.20",
    changes: [
      "뷰어 모드(Viewer Mode) 추가: 번역 및 정규식 감지 기능을 끈 상태로 가볍고 빠르게 텍스트를 열람할 수 있는 모드",
      "자동 배경색 테마 적용: 파일 형식(.mlt/.ast 등)을 감지하여 AA 감상에 최적화된 배경색(베이지/화이트) 자동 적용",
      "Light Mode 지원: 뷰어 모드에서는 가독성을 위해 라이트 테마 적용",
    ],
  },
  {
    version: "1.8.0",
    date: "2025.11.20",
    changes: [
      "드래그 선택(Drag Select) 기능 부활: 토글 버튼을 통해 활성화되며, 드래그 박스 안에 포함된 인식 가능한 텍스트만 자동으로 선택하는 스마트 기능 적용",
      "사전 데이터 영구 저장: 사용자 정의 사전이 브라우저 저장소(Local Storage)에 저장되어 새로고침 후에도 유지됨",
      "사전 백업/복원: 사용자 사전을 JSON 파일로 내보내거나 불러오는 기능 추가",
    ],
  },
  {
    version: "1.7.0",
    date: "2025.11.20",
    changes: [
      "시스템 프롬프트 편집 기능 추가: AI에게 전달되는 기본 지시문(어조, 스타일 등)을 사용자가 직접 수정 가능",
      "프롬프트 & 사전 통합: 사용자 정의 프롬프트가 사전 규칙과 함께 작동하도록 로직 고도화",
    ],
  },
  {
    version: "1.6.0",
    date: "2025.11.20",
    changes: [
      "사용자 정의 사전(Custom Dictionary) 추가: 사용자가 원하는 번역 단어를 직접 등록 및 관리 가능",
      "기본 AA 사전 탑재: 야루오, 모나 등 주요 AA 캐릭터 이름에 대한 번역 데이터 내장 (On/Off 가능)",
      "용어집 프롬프트 통합: 번역 요청 시 설정된 사전 데이터를 AI에게 전달하여 일관성 유지",
    ],
  },
  {
    version: "1.5.0",
    date: "2025.11.20",
    changes: [
      "스마트 감지 로직 개선: 공백 처리를 단순화하여 2개 이상의 연속된 공백(반각/전각 혼용 포함)만 분리자로 인식하도록 수정",
      "문맥 유지 강화: 단일 전각/반각 공백이 포함된 문장이 끊기지 않고 하나의 덩어리로 유지되도록 개선",
      "업데이트 내역(Changelog) 기능 추가",
    ],
  },
  {
    version: "1.4.0",
    date: "2025.11.20",
    changes: [
      "텍스트 분할 알고리즘 고도화: 수직선(|, │, ┃, ｜)을 벽(Wall)으로 인식하여 아스키 아트 외곽선과 텍스트 분리",
      "오인식 방지: 탭(Tab) 및 NBSP(줄바꿈 없는 공백) 처리 추가",
      "아스키 아트(AA)와 대사 간의 간격 인식 정확도 향상",
    ],
  },
  {
    version: "1.3.0",
    date: "2025.11.20",
    changes: [
      "API 비용 최적화: 요청당 약 3,000 토큰을 채워 보내도록 동적 청킹(Dynamic Chunking) 구현",
      "안전한 배치 처리: 문장이 중간에 잘리지 않도록 원자적(Atomic) 그룹화 적용",
      "상세 통계: 입력/출력 토큰 및 예상 비용을 실시간으로 계산하는 통계 창 추가",
    ],
  },
  {
    version: "1.2.0",
    date: "2025.11.20",
    changes: [
      "UI 경량화: 복잡한 드래그 선택 기능을 제거하고 클릭 기반 인터페이스로 간소화",
      "AA 필터 제거: 사용성을 저해하는 복잡한 필터 옵션을 제거하고 기본 감지 로직 강화에 집중",
      "다운로드 기능 추가: 번역된 결과를 텍스트 파일로 저장하는 기능 구현",
    ],
  },
  {
    version: "1.1.0",
    date: "2025.11.20",
    changes: [
      "Gemini 2.5 Flash 모델 적용",
      "기본 번역 엔진 구축 및 파일 업로드/파싱 기능 구현",
      "일본어 텍스트 자동 감지 및 하이라이팅 기능 추가",
    ],
  },
];

export const ChangelogModal = (props: ChangelogModalProps) => {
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
          aria-labelledby="changelog-modal-title"
          class="aa-modal flex max-h-[85dvh] w-full max-w-2xl flex-col rounded-md shadow-2xl"
        >
          <div class="aa-modal-header flex items-center justify-between border-b p-5">
            <h2
              id="changelog-modal-title"
              class="aa-title flex items-center gap-2 text-lg font-bold"
            >
              <History class="aa-linkish h-5 w-5" />
              업데이트 내역
            </h2>
            <button
              aria-label="닫기"
              onClick={() => props.onClose()}
              class="aa-muted hover:text-[var(--aa-text)] transition-colors"
            >
              <X class="h-5 w-5" />
            </button>
          </div>

          <div class="aa-muted overflow-y-auto p-5 leading-relaxed">
            <div class="relative ml-3 space-y-8 border-l border-[var(--aa-border)]">
              {changelogData.map((ver) => (
                <div class="mb-8 ml-6 relative group">
                  <span class="aa-panel-soft absolute -left-[31px] top-1.5 flex h-4 w-4 items-center justify-center rounded-full transition-colors group-hover:border-[var(--aa-accent)]">
                    <div class="h-1.5 w-1.5 rounded-full bg-[var(--aa-subtle)] transition-colors group-hover:bg-[var(--aa-accent)]"></div>
                  </span>

                  <div class="flex items-baseline justify-between mb-2">
                    <h3 class="aa-title flex items-center gap-2 text-lg font-bold">
                      v{ver.version}
                    </h3>
                    <span class="aa-subtle font-mono text-xs">{ver.date}</span>
                  </div>

                  <ul class="space-y-2">
                    {ver.changes.map((change) => (
                      <li class="aa-muted flex items-start gap-2 text-sm">
                        <GitCommit class="aa-subtle mt-0.5 h-4 w-4 shrink-0" />
                        <span>{change}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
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
