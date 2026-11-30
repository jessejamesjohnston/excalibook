// SPDX-License-Identifier: MIT
// The Settings page's bottom message bar (app-standard rule 35; Bookmend's MessageBar is the
// reference): drawn in the page, never a system toast, since Excalidraw's own toast sits under
// the page and has no action. It is announced, has a Close button, and shows for Android's
// recommended time, which the shell reads from the person's "time to take action" setting
// (Material's short 4 s, or with an action long 10 s, when it sends none). It waits while a control
// in it has focus. A new message replaces the one showing.
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { strings } from "./strings";

/** One message: its text, an optional action, and an id that tells a repeat from the one before. */
export type BarMessage = { text: string; action?: string; onAction?: () => void; timeout?: number; id: number };

export const SHORT_MS = 4000;
export const LONG_MS = 10000;

let ids = 0;
/** A message with a fresh id. */
export function barMessage(text: string, action?: string, onAction?: () => void, timeout?: number): BarMessage {
  return { text, action, onAction, timeout, id: ++ids };
}

export function MessageBar({ message, onDismiss }: { message: BarMessage | null; onDismiss: () => void }) {
  const [focused, setFocused] = useState(false);
  useEffect(() => setFocused(false), [message?.id]);
  useEffect(() => {
    if (!message || focused) return;
    const t = setTimeout(onDismiss, message.timeout ?? (message.action ? LONG_MS : SHORT_MS));
    return () => clearTimeout(t);
  }, [message, focused, onDismiss]);
  return (
    <div className="xb-barslot" role="status" aria-live="polite">
      {message && (
        <div className="xb-bar" key={message.id}
          onFocus={() => setFocused(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
          }}>
          <span className="xb-bar__text">{message.text}</span>
          {message.action && message.onAction && (
            <button className="xb-bar__action" onClick={() => {
              message.onAction!();
              onDismiss();
            }}>{message.action}</button>
          )}
          <button className="xb-iconbutton" onClick={onDismiss} aria-label={strings.close}>
            <Icon name="close" />
          </button>
        </div>
      )}
    </div>
  );
}
