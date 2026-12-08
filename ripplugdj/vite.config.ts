import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: "client",
  plugins: [svelte()],
  build: { outDir: "../dist/client", emptyOutDir: true },
  server: {
    port: 5173,
    // Let a Cloudflare quick tunnel reach the dev server (Vite blocks unknown hostnames).
    allowedHosts: [".trycloudflare.com"],
    // In dev, Vite serves the client and forwards the API and socket to the Node server.
    // changeOrigin: false keeps the browser's Host header, so the server's
    // same-origin check sees localhost:5173 on both Origin and Host.
    proxy: {
      "/api": { target: "http://localhost:3000", changeOrigin: false },
      "/socket.io": { target: "http://localhost:3000", ws: true, changeOrigin: false },
    },
  },
  test: { root: ".", include: ["server/**/*.test.ts", "client/src/**/*.test.ts"] },
});
