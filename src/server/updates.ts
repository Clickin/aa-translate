import { createHash, randomUUID } from "node:crypto";
import { rename, rm, stat, writeFile } from "node:fs/promises";
import type { Hono } from "hono";

const repo = "Clickin/aa-translate";
const stable = /^v(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
interface Build {
  tag: string;
  built: number;
}
interface Asset {
  name: string;
  digest: string;
  size: number;
}
interface Release {
  tag_name: string;
  published_at: string;
  prerelease: boolean;
  draft: boolean;
  assets: Asset[];
}

export function newerRelease(build: Build, release: Release) {
  const tag = release.tag_name;
  if (release.draft || release.prerelease || !stable.test(tag)) return false;
  if (!build.tag) return Date.parse(release.published_at) > build.built;
  if (!stable.test(build.tag)) return false;
  const current = build.tag.slice(1).split(".").map(Number);
  const next = tag.slice(1).split(".").map(Number);
  return (next[0] - current[0] || next[1] - current[1] || next[2] - current[2]) > 0;
}

export async function replaceExecutable(path: string, asset: Asset, response: Response) {
  if (!response.ok || Number(response.headers.get("content-length")) !== asset.size)
    throw Error("Download failed");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (
    bytes.length !== asset.size ||
    `sha256:${createHash("sha256").update(bytes).digest("hex")}` !== asset.digest
  )
    throw Error("Invalid download");
  const temp = `${path}.${randomUUID()}`;
  const backup = `${temp}.previous`;
  try {
    await writeFile(temp, bytes, { flag: "wx", mode: 0o755 });
    if (process.platform !== "win32") return await rename(temp, path);
    // Windows can move a running executable but cannot overwrite it in place.
    await rename(path, backup);
    try {
      await rename(temp, path);
    } catch (error) {
      await rename(backup, path);
      throw error;
    }
  } finally {
    await rm(temp, { force: true });
  }
}

export function enableUpdates(app: Hono, kind: "sea" | "bun-aot", build: Build) {
  if (process.env.AA_TRANSLATOR_UPDATES === "0") return;
  const platform = process.platform === "win32" ? "windows-x64.exe" : "linux-x64";
  const name = `aa-translator${kind === "sea" ? "" : "-bun-aot"}-${platform}`;
  const supported = process.arch === "x64" && ["win32", "linux"].includes(process.platform);
  let latest: { tag: string; asset?: Asset } | undefined;
  let checking: Promise<void> | undefined;
  let installing = false;
  let installed = false;
  const original = stat(process.execPath).catch(() => null);
  async function check() {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { "User-Agent": "AA-Translator" },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (response.status === 404) return;
    if (!response.ok) throw Error("Release check failed");
    const release = (await response.json()) as Release;
    if (!newerRelease(build, release)) return;
    const asset = release.assets.find(
      (a) =>
        a.name === name &&
        /^sha256:[a-f0-9]{64}$/.test(a.digest) &&
        a.size > 0 &&
        a.size <= 300 * 1024 * 1024,
    );
    latest = { tag: release.tag_name, asset: supported ? asset : undefined };
  }
  app.get("/api/update", async (c) => {
    c.header("Cache-Control", "no-store");
    try {
      await (checking ??= check());
      return c.json({ tag: latest?.tag, canInstall: !!latest?.asset, installed });
    } catch {
      checking = undefined;
      return c.json({ error: "check" }, 502);
    }
  });
  app.post("/api/update", async (c) => {
    const url = new URL(c.req.url);
    if (
      url.hostname !== "127.0.0.1" ||
      c.req.header("origin") !== url.origin ||
      !latest?.asset ||
      c.req.header("X-AA-Update") !== latest.tag
    )
      return c.body(null, 403);
    if (installing || installed) return c.body(null, 409);
    installing = true;
    try {
      const response = await fetch(
        `https://github.com/${repo}/releases/download/${latest.tag}/${name}`,
        { signal: AbortSignal.timeout(180000) },
      );
      const before = await original;
      const current = await stat(process.execPath);
      if (!before || before.ino !== current.ino || before.mtimeMs !== current.mtimeMs)
        return c.body(null, 409);
      await replaceExecutable(process.execPath, latest.asset, response);
      installed = true;
      return c.json({ installed });
    } catch {
      return c.json({ error: "install" }, 500);
    } finally {
      installing = false;
    }
  });
}
