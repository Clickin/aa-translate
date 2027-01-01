import { createSignal } from "solid-js";
import { Image } from "@lucide/solid";
import { createImageZip, linesPerPage, type ImageFormat } from "../services/imageExport";

export const ImageExport = (props: { content: string; fileName: string }) => {
  const [busy, setBusy] = createSignal(false);

  const download = async (format: ImageFormat) => {
    if (busy() || !props.content) return;
    setBusy(true);
    const name = props.fileName.replace(/\.[^.]+$/, "") || "translation";
    try {
      const zip = await createImageZip(props.content, format);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(zip);
      link.download = `${name}_${format}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (error) {
      alert(`이미지 내보내기 실패: ${error instanceof Error ? error.message : "알 수 없는 오류"}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="flex items-center gap-2.5 p-2" title={`${linesPerPage}줄씩 이미지 ZIP 저장`}>
      <Image class="size-4 shrink-0" />
      <span class="mr-auto">{busy() ? "생성 중…" : "이미지 ZIP"}</span>
      <button
        class="aa-button rounded px-2 py-0.5 text-[11px]"
        disabled={busy() || !props.content}
        onClick={() => download("png")}
      >
        PNG
      </button>
      <button
        class="aa-button rounded px-2 py-0.5 text-[11px]"
        disabled={busy() || !props.content}
        onClick={() => download("jpg")}
      >
        JPG
      </button>
    </div>
  );
};
