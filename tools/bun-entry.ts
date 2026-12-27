import { getMimeType } from "hono/utils/mime";
import { createApp } from "../src/server/app.ts";

const hostname = process.env.AA_TRANSLATOR_HOST || "127.0.0.1";
const app = createApp({ localChatGPT: hostname === "127.0.0.1" });
const assets = new Map<string, Blob>();
for (const file of Bun.embeddedFiles) {
  if (!("name" in file) || typeof file.name !== "string") {
    throw new Error("Missing embedded asset name");
  }
  assets.set(file.name.replaceAll("\\", "/").replace(/^(?:dist\/)?client\//, "/"), file);
}
app.get("*", (c) => {
  const path = c.req.path === "/" ? "/index.html" : c.req.path;
  const file = assets.get(path);
  if (!file) return c.notFound();
  return new Response(file, {
    headers: { "content-type": getMimeType(path) ?? "application/octet-stream" },
  });
});

const server = Bun.serve({
  fetch: app.fetch,
  hostname,
  port: Number(process.env.AA_TRANSLATOR_PORT || process.env.PORT || 3000),
});
console.log(`AA Translator Bun AOT listening on ${server.url}`);
