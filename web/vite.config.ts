// SPDX-License-Identifier: MIT
// Builds Excalibook's page: Excalidraw's React component, our app around it,
// and a few patches to Excalidraw's published build (patches.ts). The build fails
// if a patch doesn't match exactly as often as expected, so an Excalidraw
// update can't silently bring a network feature back.
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { applyPatches, PATCHES } from "./patches";

// A Google API key in the page, from any source, fails the build (generateBundle below).
const GOOGLE_KEY = /AIza[0-9A-Za-z_-]{35}/;

function patchExcalidraw(): Plugin {
  const hits = new Map<string, number>(PATCHES.map((p) => [p.name, 0]));
  return {
    name: "excalibook-patch-excalidraw",
    enforce: "pre",
    transform(code, id) {
      if (!/@excalidraw[\\/]excalidraw[\\/]dist[\\/]prod[\\/].*\.js$/.test(id)) return null;
      const out = applyPatches(code, hits);
      return out === code ? null : { code: out, map: null };
    },
    buildEnd(error) {
      if (error) return;
      const wrong = PATCHES.filter((p) => hits.get(p.name) !== p.count)
        .map((p) => `${p.name}: matched ${hits.get(p.name)}x, expected ${p.count}x`);
      if (wrong.length) this.error(`Excalidraw patches didn't apply:\n  ${wrong.join("\n  ")}`);
    },
    generateBundle(_, bundle) {
      const keyed = Object.values(bundle)
        .filter((f) => GOOGLE_KEY.test(f.type === "chunk" ? f.code : String(f.source)))
        .map((f) => f.fileName);
      if (keyed.length) this.error(`a Google API key is in the page: ${keyed.join(", ")}`);
    },
  };
}

// Every package the page actually contains, for the license gate
// (tools/notices.py reads dist/.modules.json).
function moduleList(): Plugin {
  return {
    name: "excalibook-module-list",
    generateBundle(_, bundle) {
      const ids = new Set<string>();
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === "chunk") for (const id of Object.keys(chunk.modules)) ids.add(id);
      }
      this.emitFile({ type: "asset", fileName: ".modules.json", source: JSON.stringify([...ids].sort(), null, 1) });
    },
  };
}

export default defineConfig({
  plugins: [patchExcalidraw(), react(), moduleList()],
  define: {
    "process.env.IS_PREACT": JSON.stringify("false"),
    __APP_VERSION__: JSON.stringify(process.env.XB_VERSION ?? "dev"),
    // Test hooks for DevTools (window.excalibookApp.api and .lib) only in
    // debug builds (./build.sh debug); a release page doesn't have them.
    __XB_DEBUG__: JSON.stringify(process.env.XB_DEBUG === "1" || !process.env.XB_VERSION),
  },
  build: {
    target: "chrome120",
    sourcemap: false,
    chunkSizeWarningLimit: 4096,
    assetsInlineLimit: 0,
  },
});
