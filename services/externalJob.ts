export function createJob(texts: string[], systemPrompt: string, dictionaryPrompt: string) {
  const width = Math.max(4, String(texts.length).length);
  return {
    format: "fangal-aa-translation-job",
    version: 1,
    jobId: globalThis.crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    sourceFileName: "",
    guide: [
      "systemPrompt와 terminology에 따라 각 source를 한국어로 번역하세요.",
      "items의 translation 값만 채우고 항목을 합치거나 나누지 마세요.",
      "번역을 건너뛸 때는 빈 문자열을 남기고 UTF-8 JSON으로 저장하세요.",
    ],
    systemPrompt,
    terminology: dictionaryPrompt || "추가 용어 없음",
    items: texts.map((source, index) => ({
      id: `#${String(index + 1).padStart(width, "0")}`,
      source,
      translation: "",
    })),
  };
}

export function readJob(job: ReturnType<typeof createJob>, input: unknown): string[] {
  const file = input as Partial<typeof job>;
  if (file?.format !== job.format || file.version !== job.version) {
    throw new Error("지원하지 않는 번역 작업 파일 형식 또는 버전입니다.");
  }
  if (file.jobId !== job.jobId) {
    throw new Error("현재 내보낸 번역 작업과 다른 파일입니다.");
  }
  if (!Array.isArray(file.items) || file.items.length !== job.items.length) {
    throw new Error("내보낸 번역 항목 수와 일치하지 않습니다.");
  }

  const remaining = new Map(job.items.map(({ id }, index) => [id, index]));
  const translations: string[] = [];
  for (const item of file.items) {
    const index = remaining.get(item?.id);
    if (index === undefined) {
      throw new Error("알 수 없거나 중복된 번역 항목 ID입니다.");
    }
    remaining.delete(item.id);
    if (item.source !== job.items[index].source) {
      throw new Error(`${item.id} 항목의 원문이 변경되었습니다.`);
    }
    const translation = item.translation ?? "";
    if (typeof translation !== "string") {
      throw new Error(`${item.id} 항목의 번역은 문자열이어야 합니다.`);
    }
    translations[index] = translation.trim() ? translation : "";
  }
  return translations;
}
