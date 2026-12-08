import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: "client",
  plugins: [svelte()],
  build: { outDir: "../dist/client", emptyOutDir: true },
  server: {
    port: 5173,
    // In dev, Vite serves the client and forwards the socket to the Node server.
    proxy: { "/socket.io": { target: "http://localhost:3000", ws: true } },
  },
  test: { root: ".", include: ["server/**/*.test.ts", "client/src/**/*.test.ts"] },
});
