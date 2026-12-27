export interface LocalDictionary {
  name: string;
  format: "hdTrans" | "Ehnd";
  text: string;
}

export async function readLocalDictionary(file: File): Promise<LocalDictionary> {
  if (!/\.(txt|tsv)$/i.test(file.name) || /^(PreFilter|PostFilter|SkipLayer)/i.test(file.name)) {
    throw new Error(`${file.name}: hdTrans TXT·TSV 또는 Ehnd UserDict 사전을 선택하세요.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? "utf-16be"
        : "utf-8";
  let text: string;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/\r\n?/g, "\n");
  } catch {
    throw new Error(`${file.name}: UTF-8 또는 BOM이 있는 UTF-16 파일이 필요합니다.`);
  }
  let format: LocalDictionary["format"] | undefined;
  let count = 0;
  for (const [index, line] of text.split("\n").entries()) {
    if (!line.trim() || /^\s*(#|\/\/)/.test(line)) continue;
    const [ja, ko, type] = line.split("\t");
    if (!ja.trim() || !ko?.trim() || line.includes("\0")) {
      throw new Error(`${file.name} ${index + 1}행: 일본어와 한국어를 탭으로 구분하세요.`);
    }
    if (type?.trim() && !type.startsWith("//")) {
      const rowFormat = /^\d/.test(type.trim()) ? "Ehnd" : "hdTrans";
      if (format && format !== rowFormat)
        throw new Error(`${file.name}: 서로 다른 사전 형식이 섞여 있습니다.`);
      format = rowFormat;
    }
    count++;
  }
  if (!count) throw new Error(`${file.name}: 사전 항목이 없습니다.`);
  return {
    name: file.name,
    format: format ?? (/^UserDict.*\.txt$/.test(file.name) ? "Ehnd" : "hdTrans"),
    text,
  };
}
