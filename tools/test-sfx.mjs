import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

const cwd = await mkdtemp(join(tmpdir(), "aa-sfx-"));
const env = { ...process.env, AA_TRANSLATOR_PORT: "0", AA_TRANSLATOR_OPEN_BROWSER: "0" };
if (process.platform === "linux") {
  await writeFile(join(cwd, "xdg-open"), '#!/bin/sh\necho "$1" >> opened\n', { mode: 0o700 });
  env.PATH = cwd + ":" + env.PATH;
  delete env.AA_TRANSLATOR_OPEN_BROWSER;
}
const server = spawn(resolve(process.argv[2]), [], {
  cwd,
  env,
  stdio: ["ignore", "pipe", "inherit"],
  timeout: 120000,
});
const closed = new Promise((done) => server.once("close", done));
try {
  let url;
  for await (const line of createInterface({ input: server.stdout })) {
    console.log(line);
    url = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (url) {
      assert.equal(line, url + "/");
      break;
    }
  }
  assert.ok(url, "Executable exited before opening the local server");
  const get = async (path) => {
    const response = await fetch(url + path, { signal: AbortSignal.timeout(path.endsWith(".wasm") ? 90000 : 5000) });
    assert.equal(response.status, 200, path);
    return response;
  };
  assert.equal((await (await get("/api/health")).json()).ok, true);
  assert.match(await (await get("/")).text(), /<html/i);
  const wasm = await get("/hdtrans/hdtrans_engine.wasm");
  assert.equal(wasm.headers.get("content-type"), "application/wasm");
  assert.ok(WebAssembly.validate(await wasm.arrayBuffer()));
  if (process.platform === "linux") {
    assert.equal(await readFile(join(cwd, "opened"), "utf8"), url + "/\n");
  }
} finally {
  server.kill();
  await closed;
  await rm(cwd, { recursive: true, force: true });
}
