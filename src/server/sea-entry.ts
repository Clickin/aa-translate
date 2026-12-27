import { serve } from "@hono/node-server";
import { getMimeType } from "hono/utils/mime";
import { getAsset, getAssetKeys } from "node:sea";
import { createApp } from "./app.js";

const hostname = process.env.AA_TRANSLATOR_HOST || "127.0.0.1";
const app = createApp({ localChatGPT: hostname === "127.0.0.1" });
const assets = new Set(getAssetKeys());
app.get("*", (c) => {
  const path = c.req.path === "/" ? "/index.html" : c.req.path;
  if (!assets.has(path)) return c.notFound();
  return new Response(getAsset(path), {
    headers: { "content-type": getMimeType(path) ?? "application/octet-stream" },
  });
});

serve(
  {
    fetch: app.fetch,
    port: Number(process.env.AA_TRANSLATOR_PORT || process.env.PORT || 3000),
    hostname,
  },
  ({ address, port }) => console.log(`AA Translator SFX listening on http://${address}:${port}`),
);
