import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const rootDir = path.resolve(import.meta.dirname, "mobile-web");

export default defineConfig({
  root: rootDir,
  publicDir: path.resolve(rootDir, "public"),
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1430,
    strictPort: true,
    host: true,
    proxy: {
      "/api": {
        target: process.env.MILAH_SYNC_PROXY || "http://127.0.0.1:8787",
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: path.resolve(import.meta.dirname, "dist-mobile"),
    emptyOutDir: true,
    target: "safari16",
    minify: true,
    sourcemap: false,
  },
});
