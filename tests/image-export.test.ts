import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync } from "fflate";
import { createImageZip, linesPerPage } from "../services/imageExport";

test("createImageZip bounds input before allocating a canvas", async () => {
  await assert.rejects(createImageZip("", "png"), /내용이 없습니다/);
  await assert.rejects(createImageZip("a".repeat(2_000_001), "png"), /너무 깁니다/);
  await assert.rejects(createImageZip("\n".repeat(10_000), "jpg"), /200페이지/);
});

test("createImageZip preserves AA spacing and page order and rejects unsafe canvas output", async (t) => {
  const draws: [string, number, number][] = [];
  const ctx = {
    font: "",
    fillStyle: "",
    measureText: (text: string) => ({ width: text.length * 8 }),
    fillRect: () => {
      assert.equal(ctx.fillStyle, "white");
      draws.length = 0;
    },
    fillText: (text: string, x: number, y: number) => {
      assert.equal(ctx.font, "16px Monapo, monospace");
      draws.push([text, x, y]);
    },
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ctx,
    toBlob: (resolve: BlobCallback, type: string) => {
      const page = { type, width: canvas.width, height: canvas.height, draws };
      resolve(new Blob([JSON.stringify(page)], { type }));
    },
  };
  Object.assign(globalThis, {
    document: {
      createElement: () => canvas,
      querySelector: (selector: string) => (selector === ".font-aa" ? {} : null),
      fonts: { ready: Promise.resolve() },
    },
    getComputedStyle: () => ({
      fontSize: "16px",
      fontFamily: "Monapo, monospace",
      lineHeight: "20px",
      tabSize: "4",
    }),
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, "getComputedStyle");
  });

  const content = "  A\t　B  " + "\r\n".repeat(linesPerPage) + "끝\r";
  for (const format of ["png", "jpg"] as const) {
    const zip = await createImageZip(content, format);
    assert.equal(zip.type, "application/zip");
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    assert.deepEqual(Object.keys(files), [`page-001.${format}`, `page-002.${format}`]);
    const [first, last] = Object.values(files).map((data) =>
      JSON.parse(new TextDecoder().decode(data)),
    );
    assert.equal(first.type, format === "jpg" ? "image/jpeg" : "image/png");
    assert.equal(first.width, 96);
    assert.deepEqual(first.draws.slice(0, 2), [
      ["  A", 16, 26],
      ["　B  ", 48, 26],
    ]);
    assert.equal(first.height, 32 + linesPerPage * 20);
    assert.equal(last.height, 72);
    assert.deepEqual(last.draws, [
      ["끝", 16, 26],
      ["", 16, 46],
    ]);
    assert.equal(canvas.width, 0);
  }

  await assert.rejects(createImageZip("a".repeat(1024), "png"), /8192px/);
  canvas.toBlob = (resolve, type) => {
    const image = new Blob([], { type });
    Object.defineProperty(image, "size", { value: 34 * 1024 * 1024 });
    resolve(image);
  };
  await assert.rejects(createImageZip("A\n".repeat(linesPerPage), "png"), /64MB/);
  canvas.toBlob = (resolve) => resolve(null);
  await assert.rejects(createImageZip("A", "jpg"), /인코딩/);
  assert.equal(canvas.width, 0);
});
