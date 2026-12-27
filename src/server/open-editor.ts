import { execFile } from "node:child_process";
import { join } from "node:path";

export function openEditor(hostname: string, port: number) {
  if (process.env.AA_TRANSLATOR_OPEN_BROWSER === "0") return;
  if (hostname !== "127.0.0.1" && hostname !== "localhost") return;

  const url = `http://${hostname}:${port}/`;
  const fallback = (error: Error | null) => {
    if (error) console.warn(`브라우저를 자동으로 열지 못했습니다. 직접 접속하세요: ${url}`);
  };
  if (process.platform === "win32") {
    const launcher = join(process.env.SystemRoot || "C:\\Windows", "System32", "rundll32.exe");
    execFile(launcher, ["url.dll,FileProtocolHandler", url], { windowsHide: true }, fallback);
  } else {
    execFile(process.platform === "darwin" ? "open" : "xdg-open", [url], fallback);
  }
}
