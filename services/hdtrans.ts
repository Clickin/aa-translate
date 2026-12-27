import type { LocalDictionary } from "./hdtransDictionary";
import type { DictionaryEntry } from "../types";
import { DEFAULT_DICTIONARY } from "../src/shared/prompts";

let worker: Worker | undefined;
let busy = false;

export function hdtransDictionary(custom: DictionaryEntry[], useDefault: boolean): string {
  const entries = new Map<string, string>();
  for (const { original, translated } of [...(useDefault ? DEFAULT_DICTIONARY : []), ...custom]) {
    if (!original.trim() || !translated.trim()) continue;
    if (/[\t\r\n\0]/.test(original + translated)) {
      throw new Error("hdTrans 사전에는 탭이나 줄바꿈을 사용할 수 없습니다.");
    }
    entries.set(original, translated);
  }
  return Array.from(entries, ([ja, ko]) => `${ja}\t${ko}\tn\tprio=2 force`).join("\n");
}

export async function translateLocal(
  texts: string[],
  custom: DictionaryEntry[],
  useDefault: boolean,
  files: LocalDictionary[],
): Promise<string[]> {
  if (busy) throw new Error("hdTrans 번역이 진행 중입니다.");
  const dictionary = [
    ...files.filter((file) => file.format === "hdTrans").map((file) => file.text),
    hdtransDictionary(custom, useDefault),
  ].join("\n");
  const ehnd = files
    .filter((file) => file.format === "Ehnd")
    .map((file) => file.text)
    .join("\n");
  const engine = (worker ??= new Worker(new URL("./hdtrans/worker.js", document.baseURI), {
    type: "module",
  }));
  busy = true;
  try {
    return await new Promise<string[]>((resolve, reject) => {
      engine.onerror = () => reject(new Error("hdTrans 엔진을 불러오지 못했습니다."));
      engine.onmessage = ({ data }) => {
        if (data.error) reject(new Error(`hdTrans: ${data.error}`));
        else resolve(data.translations);
      };
      engine.postMessage({ texts, dictionary, ehnd });
    });
  } catch (error) {
    engine.terminate();
    worker = undefined;
    throw error;
  } finally {
    engine.onerror = engine.onmessage = null;
    busy = false;
  }
}
