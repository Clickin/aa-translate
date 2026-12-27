import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const env = { ...process.env, CGO_ENABLED: "0" };
const target = execFileSync("go", ["env", "GOOS"], { env, encoding: "utf8" }).trim();
const offline = process.argv.includes("--offline");
const output =
  "dist/aa-translator-go" + (offline ? "-offline" : "") + (target === "windows" ? ".exe" : "");
if (!offline) {
  // Pin the optional first-run download to the exact package used to build the worker.
  const { version } = JSON.parse(readFileSync("node_modules/hdtrans/package.json", "utf8"));
  const lock = readFileSync("pnpm-lock.yaml", "utf8").replaceAll("\r\n", "\n");
  const entry = lock.split(`\n  hdtrans@${version}:\n`)[1];
  const digest = entry?.match(/^ +resolution: \{integrity: sha512-([\w+/=]+)\}/)?.[1];
  if (!digest) throw Error("Missing hdTrans SHA-512 in pnpm-lock.yaml");
  const dir = "backend/client/hdtrans";
  writeFileSync(dir + "/package.json", JSON.stringify({ version, digest }));
  rmSync(dir + "/hdtrans_engine.wasm");
  rmSync(dir + "/dicts.bin");
}
execFileSync("go", ["mod", "download"], { stdio: "inherit" });
const licenses = ["github.com/go-jose/go-jose/v4", "golang.org/x/sys"].map((name) => {
  const root = execFileSync("go", ["list", "-m", "-f", "{{.Dir}}", name], {
    encoding: "utf8",
  }).trim();
  const label = name === "golang.org/x/sys" ? "Go and golang.org/x/sys" : name;
  return label + "\n" + readFileSync(join(root, "LICENSE"), "utf8");
});
writeFileSync("backend/client/go-licenses.txt", licenses.join("\n"));
mkdirSync("dist", { recursive: true });
execFileSync("go", ["build", "-trimpath", "-ldflags=-s -w", "-o", output, "./backend"], {
  env,
  stdio: "inherit",
});
console.log(output);
