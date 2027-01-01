import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import lockfile from "proper-lockfile";

export async function writePrivateFile(file: string, bytes: Buffer | string) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, bytes, { flag: "wx", mode: 0o600, flush: true });
    await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
}

export async function withFileLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const release = await lockfile.lock(file, {
    realpath: false,
    stale: 60000,
    retries: { retries: 90, minTimeout: 30, maxTimeout: 500 },
  });
  try {
    return await fn();
  } finally {
    await release();
  }
}
