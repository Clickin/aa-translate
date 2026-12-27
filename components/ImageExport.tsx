import { ImageDown, LoaderCircle } from "@lucide/solid";
import { createSignal, createUniqueId } from "solid-js";
import { createImageZip, linesPerPage, type ImageFormat } from "../services/imageExport";

export const ImageExport = (props: { content: string; fileName: string }) => {
  const menuId = createUniqueId();
  const [busy, setBusy] = createSignal(false);
  let menu: HTMLDivElement;

  const download = async (format: ImageFormat) => {
    menu.hidePopover();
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
    <>
      <button
        type="button"
        popovertarget={menuId}
        disabled={busy() || !props.content}
        aria-label={busy() ? "이미지 만드는 중" : "이미지 ZIP 내보내기"}
        title="이미지 ZIP 내보내기"
        class="aa-button rounded p-2 transition-colors disabled:opacity-50"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          menu.style.top = `${rect.bottom + 6}px`;
          menu.style.right = `${window.innerWidth - Math.max(168, rect.right)}px`;
        }}
      >
        {busy() ? <LoaderCircle class="size-3.5 animate-spin" /> : <ImageDown class="size-3.5" />}
      </button>
      <div
        ref={(el) => {
          menu = el;
        }}
        id={menuId}
        popover="auto"
        class="aa-panel fixed inset-auto m-0 w-40 rounded-md p-3 text-xs shadow-lg"
      >
        <p class="mb-2">{linesPerPage}줄씩 이미지 ZIP 저장</p>
        <div class="flex gap-2">
          <button class="aa-button flex-1 rounded py-1.5" onClick={() => download("png")}>
            PNG
          </button>
          <button class="aa-button flex-1 rounded py-1.5" onClick={() => download("jpg")}>
            JPG
          </button>
        </div>
      </div>
    </>
  );
};
