// SPDX-License-Identifier: MIT
// The About block's updates row (app-standard rule 35, one two-target row; Bookmend's UpdatesRow
// and TwoTargetSwitchRow are the reference). Selecting the row checks now; the switch at its far
// end, behind a thin divider, turns the weekly check on or off (off by default). The row's line
// always explains the row, reading "Checking GitHub…" only while a check runs; the answer goes to
// the page's message bar. A newer version's page opens only from the bar's "View release".
// Nothing asks GitHub until the person selects the row or turns the switch on, and the request
// itself is the shell's (UpdateCheck).
//
// Turning the switch on asks for notifications the house's way (rule 17): one sentence of why
// with "Not now" and "Continue", and Android's question only from Continue (or the note's Allow
// notifications). The shell keeps
// whether the sentence is owed (askOwed), so one left unanswered shows again on the next visit,
// and turning the switch off and on brings it back while Android would still ask. When notifications
// can't show while the switch is on (a refusal, Not now, or turned off later) and the sentence
// isn't showing, a note says a new version won't be announced (rule 18): with "Allow
// notifications", which opens Android's question, while Android would still ask, and "Open
// Settings" once refused for good or turned off in Android's Settings.
import { useEffect, useRef, useState } from "react";
import { updates as shell, type UpdateAnswer, type UpdatesChannel, type UpdateState } from "./android";
import { Icon } from "./icons";
import { barMessage, MessageBar, type BarMessage } from "./MessageBar";
import { strings } from "./strings";

/** The bar's message for a check's answer. */
export function answerMessage(a: UpdateAnswer, openRelease: () => void): BarMessage {
  const plain = (text: string) => barMessage(text, undefined, undefined, a.shortMs);
  switch (a.outcome) {
    case "available":
      return barMessage(strings.updateAvailable(a.version), strings.viewRelease, openRelease, a.longMs);
    case "latest":
      return plain(strings.updateLatest);
    case "none":
      return plain(strings.updateNoRelease);
    case "offline":
      return plain(strings.updateOffline);
    default:
      return plain(strings.updateFailed);
  }
}

export function UpdatesRow({ onAnswer, bar = null, onDismissBar = () => {}, channel = shell }: {
  onAnswer: (m: BarMessage) => void;
  /** The message bar's message; the bar sits right after the row in the document (see below). */
  bar?: BarMessage | null;
  onDismissBar?: () => void;
  channel?: UpdatesChannel;
}) {
  const rowButton = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<UpdateState>({ weekly: false, notifications: "on" });
  const [checking, setChecking] = useState(false);
  const [asking, setAsking] = useState(false);
  const answer = useRef(onAnswer);
  answer.current = onAnswer;

  useEffect(() => {
    const stop = channel.listen(
      (a) => {
        setChecking(false);
        answer.current(answerMessage(a, channel.openRelease));
      },
      (s) => {
        setState(s);
        setAsking(s.weekly && s.notifications === "ask" && s.askOwed === true);
      },
    );
    channel.query();
    return stop;
  }, [channel]);

  const line = checking ? strings.updateChecking : state.weekly ? strings.updateIdleOn : strings.updateIdleOff;
  const check = () => {
    // Once per press: a second press while a check runs does nothing.
    if (checking) return;
    setChecking(true);
    channel.check();
  };
  const flip = () => {
    const on = !state.weekly;
    setState({ ...state, weekly: on });
    if (!on) setAsking(false);
    channel.setWeekly(on);
  };
  const off = state.weekly && !asking && state.notifications !== "on";

  return (
    <>
      <div className="xb-tworow">
        <button ref={rowButton} className="xb-row xb-row--main" onClick={check} aria-label={`${strings.updateCheck}, ${line}`} data-row="updates">
          <Icon name="system_update" />
          <span className="xb-rowtext">
            <span className="xb-title">{strings.updateCheck}</span>
            <span className="xb-supporting" aria-live="polite">{line}</span>
          </span>
        </button>
        {/* The bar is drawn at the bottom of the window (position: fixed), but sits here in the
            document, so its buttons are the next Tab stops after the row that answered, before
            the switch. It never takes focus itself; if it closes while one of its buttons has
            focus, focus goes back to the row. */}
        <MessageBar message={bar} onDismiss={onDismissBar} returnFocus={() => rowButton.current?.focus()} />
        <span className="xb-divider" aria-hidden="true" />
        {/* A native checkbox with the switch role, so Android's accessibility reads its on or off
            state; Space toggles it natively, and Enter does too, as on the button it replaced. */}
        <label className="xb-switch">
          <input
            type="checkbox"
            role="switch"
            className="xb-switch__input"
            checked={state.weekly}
            aria-label={strings.updateWeekly}
            onChange={flip}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              flip();
            }}
          />
          <span className="xb-switch__thumb" aria-hidden="true" />
        </label>
      </div>
      {asking && (
        <div className="xb-ask">
          <p className="xb-body">{strings.updateAsk}</p>
          <div className="xb-actions">
            <button onClick={() => {
              setAsking(false);
              channel.notNow();
            }}>{strings.notNow}</button>
            <button className="xb-primary" onClick={() => {
              setAsking(false);
              channel.askNotifications();
            }}>{strings.continue}</button>
          </div>
        </div>
      )}
      {off && (
        <div className="xb-tonal">
          <span className="xb-supporting">{strings.updateNotificationsOff}</span>
          {state.notifications === "ask" ? (
            <button onClick={channel.askNotifications}>{strings.allowNotifications}</button>
          ) : (
            <button onClick={channel.openNotificationSettings}>{strings.openSettings}</button>
          )}
        </div>
      )}
    </>
  );
}
