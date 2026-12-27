import tailwindcss from "@tailwindcss/vite";
import solid from "@solidjs/vite-plugin";
import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vite-plus";
import { hdtransAssets } from "./tools/hdtrans-assets";

export default defineConfig(({ mode }) => {
  return {
    define: {
      "import.meta.env.VITE_SOURCE_REVISION": JSON.stringify(process.env.GITHUB_SHA || "master"),
    },
    lint: {
      ignorePatterns: [".vite/**", "dist/**", "node_modules/**", "tests/legacy/**"],
      rules: { "no-useless-escape": "off" },
    },
    plugins: [
      {
        name: "aa-translator-api",
        generateBundle() {
          if (mode !== "standalone") return;
          const tag = process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : "";
          this.emitFile({
            type: "asset",
            fileName: "aa-build.json",
            source: JSON.stringify({tag, built: Date.now()}),
          });
        },
        async configureServer(server) {
          if (mode === "pages") return;

          if (existsSync(".env")) process.loadEnvFile();
          const { getRequestListener } = await import("@hono/node-server");
          const { createApp } = await import("./src/server/app");
          const apiListener = getRequestListener(createApp().fetch);
          server.middlewares.use((req, res, next) => {
            if (!req.url?.startsWith("/api")) {
              next();
              return;
            }

            apiListener(req, res);
          });
        },
      },
      hdtransAssets(),
      solid(),
      tailwindcss(),
    ],
    build: {
      outDir: "dist/client",
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "."),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== "true",
    },
  };
});
