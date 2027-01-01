import { createSignal } from "solid-js";
import { FileInput, FileOutput } from "@lucide/solid";
import { createJob, readJob } from "../services/externalJob";
import { groupSelectedJapaneseSentences, type TranslationGroup } from "../src/shared/grouping";
import type { TextSegment } from "../types";

interface Props {
  segments: TextSegment[];
  fileName: string;
  systemPrompt: string;
  dictionaryPrompt: string;
  busy: boolean;
  onApply: (groups: TranslationGroup[], translations: string[]) => number;
}

export function ExternalJob(props: Props) {
  const [pending, setPending] = createSignal<{
    job: ReturnType<typeof createJob>;
    groups: TranslationGroup[];
    source: TextSegment[];
  } | null>(null);
  let input!: HTMLInputElement;

  const download = () => {
    const source = props.segments;
    const groups = groupSelectedJapaneseSentences(source);
    if (!groups.length) return alert("외부에서 번역할 대사를 먼저 선택하세요.");
    const job = createJob(
      groups.map((group) => group.text),
      props.systemPrompt,
      props.dictionaryPrompt,
    );
    const link = document.createElement("a");
    link.download = `${props.fileName.replace(/\.[^.]+$/, "")}.aa-job.json`;
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(job, null, 2)], { type: "application/json" }),
    );
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setPending({ job, groups, source });
  };

  const load = async () => {
    const file = input.files?.[0];
    input.value = "";
    const task = pending();
    if (!file || !task) return;
    try {
      const translations = readJob(task.job, JSON.parse(await file.text()));
      if (task !== pending() || props.busy || props.segments !== task.source) {
        throw new Error("원문 또는 선택이 바뀌었습니다. 작업 파일을 다시 내보내세요.");
      }
      if (props.onApply(task.groups, translations)) setPending(null);
    } catch (error) {
      alert(error instanceof Error ? error.message : "작업 파일을 읽을 수 없습니다.");
    }
  };

  return (
    <>
      <button
        popovertarget="aa-file"
        popovertargetaction="hide"
        disabled={props.busy}
        onClick={download}
        title="선택한 대사와 프롬프트·사전을 외부 번역용 JSON으로 저장"
      >
        <FileOutput class="size-4" />
        외부 작업 내보내기
      </button>
      <button
        popovertarget="aa-file"
        popovertargetaction="hide"
        disabled={!pending() || props.busy}
        onClick={() => input.click()}
        title="같은 탭에서 선택을 유지한 채 번역한 JSON을 불러오세요"
      >
        <FileInput class="size-4" />
        외부 작업 가져오기
      </button>
      <input
        type="file"
        class="hidden"
        accept=".json"
        ref={(el) => {
          input = el;
        }}
        onChange={load}
      />
    </>
  );
}
