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
      class="flex flex-col items-center justify-center h-full w-full p-8 relative"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <label
        for="file-upload"
        class={[
          "aa-panel flex h-64 w-full max-w-2xl cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed transition-all duration-300 group relative z-10",
          isDragging()
            ? "scale-[1.02] border-[var(--aa-accent)] shadow-xl"
            : "hover:border-[var(--aa-accent)]",
        ]}
      >
        <div class="aa-muted pointer-events-none flex flex-col items-center justify-center pt-5 pb-6 group-hover:text-[var(--aa-accent)]">
          <Upload
            class={`w-12 h-12 mb-4 transition-transform duration-300 ${isDragging() ? "scale-110 text-[var(--aa-accent)]" : ""}`}
          />
          <p class="mb-2 text-lg font-semibold">
            {isDragging() ? "파일을 여기에 놓으세요" : "텍스트 파일(.txt) 업로드"}
          </p>
          <p class="text-sm opacity-70">클릭하거나 파일을 드래그하여 AA 파일을 여세요</p>
        </div>
        <input
          id="file-upload"
          type="file"
          accept=".txt,.mlt,.ast"
          class="hidden"
          onChange={handleFileChange}
        />
      </label>

      {isDragging() && (
        <div class="absolute inset-0 bg-[var(--aa-accent-soft)] pointer-events-none z-0" />
      )}

      <div class="mt-8 flex flex-col items-center gap-4 relative z-10">
        <button
          onClick={() => props.onFileLoaded("", "new_file.txt")}
          class="aa-button rounded px-6 py-2 text-sm font-medium transition-colors"
        >
          빈 파일로 시작하기 (직접 붙여넣기)
        </button>
        <p class="aa-subtle max-w-md text-center text-sm">
          팁: .txt 파일이 깨져 보인다면 UTF-8로 저장 후 업로드해주세요. (Shift-JIS 등의 인코딩 이슈
          방지)
        </p>
      </div>
    </div>
  );
};
