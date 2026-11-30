// SPDX-License-Identifier: MIT
// File names as the canvas shows them.

/**
 * A drawing's name from its file's name: without its extension, whatever it is (what a file
 * holds is read from its bytes, so a drawing can come from a photo.jpg), and without the
 * .excalidraw before it in an export that holds the drawing ("plan.excalidraw.png" is "plan").
 * Only an extension of letters goes: "Version 1.5" keeps its name.
 */
export const baseName = (name: string) => name.replace(/\.[a-z]{2,10}$/i, "").replace(/\.excalidraw$/i, "");
