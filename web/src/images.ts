// SPDX-License-Identifier: MIT
// Images opened with or shared to Excalibook, placed on the canvas.
import { CaptureUpdateAction, convertToExcalidrawElements, getDataURL } from "@excalidraw/excalidraw";
import type { BinaryFileData, DataURL, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { FileId } from "@excalidraw/excalidraw/element/types";
import type { Incoming } from "./android";

async function imageSize(dataURL: string): Promise<{ width: number; height: number }> {
  const img = new Image();
  img.src = dataURL;
  await img.decode();
  return { width: img.naturalWidth, height: img.naturalHeight };
}

/** Images that arrive within a few seconds of each other step down and right, so none hides another. */
let burst = { count: 0, at: 0 };

/** Puts an image at the middle of the view. */
export async function insertImage(api: ExcalidrawImperativeAPI, f: Incoming) {
  const now = Date.now();
  const nth = now - burst.at < 3000 ? burst.count : 0;
  burst = { count: nth + 1, at: now };
  const dataURL = (await getDataURL(f.blob)) as DataURL;
  const id = (await sha1(f.blob)) as FileId;
  const file: BinaryFileData = { id, dataURL, mimeType: f.mime as BinaryFileData["mimeType"], created: Date.now() };
  api.addFiles([file]);
  const size = await imageSize(dataURL);
  const scale = Math.min(1, 800 / Math.max(size.width, size.height));
  const { scrollX, scrollY, width, height, zoom } = api.getAppState();
  const w = size.width * scale;
  const h = size.height * scale;
  const step = 40 * nth;
  const x = width / 2 / zoom.value - scrollX - w / 2 + step;
  const y = height / 2 / zoom.value - scrollY - h / 2 + step;
  const [image] = convertToExcalidrawElements([{ type: "image", fileId: id, x, y, width: w, height: h }]);
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), image],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

async function sha1(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
