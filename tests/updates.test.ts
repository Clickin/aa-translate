import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import { enableUpdates, newerRelease, replaceExecutable } from "../src/server/updates.ts";

const build = { tag: "v1.9.0", built: 0 };
const release = {
  tag_name: "v1.10.0",
  published_at: "2026-01-01T00:00:00Z",
  draft: false,
  prerelease: false,
  assets: [],
};

test("stable releases advance numerically; untagged builds ignore older releases", () => {
  assert.ok(newerRelease(build, release));
  for (const tag_name of ["v1.9.0", "v1.8.99", "v1.11.0-rc.1", "../bad"]) {
    assert.ok(!newerRelease(build, { ...release, tag_name }));
  }
  assert.ok(!newerRelease(build, { ...release, prerelease: true }));
  assert.ok(newerRelease({ tag: "", built: 0 }, release));
  assert.ok(!newerRelease({ tag: "", built: Date.parse(release.published_at) }, release));
});

test("verified download replaces only the test executable; damaged download leaves it unchanged", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "aa-update-"));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const path = join(dir, "aa-test.exe");
  await writeFile(path, "old");
  const asset = {
    name: "aa-test.exe",
    digest: "sha256:" + createHash("sha256").update("new").digest("hex"),
    size: 3,
  };
  const response = (body: string) => new Response(body, { headers: { "content-length": "3" } });
  await assert.rejects(replaceExecutable(path, asset, response("bad")));
  assert.equal(await readFile(path, "utf8"), "old");
  await replaceExecutable(path, asset, response("new"));
  assert.equal(await readFile(path, "utf8"), "new");
});

test("release lookup is shared; installer rejects a foreign origin", async (t) => {
  const app = new Hono();
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(release));
  enableUpdates(app, "sea", build);
  const url = "http://127.0.0.1:3000/api/update";
  const results = await Promise.all([app.request(url), app.request(url)]);
  assert.equal((await results[0].json()).tag, release.tag_name);
  assert.equal(fetch.mock.callCount(), 1);
  const refused = await app.request(url, {
    method: "POST",
    headers: { origin: "https://example.org", "X-AA-Update": release.tag_name },
  });
  assert.equal(refused.status, 403);
});
