// SPDX-License-Identifier: MIT
// What the startup notice does with a drawing that couldn't be read and was set aside
// (UnreadableNotice.tsx): Save a copy writes its stored text to a file the person picks, then the
// app forgets it; Delete it asks once, then deletes it and the images only it used. Neither
// touches the drawing on the canvas or its file.
import { MIME_TYPES } from "@excalidraw/excalidraw";
import type { Question } from "./android";
import { deleteKept, forgetKept, loadKept } from "./storage";
import { strings } from "./strings";

/** Writes the kept drawing `key` to the file `pick` returns; returns the file's name. */
export async function saveKeptCopy(key: string, pick: () => Promise<FileSystemFileHandle>): Promise<string> {
  const picked = pick();
  const text = (await loadKept(key)) ?? "";
  const handle = await picked;
  const writable = await handle.createWritable();
  await new Blob([text], { type: MIME_TYPES.excalidraw }).stream().pipeTo(writable as unknown as WritableStream);
  await forgetKept(key).catch((e) => console.error("couldn't delete the saved copy from the app", e));
  return handle.name;
}

/** Asks once, then deletes the kept drawing `key`; returns whether it was deleted. */
export async function deleteKeptDrawing(key: string, ask: (q: Question) => Promise<boolean>): Promise<boolean> {
  const yes = await ask({ title: strings.deleteKeptTitle, body: strings.deleteKeptBody, yes: strings.delete, no: strings.cancel });
  if (!yes) return false;
  await deleteKept(key);
  return true;
}
