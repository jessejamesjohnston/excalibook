// SPDX-License-Identifier: MIT
// What a file is, from its bytes (sniff.ts): every image type the canvas shows, signatures that
// sit past the first 8 bytes, and the SVG headers real exports and editors write.
import { describe, expect, test } from "vitest";
import { mayHoldDrawing, sniffImageType } from "../src/sniff";

const bytes = (...parts: (number[] | string)[]) =>
  new Blob(parts.map((p) => (typeof p === "string" ? new TextEncoder().encode(p) : Uint8Array.from(p))));

describe("image types, by their bytes", () => {
  test.each([
    ["PNG", bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "IHDR"), "image/png"],
    ["JPEG", bytes([0xff, 0xd8, 0xff, 0xe0], "JFIF"), "image/jpeg"],
    ["GIF", bytes("GIF89a", [1, 0, 1, 0]), "image/gif"],
    // Signatures past the first 8 bytes: WebP's at 8, AVIF's at 4 to 12.
    ["WebP", bytes("RIFF", [0x24, 0, 0, 0], "WEBPVP8 "), "image/webp"],
    ["AVIF", bytes([0, 0, 0, 0x1c], "ftypavif", [0, 0, 0, 0]), "image/avif"],
    ["BMP", bytes("BM", [0x36, 0, 0, 0]), "image/bmp"],
  ])("%s", async (_, blob, type) => {
    expect(await sniffImageType(blob)).toBe(type);
  });

  test("text, a drawing's JSON, a library or nothing at all is no image", async () => {
    for (const b of [bytes('{"type":"excalidraw"}'), bytes('{"type":"excalidrawlib"}'), bytes("notes"), bytes()]) {
      expect(await sniffImageType(b)).toBe("");
    }
  });
});

describe("SVG, with the headers real files start with", () => {
  const svg = '<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><!-- svg-source:excalidraw --></svg>';
  test.each([
    ["bare", svg],
    ["an XML declaration (Excalidraw's export)", `<?xml version="1.0" standalone="no"?>\n${svg}`],
    ["a byte order mark", `﻿${svg}`],
    ["leading whitespace", `\n\n   ${svg}`],
    ["a comment first", `<!-- made by an editor -->\n${svg}`],
    ["a doctype", `<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n${svg}`],
    ["a long comment pushing the element past 8 bytes and past 200", `<!-- ${"x".repeat(300)} -->${svg}`],
  ])("%s", async (_, text) => {
    expect(await sniffImageType(new Blob([text]))).toBe("image/svg+xml");
  });

  test("text that only mentions svg isn't one", async () => {
    expect(await sniffImageType(new Blob(["my notes about <svg> files"]))).toBe("");
    expect(await sniffImageType(new Blob(['{"svg": true}']))).toBe("");
  });
});

test("only PNG and SVG can carry a drawing inside", () => {
  expect(mayHoldDrawing("image/png")).toBe(true);
  expect(mayHoldDrawing("image/svg+xml")).toBe(true);
  for (const t of ["image/jpeg", "image/gif", "image/webp", "image/bmp", "image/avif", ""]) expect(mayHoldDrawing(t)).toBe(false);
});
