import tailwindcss from "@tailwindcss/vite";
import solid from "@solidjs/vite-plugin";
import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vite-plus";

export default defineConfig(({ mode }) => {
  return {
    lint: {
      ignorePatterns: [".vite/**", "dist/**", "node_modules/**", "tests/legacy/**"],
      rules: { "no-useless-escape": "off" },
    },
    plugins: [
      {
        name: "aa-translator-api",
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
