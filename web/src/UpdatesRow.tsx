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
// with "Not now" and "Continue", and Android's question only from Continue. Once notifications
// are off for good, a note says a new version won't be announced, with "Open Settings" (rule 18).
import { useEffect, useRef, useState } from "react";
import { updates as shell, type UpdateAnswer, type UpdatesChannel, type UpdateState } from "./android";
import { Icon } from "./icons";
import { barMessage, type BarMessage } from "./MessageBar";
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

export function UpdatesRow({ onAnswer, channel = shell }: { onAnswer: (m: BarMessage) => void; channel?: UpdatesChannel }) {
  const [state, setState] = useState<UpdateState>({ weekly: false, notifications: "on" });
  const [checking, setChecking] = useState(false);
  const [asking, setAsking] = useState(false);
  /** The switch was just turned on: the state that answers it decides whether to ask. */
  const turnedOn = useRef(false);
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
        if (turnedOn.current) setAsking(s.weekly && s.notifications === "ask");
        turnedOn.current = false;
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
    turnedOn.current = on;
    if (!on) setAsking(false);
    channel.setWeekly(on);
  };
  const off = state.weekly && !asking && state.notifications === "off";

  return (
    <>
      <div className="xb-tworow">
        <button className="xb-row xb-row--main" onClick={check} aria-label={`${strings.updateCheck}, ${line}`} data-row="updates">
          <Icon name="system_update" />
          <span className="xb-rowtext">
            <span className="xb-title">{strings.updateCheck}</span>
            <span className="xb-supporting" aria-live="polite">{line}</span>
          </span>
        </button>
        <span className="xb-divider" aria-hidden="true" />
        <button className="xb-switch" role="switch" aria-checked={state.weekly} aria-label={strings.updateWeekly} onClick={flip}>
          <span className="xb-switch__thumb" />
        </button>
      </div>
      {asking && (
        <div className="xb-ask">
          <p className="xb-body">{strings.updateAsk}</p>
          <div className="xb-actions">
            <button onClick={() => setAsking(false)}>{strings.notNow}</button>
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
          <button onClick={channel.openNotificationSettings}>{strings.openSettings}</button>
        </div>
      )}
    </>
  );
}
