// SPDX-License-Identifier: MIT
// What a file is, from its first bytes, never from its name or the type it declares: a dropped
// photo.jpg can be a PNG with a drawing inside, and a notes.txt can be a drawing (fileCommands.ts).

/** The image type a file's bytes show, or "" when they aren't an image the canvas can show. */
export async function sniffImageType(blob: Blob): Promise<string> {
  const head = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
  const starts = (...bytes: number[]) => bytes.every((b, i) => head[i] === b);
  const ascii = (from: number, text: string) => [...text].every((c, i) => head[from + i] === c.charCodeAt(0));
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (ascii(0, "GIF87a") || ascii(0, "GIF89a")) return "image/gif";
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  if (ascii(0, "BM")) return "image/bmp";
  if (ascii(4, "ftypavif") || ascii(4, "ftypavis")) return "image/avif";
  // SVG is text: an <svg element near the start, after an optional XML declaration or comments.
  const text = new TextDecoder("utf-8", { fatal: false }).decode(head).replace(/^﻿/, "");
  if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(text)) return "image/svg+xml";
  return "";
}

/** Whether an image type can carry an Excalidraw drawing inside it (an export with the scene embedded). */
export function mayHoldDrawing(imageType: string): boolean {
  return imageType === "image/png" || imageType === "image/svg+xml";
}
