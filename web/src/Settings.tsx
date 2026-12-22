// SPDX-License-Identifier: MIT
// Settings: a full page over the canvas holding only the About block (Excalibook has no settings
// of its own), shaped like the Settings page of Merriment Labs' other apps: a column with a back
// button and the title, the "About" label over a card
// of rows, the backup sentence, the copyright line, and the message bar for the update row's
// answers. Open-source notices and the license open as pages of their own; rows that leave the
// app open the browser or a new email (outbound.ts takes their clicks).
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { Icon } from "./icons";
import { barMessage, LONG_MS, MessageBar, type BarMessage } from "./MessageBar";
import { UpdatesRow } from "./UpdatesRow";
import type { UpdatesChannel } from "./android";
import { holdFocus } from "./modal";
import { aboutRows, rowLabel, type AboutRow } from "./settingsRows";
import { strings } from "./strings";

/** One entry of licenses.json (tools/notices.py): a part of the app and its license text. */
export type Notice = { name: string; version: string; license: string; text: string };
export type Notices = { own: Notice; parts: Notice[] };

type View = { page: "settings" } | { page: "notices" } | { page: "text"; notice: Notice; from: "settings" | "notices" };

export function loadNotices(): Promise<Notices> {
  return fetch("/licenses.json").then((r) => {
    if (!r.ok) throw new Error(`licenses.json: ${r.status}`);
    return r.json() as Promise<Notices>;
  });
}

/**
 * The page. Escape and Back go back one level and close it from the first; `back` lets the
 * shell's Back do the same (App passes it to useBridge).
 */
export function Settings({ onClose, dark, back, say, load = loadNotices, updates }: {
  onClose: () => void;
  dark: boolean;
  back?: MutableRefObject<(() => void) | null>;
  /** Filled in while the page is open: shows a message from the rest of the app (a save's end) in the bar. */
  say?: MutableRefObject<((message: string) => void) | null>;
  load?: () => Promise<Notices>;
  /** The shell's update channel; tests pass their own. */
  updates?: UpdatesChannel;
}) {
  const [view, setView] = useState<View>({ page: "settings" });
  const [bar, setBar] = useState<BarMessage | null>(null);
  const dismissBar = useCallback(() => setBar(null), []);
  const [notices, setNotices] = useState<Notices | "failed" | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);

  const goBack = useCallback(() => {
    if (view.page === "settings") onClose();
    else if (view.page === "text") setView({ page: view.from });
    else setView({ page: "settings" });
  }, [view, onClose]);
  if (back) back.current = goBack;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const release = holdFocus(page.current!);
    return () => {
      release();
      before?.focus?.();
    };
  }, []);
  useEffect(() => backButton.current?.focus(), [view]);
  useEffect(() => {
    if (!say) return;
    say.current = (message) => setBar(barMessage(message, undefined, undefined, LONG_MS));
    return () => {
      say.current = null;
    };
  }, [say]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      goBack();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [goBack]);
  // The notices (and the app's own license, their first entry) load once, when the page opens.
  useEffect(() => {
    load().then(setNotices, () => setNotices("failed"));
  }, [load]);

  const openRow = (row: AboutRow) => {
    if (row.id === "license" && notices && notices !== "failed") setView({ page: "text", notice: notices.own, from: "settings" });
    else setView({ page: "notices" }); // Open-source notices, or the license before it has loaded
  };
  const title = view.page === "settings" ? strings.settingsTitle : view.page === "notices" ? strings.noticesTitle : view.notice.name;
  // Keys typed on the page stay on it: Excalidraw's shortcuts listen on the document.
  const keep = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape") e.stopPropagation();
  };
  return (
    <div ref={page} className={dark ? "xb-panel xb-page xb-dark" : "xb-panel xb-page"} role="dialog" aria-modal="true"
      aria-labelledby="xb-page-title" onKeyDown={keep}>
      <div className="xb-column">
        <div className="xb-topbar">
          <button ref={backButton} className="xb-iconbutton" onClick={goBack} aria-label={strings.back}>
            <Icon name="arrow_back" />
          </button>
          <h1 id="xb-page-title">{title}</h1>
        </div>
        {view.page === "settings" && (
          <About rows={aboutRows()} onOpen={openRow} onAnswer={setBar} bar={bar} onDismissBar={dismissBar} updates={updates} />
        )}
        {view.page === "notices" && (notices === "failed"
          ? <p className="xb-body">{strings.noticesLoadFailed}</p>
          : notices && <NoticeList notices={notices} onOpen={(n) => setView({ page: "text", notice: n, from: "notices" })} />)}
        {view.page === "text" && (
          <div className="xb-card xb-card--content">
            <p className="xb-supporting">{view.notice.version ? `${view.notice.version} · ${view.notice.license}` : view.notice.license}</p>
            <pre className="xb-text">{view.notice.text}</pre>
          </div>
        )}
        {/* On the first page the bar sits by the update row, for its place in the Tab order. */}
        {view.page !== "settings" && <MessageBar message={bar} onDismiss={dismissBar} returnFocus={() => backButton.current?.focus()} />}
      </div>
    </div>
  );
}

function About({ rows, onOpen, onAnswer, bar, onDismissBar, updates }: {
  rows: AboutRow[];
  onOpen: (row: AboutRow) => void;
  onAnswer: (m: BarMessage) => void;
  bar: BarMessage | null;
  onDismissBar: () => void;
  updates?: UpdatesChannel;
}) {
  return (
    <>
      <h2 className="xb-label">{strings.aboutLabel}</h2>
      <ul className="xb-card">
        <li className="xb-header">
          <img className="xb-tile" src="/icon.svg" alt="" width="48" height="48" />
          <span>
            <span className="xb-title">{strings.aboutHeader(__APP_VERSION__)}</span>
            <span className="xb-supporting">{strings.tagline}</span>
          </span>
        </li>
        {rows.map((row) => (
          <li key={row.id}>
            {row.kind === "updates"
              ? <UpdatesRow onAnswer={onAnswer} bar={bar} onDismissBar={onDismissBar} channel={updates} />
              : row.kind === "browser" || row.kind === "email"
              ? <a className="xb-row" href={row.href} aria-label={rowLabel(row)} data-row={row.id} onKeyDown={spaceClicks}><RowContent row={row} /></a>
              : <button className="xb-row" onClick={() => onOpen(row)} aria-label={rowLabel(row)} data-row={row.id}><RowContent row={row} /></button>}
          </li>
        ))}
      </ul>
      <p className="xb-note">{strings.backupNote}</p>
      <p className="xb-copyright">{strings.copyright}</p>
    </>
  );
}

/** Space activates a link row as Enter does (a link alone answers only Enter), without scrolling the page. */
function spaceClicks(e: React.KeyboardEvent<HTMLAnchorElement>) {
  if (e.key !== " ") return;
  e.preventDefault();
  e.currentTarget.click();
}

function RowContent({ row }: { row: { icon?: AboutRow["icon"]; title: string; sub: string; kind: AboutRow["kind"] } }) {
  return (
    <>
      {row.icon && <Icon name={row.icon} />}
      <span className="xb-rowtext">
        <span className="xb-title">{row.title}</span>
        <span className="xb-supporting">{row.sub}</span>
      </span>
      <Icon name={leaves(row.kind) ? "open_in_new" : "chevron_right"}
        className={leaves(row.kind) ? "xb-trailing xb-trailing--out" : "xb-trailing"} />
    </>
  );
}

/** A row that leaves the app (the browser or a new email) ends in open_in_new. */
const leaves = (kind: AboutRow["kind"]) => kind === "browser" || kind === "email";

function NoticeList({ notices, onOpen }: { notices: Notices; onOpen: (n: Notice) => void }) {
  const row = (n: Notice, sub: string) => (
    <li key={`${n.name}@${n.version}`}>
      <button className="xb-row" onClick={() => onOpen(n)} aria-label={`${n.name}, ${sub}`}>
        <RowContent row={{ title: n.name, sub, kind: "inside" }} />
      </button>
    </li>
  );
  return (
    <>
      <ul className="xb-card xb-card--first">{row(notices.own, notices.own.license)}</ul>
      <p className="xb-body xb-intro">{strings.noticesIntro}</p>
      <ul className="xb-card">{notices.parts.map((n) => row(n, n.version ? `${n.version} · ${n.license}` : n.license))}</ul>
    </>
  );
}
