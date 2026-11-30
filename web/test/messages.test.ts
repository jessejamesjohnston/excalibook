// SPDX-License-Identifier: MIT
import { describe, expect, test } from "vitest";
import { saveFailedMessage, startupNotice } from "../src/messages";
import { strings } from "../src/strings";

describe("saveFailedMessage", () => {
  test("names the file and the way out", () => {
    expect(saveFailedMessage({ name: "plan.excalidraw", damaged: false })).toBe(
      "Couldn't save to plan.excalidraw. Use Save as to save the drawing somewhere else.",
    );
  });

  test("says when the file may be damaged and that the drawing is safe", () => {
    expect(saveFailedMessage({ name: "plan.excalidraw", damaged: true })).toBe(
      "Couldn't save to plan.excalidraw, and the file may be damaged. Your drawing is still here. Use Save as to keep it in another file.",
    );
  });
});

describe("saveFailedMessage for Save as", () => {
  test("a failed Save as doesn't point to Save as", () => {
    expect(saveFailedMessage({ name: "plan.excalidraw", damaged: false, saveAs: true })).toBe(strings.saveFailed);
  });
});

describe("startupNotice", () => {
  test("nothing to say after a normal start", () => {
    expect(startupNotice({ kept: [], problem: null })).toBeNull();
  });

  test("when storage can't be used, says changes aren't kept and how to keep work", () => {
    const n = startupNotice({ kept: ["scene-unreadable-1"], problem: "notKept" })!;
    expect(n.kind).toBe("notKept");
    expect(n.body).toMatch(/changes aren't kept/);
    expect(n.body).toMatch(/Ctrl\+S/);
  });

  test("a drawing set aside is offered for as long as it is kept, in words true on any launch", () => {
    const n = startupNotice({ kept: ["scene-unreadable-1"], problem: null })!;
    expect(n.kind).toBe("kept");
    expect(n.body).not.toMatch(/new drawing|last drawing/);
  });
});
