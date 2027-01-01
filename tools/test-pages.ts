import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";

// Serve the compiled files at a repository subpath, not the origin root.
const server = await preview({
  configFile: false,
  base: "/aa-translate/",
  build: { outDir: "dist/client" },
  preview: { host: "127.0.0.1", port: 0 },
});
const url = server.resolvedUrls!.local[0];
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page
    .context()
    .grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(url).origin });
  const checkCopy = async (label: string, expected: string) => {
    await page.getByRole("button", { name: label + " 복사", exact: true }).click();
    await page.getByRole("button", { name: label + " 복사됨", exact: true }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expected);
  };
  const requests: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", async (dialog) => {
    if (dialog.type() === "confirm" && dialog.message().startsWith("문서를 닫고")) {
      await dialog.accept();
      return;
    }
    errors.push(dialog.message());
    console.error(dialog.message());
    await dialog.dismiss();
  });
  await page.context().route("**/*", (route) => {
    const request = route.request();
    if (
      request.resourceType() === "stylesheet" &&
      request.url().startsWith("https://fonts.googleapis.com/")
    )
      return route.fulfill({ body: "" });
    requests.push(request.url());
    if (!request.url().startsWith(url) || /\/api\//.test(request.url())) return route.abort();
    return route.continue();
  });
  await page.goto(url);
  const openSettings = async (title: string) => {
    await page.getByRole("button", { name: "설정", exact: true }).click();
    await page.getByTitle(title).click();
    await page.locator("#aa-settings").waitFor({ state: "hidden", timeout: 2000 });
  };
  await openSettings("번역 프로필 설정");
  assert.ok(await page.locator('option[value="chatgpt"]').isDisabled());
  await page.reload();
  const logButton = page.getByTitle("실시간 진단 로그");
  const log = page.getByRole("log", { name: "작업 기록" });
  const engine = page.getByLabel("번역 엔진", { exact: true });
  await engine.selectOption("hdtrans");
  await openSettings("번역 사전 설정");
  await page.getByLabel("hdTrans 사전 추가").setInputFiles([
    {
      name: "words.tsv",
      mimeType: "text/plain",
      buffer: Buffer.from("学生\t학생\tn\tprio=2 force\n"),
    },
    {
      name: "UserDict_example.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("\uFEFF先生\t스승님\t1\tVHn\r\n", "utf16le"),
    },
  ]);
  await page.getByText("UserDict_example.txt · Ehnd").waitFor();
  await page.getByLabel("hdTrans 사전 추가").setInputFiles({
    name: "words.tsv",
    mimeType: "text/plain",
    buffer: Buffer.from("学生\t학우\tn\tprio=2 force\n"),
  });
  await page.getByText("사전 저장 중…").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "설정 저장 및 닫기" }).click();
  await page.reload();
  await openSettings("번역 사전 설정");
  await page.getByText("words.tsv · hdTrans").waitFor({ timeout: 5000 });
  await page.getByText("UserDict_example.txt · Ehnd").waitFor();
  await page.getByRole("button", { name: "설정 저장 및 닫기" }).click();
  assert.ok(!requests.some((path) => path.includes("/hdtrans/")));
  await logButton.click();
  await log.getByText(/앱 시작 · Pages/).waitFor();
  const source = "　 /\\  \n今日は本を読みます。\nやる夫は本を読みます。\n学生です。\n先生です。";
  await page.locator("#file-upload").setInputFiles({
    name: "aa.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(source.replaceAll("\n", "\r\n")),
  });
  await page.getByText("今日は本を読みます。", { exact: true }).first().waitFor();
  assert.equal(
    await page.getByTitle("모든 일본어 텍스트 선택").getAttribute("aria-keyshortcuts"),
    "0",
  );
  const dragText = async (selector: string, start: number, end: number) => {
    const [x1, x2, y] = await page
      .locator(selector)
      .first()
      .evaluate(
        (span, [start, end]) => {
          const range = document.createRange();
          range.setStart(span.firstChild!, start);
          range.setEnd(span.firstChild!, end);
          const rect = range.getBoundingClientRect();
          return [rect.left + 1, rect.right - 1, rect.top + rect.height / 2];
        },
        [start, end],
      );
    await page.mouse.move(x1, y);
    await page.mouse.down();
    await page.mouse.move(x2, y, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.press("ControlOrMeta+c");
    return page.evaluate(() => navigator.clipboard.readText());
  };
  assert.equal(await dragText(".aa-aa-faint", 2, 4), "/\\");
  await page.keyboard.press("0");
  await page.getByText("4개 선택됨", { exact: true }).waitFor({ timeout: 3000 });
  assert.equal(await dragText(".aa-aa-selected", 0, 3), "今日は");
  assert.equal(await page.locator(".aa-aa-selected").count(), 4);
  const tools = page.getByRole("group", { name: "번역 도구" });
  assert.equal(await tools.evaluate((el) => getComputedStyle(el).position), "fixed");
  await page.getByRole("button", { name: "일괄 번역", exact: true }).click();
  await page.getByText("오늘은 책을 읽습니다.", { exact: true }).first().waitFor();
  await page.getByText("야루오는 책을 읽습니다.", { exact: true }).first().waitFor();
  await page.getByText("학우입니다.", { exact: true }).first().waitFor();
  await page.getByText("스승님입니다.", { exact: true }).first().waitFor();
  await checkCopy(
    "번역문",
    "　 /\\  \n오늘은 책을 읽습니다.\n야루오는 책을 읽습니다.\n학우입니다.\n스승님입니다.",
  );
  await checkCopy("원문", source);
  await page.setViewportSize({ width: 375, height: 667 });
  assert.notEqual(await tools.evaluate((el) => getComputedStyle(el).position), "fixed");
  const download = page.getByRole("button", { name: "TXT 다운로드", exact: true });
  assert.ok(await download.evaluate((button) => button.getBoundingClientRect().right <= innerWidth));
  const file = page.waitForEvent("download");
  await download.click();
  assert.equal((await file).suggestedFilename(), "aa_translated.txt");
  await page.getByRole("button", { name: "파일", exact: true }).click();
  await page.getByRole("button", { name: "PNG", exact: true }).waitFor({ timeout: 2500 });
  assert.ok(
    await page.locator("#aa-file").evaluate((el) => el.getBoundingClientRect().right <= innerWidth),
  );
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 720 });
  const tooltip = page.getByRole("group", { name: "원문 검수" });
  const translated = page.locator(".aa-aa-translated").filter({ hasText: "학우입니다." });
  await translated.hover();
  await tooltip.getByText("学生です。", { exact: true }).waitFor({ timeout: 3000 });
  await tooltip.getByText("학우입니다.", { exact: true }).waitFor();
  const copyOriginal = tooltip.getByRole("button", { name: "원문 복사", exact: true });
  const box = (await copyOriginal.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 20 });
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await tooltip.getByText("복사됨").waitFor({timeout: 3000});
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "学生です。");
  assert.equal(await dragText("#aa-review [lang=ja]", 0, 2), "学生");
  await page.keyboard.press("Escape");
  await tooltip.waitFor({ state: "hidden" });
  await log.getByText(/hdTrans · 일괄 번역 .*건 완료/).waitFor();
  assert.doesNotMatch(await log.innerText(), /学生|先生|학우|스승님|aa\.txt/);
  await page.getByRole("button", { name: "접기", exact: true }).click();
  await page.evaluate(() =>
    window.dispatchEvent(
      new ErrorEvent("error", {
        error: new Error("OpenAI-compatible provider failed: 429 sk-secret-private"),
      }),
    ),
  );
  await logButton.getByText("오류 1").waitFor();
  await logButton.click();
  await log.getByText(/HTTP 429/).waitFor();
  assert.doesNotMatch(await log.innerText(), /sk-secret-private/);
  await page.getByRole("button", { name: "비우기", exact: true }).click();
  await log.getByText("아직 기록이 없습니다.").waitFor();
  await logButton.click();
  await page.getByTitle("읽기 전용 뷰어 모드").click();
  await page.locator("[data-review]").filter({ hasText: "스승님입니다." }).focus();
  await tooltip.getByText("先生です。", { exact: true }).waitFor({ timeout: 3000 });
  await page.keyboard.press("Enter");
  assert.ok(await copyOriginal.evaluate((button) => button === document.activeElement));
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "先生です。");
  await page.getByTitle("텍스트 편집 모드").click();
  const editor = page.locator("textarea:visible");
  const undo = page.getByRole("button", { name: "되돌리기", exact: true });
  await undo.waitFor();
  await editor.fill("今日は本を読みます。");
  await undo.waitFor({ state: "hidden" });
  await editor.selectText();
  await page.getByRole("button", { name: "번역", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector("textarea")?.value === "오늘은 책을 읽습니다.",
  );
  assert.equal(requests.filter((path) => path.endsWith("/dicts.bin")).length, 1);
  assert.ok(
    requests.every((path) => path.startsWith(url) && !path.includes("/api/")),
    requests.join("\n"),
  );
  await editor.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 5));
  await tooltip.getByText("今日は本を読みます。", { exact: true }).waitFor({ timeout: 3000 });
  await copyOriginal.click({ timeout: 3000 });
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "今日は本を読みます。");
  await page.getByTitle("자동 감지 번역 모드").click();
  await page.reload();
  await page.locator(".aa-aa-translated").filter({ hasText: "오늘은 책을 읽습니다." }).hover();
  await tooltip.getByText("今日は本を読みます。", { exact: true }).waitFor({ timeout: 3000 });
  await page.getByTitle("텍스트 편집 모드").click();
  const status = page.getByRole("status");
  await checkCopy("원문", "今日は本を読みます。");
  await editor.fill("첫 번째 편집");
  await editor.fill("마지막 편집");
  await status.getByText("임시 저장 대기 중").waitFor();
  await status.getByText("임시 저장됨").waitFor();
  await page.reload();
  await editor.waitFor();
  assert.equal(await editor.inputValue(), "마지막 편집");
  assert.equal(await engine.inputValue(), "hdtrans");
  await editor.fill("今日は本を読みます。");
  await page.getByTitle("자동 감지 번역 모드").click();
  await page.getByText("今日は本を読みます。", { exact: true }).first().waitFor();
  await page.getByTitle("모든 일본어 텍스트 선택").click();
  await page.locator(".aa-aa-selected").waitFor();
  const activeTool = page.locator('button[aria-keyshortcuts][aria-pressed="true"]');
  for (const key of ["1", "2", "3"]) {
    await page.keyboard.press(key);
    assert.equal(await activeTool.getAttribute("aria-keyshortcuts"), key);
  }
  await page.keyboard.press("3");
  assert.equal(await activeTool.count(), 0);
  await page.keyboard.press("1");
  await openSettings("번역 사전 설정");
  await page.keyboard.press("2");
  await page.getByRole("button", { name: "설정 저장 및 닫기" }).click();
  assert.equal(await activeTool.getAttribute("aria-keyshortcuts"), "1");
  await page.keyboard.press("Escape");
  assert.equal(await activeTool.count(), 0);
  assert.equal(await page.locator(".aa-aa-selected").count(), 1);
  // Reload before the debounce expires: pagehide must flush the pending selection.
  await page.reload();
  await page.locator(".aa-aa-selected").waitFor();
  assert.equal(await page.locator(".aa-aa-selected").innerText(), "今日は本を読みます。");
  await page.getByRole("button", { name: "파일", exact: true }).click();
  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await page.locator("#file-upload").waitFor({ state: "attached" });
  await page.reload();
  await page.locator("#file-upload").waitFor({ state: "attached" });
  await openSettings("번역 사전 설정");
  await page.getByRole("button", { name: "words.tsv 제거" }).click();
  await page.getByText("words.tsv · hdTrans").waitFor({ state: "detached" });
  await page.reload();
  await openSettings("번역 사전 설정");
  await page.getByText("UserDict_example.txt · Ehnd").waitFor();
  assert.equal(await page.getByText("words.tsv · hdTrans").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Pages: hdTrans WASM, dictionaries, worker reuse, draft autosave, restore and discard passed",
  );
} finally {
  await browser.close();
  await server.close();
}
