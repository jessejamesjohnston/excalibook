// SPDX-License-Identifier: MIT
// The About block's rows, in the family's order for a Merriment Labs app (app-standard
// consistency checklist, rules 12, 13 and 35, table 12.0). The update slot is the two-target
// "Check for updates" row (UpdatesRow.tsx); the others open a page inside the app, the browser,
// or a new email.
import type { IconName } from "./icons";
import { CONTACT, MAKER, PRIVACY, REPO, SUPPORT, contactLink } from "./links";
import { strings } from "./strings";

/** Where a row goes: out to the browser or email (open_in_new), a page inside the app (chevron_right), or the update row. */
export type RowKind = "browser" | "email" | "inside" | "updates";

export type AboutRow = { id: string; icon: IconName; title: string; sub: string; kind: RowKind; href?: string };

export function aboutRows(version: string = __APP_VERSION__): AboutRow[] {
  return [
    { id: "maker", icon: "person", title: strings.makerRow, sub: strings.makerSub, kind: "browser", href: MAKER },
    { id: "source", icon: "code", title: strings.sourceRow, sub: REPO.replace(/^https:\/\//, ""), kind: "browser", href: REPO },
    { id: "privacy", icon: "shield", title: strings.privacyRow, sub: strings.privacySub, kind: "browser", href: PRIVACY },
    { id: "notices", icon: "description", title: strings.noticesTitle, sub: strings.noticesSub, kind: "inside" },
    { id: "license", icon: "gavel", title: strings.licenseRow, sub: strings.licenseName, kind: "inside" },
    { id: "updates", icon: "system_update", title: strings.updateCheck, sub: strings.updateIdleOff, kind: "updates" },
    { id: "help", icon: "help", title: strings.helpRow, sub: strings.helpSub, kind: "browser", href: SUPPORT },
    { id: "contact", icon: "mail", title: strings.contactRow, sub: CONTACT, kind: "email", href: contactLink(version) },
  ];
}

/** What a screen reader says for a row (rule 13). */
export function rowLabel(row: { title: string; sub: string; kind: RowKind }) {
  if (row.kind === "browser") return `${row.title}, ${row.sub}, ${strings.opensInBrowser}`;
  if (row.kind === "email") return `${row.title}, ${row.sub}, ${strings.opensEmail}`;
  return `${row.title}, ${row.sub}`;
}
