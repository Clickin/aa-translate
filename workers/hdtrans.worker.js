import createEngine from "./hdtrans_engine.js";
import { HdTrans } from "./runtime.js";

async function loadDictionary(engine, name, path) {
  const response = await fetch(new URL(name, import.meta.url));
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const data =
    name === "dicts.bin"
      ? await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
      : await response.arrayBuffer();
  engine.FS.writeFile(path, new Uint8Array(data));
}

async function init() {
  const engine = await createEngine();
  await Promise.all([
    loadDictionary(engine, "dicts.bin", "/dicts.hdsnap"),
    loadDictionary(engine, "dicts.txt", "/dicts.txt"),
  ]);
  return HdTrans.init({ module: engine, directories: ["/dicts.hdsnap"] });
}

let translator;
self.onmessage = async ({ data: { texts, dictionary, ehnd } }) => {
  try {
    translator ??= await init();
    translator.setEhnd(ehnd ? { "UserDict_local.txt": ehnd } : {}, { strict: true });
    translator.setUserDictRaw(dictionary, { strict: true });
    const translations = texts.map((text) => {
      if (!text.trim()) return text;
      const result = translator.translate(text);
      return result.trim() ? result : text;
    });
    self.postMessage({ translations });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
