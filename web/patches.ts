// SPDX-License-Identifier: MIT
// The patches the build makes to Excalidraw's published code (applied by vite.config.ts), here on
// their own so the page's tests can apply them to the real code too (test/helpLinks.test.ts).
import { strings } from "./src/strings";
import { ISSUES } from "./src/links";

export type Patch = { name: string; find: string | RegExp; replace: string; count: number };

// Pinned to @excalidraw/excalidraw 0.18.1 (package.json). Minified names
// differ between releases; after an update, fix the patterns, never the counts.
export const PATCHES: Patch[] = [
  {
    // Fonts load from the app. Excalidraw adds esm.sh as a last fallback for
    // every font; make that fallback the app's own origin too.
    name: "fonts: no CDN fallback",
    find: /`https:\/\/esm\.sh\/\$\{[^`]*`[^`]*`[^}]*\}\/dist\/prod\/`/g,
    replace: '(window.location.origin+"/")',
    count: 1,
  },
  {
    // "Publish selected" uploads library items to Excalidraw's servers.
    name: "library: no Publish item",
    find: /(\w+)&&(\w+\(\w+\.Item,\{icon:[\w$]+,onSelect:\(\)=>\w+\(!0\),"data-testid":"lib-dropdown--remove",children:\w+\("buttons\.publishLibrary"\)\}\))/g,
    replace: "!1&&$2",
    count: 1,
  },
  {
    // "Browse libraries" opens libraries.excalidraw.com, which hands the
    // library back through a URL this app can't receive.
    name: "library: no Browse link",
    find: /return (\w+)\("a",\{className:"library-menu-browse-button"/g,
    replace: 'return null;$1("a",{className:"library-menu-browse-button"',
    count: 1,
  },
  {
    // Web embeds (YouTube, Figma...) need the internet. The tool's menu item
    // goes; pasted links stay links (validateEmbeddable={false} in App.tsx).
    // Not CSS: upstream gives "Mermaid to Excalidraw" the same data-testid.
    name: "toolbar: no Web Embed item",
    find: /[\w$]+\([\w$]+\.Item,\{onSelect:\(\)=>[\w$]+\.setActiveTool\(\{type:"embeddable"\}\),icon:[\w$]+,"data-testid":"toolbar-embeddable",selected:[\w$]+,children:[\w$]+\("toolBar\.embeddable"\)\}\),/g,
    replace: "",
    count: 1,
  },
  {
    // Help's "Found an issue? Submit" opened Excalidraw's issue tracker, so
    // problems with Excalibook would land with Excalidraw. It opens this
    // app's issues instead (web/src/links.ts); the wording stays upstream's.
    name: "help: issues link to this app",
    find: 'className:"HelpDialog__btn",href:"https://github.com/excalidraw/excalidraw/issues"',
    replace: `className:"HelpDialog__btn",href:${JSON.stringify(ISSUES)}`,
    count: 1,
  },
  {
    // Help keeps two links: Excalidraw's documentation and this app's issues (above). Excalidraw's
    // blog and YouTube channel are Excalidraw's own news, not help with this app, so they go.
    name: "help: no blog link",
    find: /[\w$]+\("a",\{className:"HelpDialog__btn",href:"https:\/\/plus\.excalidraw\.com\/blog",target:"_blank",rel:"noopener noreferrer",children:\[[\w$]+\("div",\{className:"HelpDialog__link-icon",children:[\w$]+\}\),[\w$]+\("helpDialog\.blog"\)\]\}\),/g,
    replace: "",
    count: 1,
  },
  {
    name: "help: no YouTube link",
    find: /,[\w$]+\("a",\{className:"HelpDialog__btn",href:"https:\/\/youtube\.com\/@excalidraw",target:"_blank",rel:"noopener noreferrer",children:\[[\w$]+\("div",\{className:"HelpDialog__link-icon",children:[\w$]+\}\),"YouTube"\]\}\)/g,
    replace: "",
    count: 1,
  },
  {
    // The empty library's hint points at the Browse link removed above.
    // (English only; other languages keep Excalidraw's wording.)
    name: "library: empty-state hint",
    find: 'hint_emptyLibrary:"Select an item on canvas to add it here, or install a library from the public repository, below."',
    replace: `hint_emptyLibrary:${JSON.stringify(strings.emptyLibraryHint)}`,
    count: 1,
  },
  {
    // Excalidraw's build carries excalidraw.com's Firebase web config (a public client key, for
    // its collaboration rooms) in the env object it ships. Nothing in the package reads it (the
    // collaboration code lives in Excalidraw's own app, not in the component), so it goes.
    name: "env: no Firebase config",
    find: /VITE_APP_FIREBASE_CONFIG:'\{[^']*\}',/g,
    replace: "",
    count: 1,
  },
];

/** Applies every patch to one file of Excalidraw's build, counting each match in `hits`. */
export function applyPatches(code: string, hits: Map<string, number>): string {
  let out = code;
  for (const p of PATCHES) {
    const find = typeof p.find === "string" ? new RegExp(p.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g") : p.find;
    out = out.replace(find, (...m) => {
      hits.set(p.name, (hits.get(p.name) ?? 0) + 1);
      const groups = m.slice(1, -2);
      return p.replace.replace(/\$(\d)/g, (_, i) => groups[Number(i) - 1] ?? "");
    });
  }
  return out;
}
