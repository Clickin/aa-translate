import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import lockfile from "proper-lockfile";

export interface Session {
  client: string;
  label: string;
  access: string;
  refresh: string;
  expires: number;
}

// Node SEA and Bun AOT can both use Windows' built-in DPAPI without a native addon.
// Pass secrets over stdin, never in process arguments or error messages.
function dpapi(data: Buffer, operation: "Protect" | "Unprotect"): Promise<Buffer> {
  const exe = join(process.env.SystemRoot!, "System32/WindowsPowerShell/v1.0/powershell.exe");
  const script = `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Security
    $bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())
    $result = [Security.Cryptography.ProtectedData]::${operation}($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
    [Console]::Write([Convert]::ToBase64String($result))`;
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error("Windows ChatGPT 로그인 정보 보호 실패"));
    const proc = execFile(
      exe,
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 15000 },
      (error, output) => {
        if (error || !output) return fail();
        resolve(Buffer.from(output, "base64"));
      },
    );
    proc.stdin!.on("error", fail).end(data.toString("base64"));
  });
}

export async function readSession(file: string): Promise<Session | undefined> {
  const data = await readFile(file).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!data) return;
  const bytes = process.platform === "win32" ? await dpapi(data, "Unprotect") : data;
  try {
    const session = JSON.parse(bytes.toString());
    if (
      typeof session.client === "string" &&
      typeof session.label === "string" &&
      typeof session.access === "string" &&
      typeof session.refresh === "string" &&
      Number.isFinite(session.expires)
    )
      return session;
  } catch {
    /* JSON syntax errors can contain a fragment of the token. */
  }
  throw new Error("ChatGPT 로그인 정보를 읽을 수 없습니다.");
}

export async function saveSession(file: string, session: Session) {
  const data = Buffer.from(JSON.stringify(session));
  const bytes = process.platform === "win32" ? await dpapi(data, "Protect") : data;
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, bytes, { flag: "wx", mode: 0o600, flush: true });
    await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
}

// Serialize token rotation and logout across both executables, not just within one process.
export async function withSessionLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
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
