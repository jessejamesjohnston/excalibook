// SPDX-License-Identifier: MIT
// Messages the page builds from more than one piece.
import type { SaveFailure } from "./clean";
import type { Startup } from "./restore";
import { strings } from "./strings";

/**
 * What a failed save to a file says. The next Ctrl+S asks where to save,
 * and Save as does the same from the menu; a failed Save as itself only
 * asks to try again or pick another place.
 */
export function saveFailedMessage({ name, damaged, saveAs }: SaveFailure): string {
  if (damaged) return strings.saveBackDamaged(name);
  return saveAs ? strings.saveFailed : strings.saveBackFailed(name);
}

/** What startup has to tell the person, if anything. */
export type StartupNotice = { kind: "notKept" | "kept"; title: string; body: string };

/**
 * The notice for what startup found: that changes aren't being kept comes
 * first, since it decides what the person should do now; then a drawing set
 * aside because it couldn't be read, for as long as one is kept.
 */
export function startupNotice({ kept, problem }: Pick<Startup, "kept" | "problem">): StartupNotice | null {
  if (problem === "notKept") return { kind: "notKept", title: strings.notKeptTitle, body: strings.notKeptBody };
  if (kept.length) return { kind: "kept", title: strings.keptTitle, body: strings.keptBody };
  return null;
}
