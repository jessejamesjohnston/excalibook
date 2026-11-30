// SPDX-License-Identifier: MIT
// Unit tests for the page (npm test). Separate from vite.config.ts so the
// tests load Excalidraw as published, without the build's patches.
import { defineConfig } from "vitest/config";

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify("test"), __XB_DEBUG__: "true" },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.ts", "test/**/*.test.tsx"],
    setupFiles: ["test/setup.ts"],
    // The page's own stylesheet reaches the contrast test as text; other CSS stays out.
    css: { include: [/src\/app\.css/] },
    // Excalidraw's ESM build imports files without extensions: let Vite
    // resolve them instead of Node.
    server: { deps: { inline: ["@excalidraw/excalidraw"] } },
    // The page's logic is measured here. Left out: the React hooks and
    // components that wire it to Excalidraw's component (the .tsx files and
    // use*.ts), and the two files that work only on Excalidraw's live DOM
    // and canvas (windowHooks.ts, images.ts). The end-to-end checks
    // (tools/e2e.py) run those for real.
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/use*.ts", "src/windowHooks.ts", "src/images.ts"],
      thresholds: { lines: 95 },
    },
  },
});
