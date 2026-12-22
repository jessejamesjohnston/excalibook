// SPDX-License-Identifier: MIT
// The Settings page's bottom message bar: drawn in the page, never a system toast, since
// the page covers Excalidraw's own toast, which has no action. What the rest of the app has to say
// while Settings is open (a save's end) shows here too. It is announced, has a Close
// button, and shows for Android's
// recommended time, which the shell reads from the person's "time to take action" setting
// (6 s, or with an action 10 s, when it sends none). It waits while a control
// in it has focus. A new message replaces the one showing.
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { strings } from "./strings";

/** One message: its text, an optional action, and an id that tells a repeat from the one before. */
export type BarMessage = { text: string; action?: string; onAction?: () => void; timeout?: number; id: number };

export const SHORT_MS = 6000;
export const LONG_MS = 10000;

let ids = 0;
/** A message with a fresh id. */
export function barMessage(text: string, action?: string, onAction?: () => void, timeout?: number): BarMessage {
  return { text, action, onAction, timeout, id: ++ids };
}

export function MessageBar({ message, onDismiss, returnFocus }: {
  message: BarMessage | null;
  onDismiss: () => void;
  /** Where focus goes when the bar closes while one of its buttons has focus. */
  returnFocus?: () => void;
}) {
  const [focused, setFocused] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const close = () => {
    const hadFocus = !!barRef.current?.contains(document.activeElement);
    onDismiss();
    if (hadFocus) returnFocus?.();
  };
  useEffect(() => setFocused(false), [message?.id]);
  useEffect(() => {
    if (!message || focused) return;
    const t = setTimeout(onDismiss, message.timeout ?? (message.action ? LONG_MS : SHORT_MS));
    return () => clearTimeout(t);
  }, [message, focused, onDismiss]);
  return (
    <div className="xb-barslot" role="status" aria-live="polite">
      {message && (
        <div className="xb-bar" key={message.id} ref={barRef}
          onFocus={() => setFocused(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
          }}>
          <span className="xb-bar__text">{message.text}</span>
          {message.action && message.onAction && (
            <button className="xb-bar__action" onClick={() => {
              message.onAction!();
              close();
            }}>{message.action}</button>
          )}
          <button className="xb-iconbutton" onClick={close} aria-label={strings.close}>
            <Icon name="close" />
          </button>
        </div>
      )}
    </div>
  );
}
