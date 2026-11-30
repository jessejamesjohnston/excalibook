// SPDX-License-Identifier: MIT
// The Material Symbols (outlined, weight 400) the app's own panels use, from
// @material-symbols/svg-400 (Apache-2.0, listed in the open-source notices). They inherit the
// text color; the size is the CSS's.
import person from "@material-symbols/svg-400/outlined/person.svg?raw";
import code from "@material-symbols/svg-400/outlined/code.svg?raw";
import shield from "@material-symbols/svg-400/outlined/shield.svg?raw";
import description from "@material-symbols/svg-400/outlined/description.svg?raw";
import gavel from "@material-symbols/svg-400/outlined/gavel.svg?raw";
import help from "@material-symbols/svg-400/outlined/help.svg?raw";
import mail from "@material-symbols/svg-400/outlined/mail.svg?raw";
import close from "@material-symbols/svg-400/outlined/close.svg?raw";
import mobileArrowDown from "@material-symbols/svg-400/outlined/mobile_arrow_down.svg?raw";
import openInNew from "@material-symbols/svg-400/outlined/open_in_new.svg?raw";
import chevronRight from "@material-symbols/svg-400/outlined/chevron_right.svg?raw";
import arrowBack from "@material-symbols/svg-400/outlined/arrow_back.svg?raw";
import settings from "@material-symbols/svg-400/outlined/settings.svg?raw";

const ICONS = {
  person, code, shield, description, gavel, help, settings, mail, close,
  // Material Symbols' name for the glyph Material Icons called system_update.
  system_update: mobileArrowDown,
  open_in_new: openInNew, chevron_right: chevronRight, arrow_back: arrowBack,
} as const;

export type IconName = keyof typeof ICONS;

/** An icon, hidden from screen readers (the control it sits in carries the words). */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  const svg = ICONS[name].replace(/\swidth="\d+"\sheight="\d+"/, "");
  return <span className={className ?? "xb-icon"} aria-hidden="true" data-icon={name} dangerouslySetInnerHTML={{ __html: svg }} />;
}
