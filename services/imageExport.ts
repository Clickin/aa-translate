import { zipSync } from "fflate";

export type ImageFormat = "png" | "jpg";
export const linesPerPage = 50;
const padding = 16;
const maxPages = 200;
const maxArchiveBytes = 64 * 1024 * 1024;

export async function createImageZip(content: string, format: ImageFormat): Promise<Blob> {
  if (!content) throw new Error("내보낼 내용이 없습니다.");
  if (content.length > 2_000_000) throw new Error("내용이 너무 깁니다. 파일을 나누어 주세요.");
  const lines = content.split(/\r\n?|\n/, linesPerPage * maxPages + 1);
  if (lines.length > linesPerPage * maxPages) {
    throw new Error(`한 번에 ${maxPages}페이지까지 내보낼 수 있습니다.`);
  }

  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const editor = document.querySelector(".font-aa");
  if (!ctx || !editor) throw new Error("이미지를 만들 수 없습니다.");
  const style = getComputedStyle(editor);
  const font = `${style.fontSize} ${style.fontFamily}`;
  const lineHeight = parseFloat(style.lineHeight);
  ctx.font = font;
  const space = ctx.measureText(" ").width;
  const tabWidth = Number(style.tabSize) * space;

  // Canvas collapses a tab to one space, so measure and draw at the same CSS tab stops.
  function layoutLine(line: string, y?: number) {
    let x = 0;
    for (const [index, text] of line.split("\t").entries()) {
      if (index) x = (Math.floor((x + space / 2) / tabWidth) + 1) * tabWidth;
      if (y !== undefined) ctx.fillText(text, padding + x, y);
      x += ctx.measureText(text).width;
      if (x + 2 * padding > 8192) throw new Error("한 줄의 너비가 8192px를 초과합니다.");
    }
    return x;
  }

  let width = 0;
  for (const line of lines) {
    width = Math.max(width, Math.ceil(layoutLine(line)) + 2 * padding);
  }
  const height = Math.ceil(Math.min(lines.length, linesPerPage) * lineHeight) + 2 * padding;
  if (height > 8192 || width * height > 16_000_000) {
    throw new Error("이미지가 너무 큽니다. 글자 크기를 줄여 주세요.");
  }

  const files: Record<string, Uint8Array> = {};
  const mime = format === "jpg" ? "image/jpeg" : "image/png";
  let bytes = 0;
  canvas.width = width;
  try {
    for (let start = 0; start < lines.length; start += linesPerPage) {
      const page = lines.slice(start, start + linesPerPage);
      canvas.height = Math.ceil(page.length * lineHeight) + 2 * padding;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, width, canvas.height);
      ctx.fillStyle = "black";
      ctx.font = font;
      ctx.textBaseline = "middle";
      page.forEach((line, row) => layoutLine(line, padding + (row + 0.5) * lineHeight));

      const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.95));
      if (image?.type !== mime) throw new Error("이미지를 인코딩할 수 없습니다.");
      bytes += image.size;
      if (bytes > maxArchiveBytes) {
        throw new Error("이미지 합계가 64MB를 초과합니다. 파일을 나누어 주세요.");
      }
      const number = String(start / linesPerPage + 1).padStart(3, "0");
      files[`page-${number}.${format}`] = new Uint8Array(await image.arrayBuffer());
    }
  } finally {
    canvas.width = 0;
  }
  return new Blob([zipSync(files, { level: 0 })], { type: "application/zip" });
}
