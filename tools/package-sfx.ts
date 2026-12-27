import { execFileSync } from "node:child_process";
import { readdir, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { build } from "vite/rolldown";

const main = "dist/aa-server.cjs";
await build({
  input: "src/server/sea-entry.ts",
  platform: "node",
  output: { file: main, format: "cjs", codeSplitting: false },
});

const root = "dist/client";
const assets: Record<string, string> = {};
for (const file of await readdir(root, { recursive: true, withFileTypes: true })) {
  if (!file.isFile()) continue;
  const path = join(file.parentPath, file.name);
  assets["/" + relative(root, path).split(sep).join("/")] = path;
}
const output = process.platform === "win32" ? "dist/aa-translator.exe" : "dist/aa-translator";
const config = "dist/sea-config.json";
await writeFile(
  config,
  JSON.stringify({ main, output, assets, disableExperimentalSEAWarning: true }),
);
execFileSync(process.execPath, ["--build-sea", config], { stdio: "inherit" });
if (process.platform === "darwin") execFileSync("codesign", ["--force", "--sign", "-", output]);
