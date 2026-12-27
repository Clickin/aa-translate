import { createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Upload } from "@lucide/solid";

interface FileUploadProps {
  onFileLoaded: (content: string, fileName: string) => void;
}

export const FileUpload = (props: FileUploadProps) => {
  const [isDragging, setIsDragging] = createSignal(false);

  const processFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        props.onFileLoaded(reader.result, file.name);
      }
    };
    reader.readAsText(file);
  };

  const handleFileChange: JSX.EventHandler<HTMLInputElement, Event> = (event) => {
    const file = event.currentTarget.files?.[0];
    if (file) processFile(file);
  };

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave: JSX.EventHandler<HTMLDivElement, DragEvent> = (e) => {
    e.preventDefault();
    e.stopPropagation();

    // Ignore moves between children of the drop zone.
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const file = e.dataTransfer?.files[0];
    if (file) processFile(file);
  };

  return (
    <div
      class="aa-welcome relative flex h-full w-full flex-col items-center overflow-auto px-5 py-8 text-center"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <h2 class="mt-auto mb-5 text-xl font-semibold tracking-tight">번역할 문서 열기</h2>
      <label
        for="file-upload"
        class={[
          "aa-panel relative flex w-full max-w-lg cursor-pointer flex-col items-center justify-center rounded-xl border-dashed p-4 transition-colors group focus-within:outline",
          isDragging()
            ? "scale-[1.02] border-[var(--aa-accent)] shadow-xl"
            : "hover:border-[var(--aa-accent)]",
        ]}
      >
        <div class="pointer-events-none flex flex-col items-center justify-center py-5">
          <Upload
            class={`aa-linkish size-8 mb-4 transition-transform duration-300 ${isDragging() ? "scale-110 text-[var(--aa-accent)]" : ""}`}
          />
          <p class="mb-2 text-base font-semibold">
            {isDragging() ? "파일을 여기에 놓으세요" : "파일을 끌어 놓거나 클릭하세요"}
          </p>
          <p class="aa-muted text-xs">TXT · MLT · AST &nbsp; / &nbsp; UTF-8</p>
        </div>
        <input
          id="file-upload"
          type="file"
          accept=".txt,.mlt,.ast"
          class="sr-only"
          onChange={handleFileChange}
        />
      </label>

      {isDragging() && (
        <div class="absolute inset-0 bg-[var(--aa-accent-soft)] pointer-events-none z-0" />
      )}

      <div class="mt-5 mb-auto relative z-10">
        <button
          onClick={() => props.onFileLoaded("", "new_file.txt")}
          class="aa-button-primary rounded-md px-6 py-2.5 text-sm font-medium transition-colors"
        >
          빈 문서로 시작
        </button>
      </div>
    </div>
  );
};
