import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import type { Plugin } from "vite";

// The package entry point uses node:fs. Serve its unmodified browser runtime instead.
const root = dirname(createRequire(import.meta.url).resolve("hdtrans/package.json"));
const assets = new Map([
  ["worker.js", join(process.cwd(), "workers/hdtrans.worker.js")],
  ["runtime.js", join(root, "dist/runtime.js")],
  ["hdtrans_engine.js", join(root, "dist/hdtrans_engine.js")],
  ["hdtrans_engine.wasm", join(root, "dist/hdtrans_engine.wasm")],
  ["dicts.bin", join(root, "dist/dicts.hdsnap")],
  ["dicts.txt", join(root, "dist/dicts.txt")],
  ["LICENSE.txt", join(root, "LICENSE")],
  ["NOTICE.txt", join(root, "NOTICE")],
  ["THIRD-PARTY-NOTICES.txt", join(root, "THIRD-PARTY-NOTICES.txt")],
]);

export function hdtransAssets(): Plugin {
  const load = (name: string, path: string) => {
    const data = readFileSync(path);
    // The raw snapshot exceeds the Cloudflare Pages 25 MiB per-file limit.
    return name === "dicts.bin" ? gzipSync(data) : data;
  };
  return {
    name: "hdtrans-assets",
    configureServer(server) {
      server.middlewares.use("/hdtrans", (req, res, next) => {
        const name = req.url?.slice(1).split("?")[0] ?? "";
        const path = assets.get(name);
        if (!path) return next();
        const type = name.endsWith(".js")
          ? "text/javascript"
          : name.endsWith(".wasm")
            ? "application/wasm"
            : name.endsWith(".txt")
              ? "text/plain; charset=utf-8"
              : "application/octet-stream";
        res.setHeader("Content-Type", type);
        res.end(load(name, path));
      });
    },
    generateBundle() {
      for (const [name, path] of assets) {
        this.emitFile({ type: "asset", fileName: `hdtrans/${name}`, source: load(name, path) });
      }
    },
  };
}
